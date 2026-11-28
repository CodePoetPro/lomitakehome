# Lomi Document Extraction & Review

End-to-end PDF ingestion, LLM structured extraction with verbatim evidence validation, human review workbench, and versioned re-extraction with review carry-over.

## Quick Start

### 1. Configure an LLM key

Copy `.env.example` to `.env` and add an OpenRouter key (or any OpenAI-compatible key):

```sh
cp .env.example .env
# Set OPENROUTER_API_KEY=... (default model: openai/gpt-4o-mini)
```

To point at OpenAI directly instead of OpenRouter, set `LLM_BASE_URL=https://api.openai.com/v1`, `LLM_API_KEY=<key>`, and `LLM_MODEL=gpt-4o-mini`.

If no key is set, the stack still starts cleanly and marks extraction attempts `failed` with a clear missing-key message so you can configure a key and click **Retry extraction** without rebuilding.

### 2. Start the full stack

```sh
docker compose up --build
```

This starts `postgres`, `redis`, runs the TypeORM migrations and idempotent v1 fixture seeder (`migrate`), and launches `backend-api` (port `3001`), `backend-worker` (same image, different command), and `web` (port `5173`). Re-running `docker compose up` is idempotent and preserves existing extractions and reviews.

### 3. What to click first

1. Open [http://localhost:5173](http://localhost:5173). Three seeded v1 documents (`doc-invoice-001`, `doc-lease-001`, `doc-report-001`) appear in the left list and transition from `Queued` -> `Extracting` -> `Extracted` automatically via conditional polling.
2. Open **Invoice - Meridian Office Supplies** (`v1`), click any field to highlight its verbatim quote in the right-hand source text panel, and approve or correct all 5 fields.
3. Click **Upload new version** and select `fixtures/documents/invoice-001.v2.pdf`. After extraction completes, the 3 unchanged fields carry over their reviews (`Carried over` badge), and only the 2 changed fields (`Due date`, `Total amount`) sort to the top as pending with their `v1` values and reviews shown beside them.
4. Open **Market report excerpt** (`v1`) to see `Median household income` surfaced visibly as a **Gap** with its reason.
5. Use the `v1` / `v2` version tabs to confirm earlier versions and their reviews remain intact and queryable.

### Local development & tests (without Docker)

Requires Node 22+, pnpm 12+, Postgres, and Redis:

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm lint
pnpm test               # Unit tests (shared + backend domain/FakeModel + web helpers)
pnpm test:integration   # Real Postgres + Redis integration suite (uses TEST_DATABASE_URL / lomi_test)
pnpm test:smoke         # Optional live LLM smoke test (skipped when no API key is set)
```

---

## Monorepo Layout

Managed with **pnpm workspaces** and **Turborepo** (`turbo.json` wires `build`, `typecheck`, `lint`, and `test` with real `^build` dependency ordering and build outputs).

```text
.
├── packages/shared       # Shared API contract DTOs, Zod schemas, enums, and expected-field definitions
├── apps/backend          # Single NestJS 12 codebase, one Docker image, two runtime entrypoints:
│   ├── src/main.ts       #   HTTP API (ApiModule); never imports AiModule, processor, or reconciler
│   ├── src/worker.ts     #   Worker (WorkerModule); BullMQ processor, @nestjs/ai, Postgres reconciler
│   ├── src/core/         #   CoreModule (Config, TypeORM DatabaseModule, BullMQ queue producer)
│   ├── src/database/     #   TypeORM entities, explicit SQL migrations (synchronize: false), migrate/seed CLIs
│   ├── src/documents/    #   Upload, versioning, list/detail/progress, retry endpoints
│   ├── src/reviews/      #   Append-only value reviews
│   ├── src/extraction/   #   Pure I/O-free domain functions (src/extraction/domain/) + Nest wrappers
│   └── src/jobs/         #   Queue producer, BullMQ processor, atomic lease service, 30s reconciler
├── apps/web              # Vite + React + TanStack Query review workbench (nginx proxies /api -> backend-api)
├── fixtures/             # Sample PDFs, documents.json manifest, expected-fields.json
├── BRIEF.md              # Original assignment brief
└── DECISIONS.md          # Detailed engineering decision log
```

---

## Schema & Data Model

TypeORM runs with `synchronize: false` everywhere. All constraints live in [1732800000000-InitialSchema.ts](apps/backend/src/database/migrations/1732800000000-InitialSchema.ts) and are applied by the dedicated `migrate` compose step before API or worker containers boot.

- **`documents`**: Stable document identity (`id`, `type`, `title`, deferrable FK `current_version_id`).
- **`document_versions`**: Immutable per-upload record (`UNIQUE (document_id, version_number)`), storing `parsed_text` (readable line-preserving text for UI display and highlight offsets) and `normalized_text` (collapsed whitespace/ligatures/smart quotes for exact-substring evidence validation) before any LLM call.
- **`document_files`**: 1:1 `bytea` PDF storage separated from `document_versions` so metadata/text queries never fetch binary payloads while uploads remain atomic inside one Postgres transaction.
- **`extraction_jobs`**: 1:1 with `document_versions` (`UNIQUE (version_id)`). Postgres source of truth for job lifecycle (`queued`, `extracting`, `extracted`, `failed`, `superseded`), `attempts`, `max_attempts`, `worker_id`, `lease_expires_at`, and `last_error`, indexed on `(status, lease_expires_at)` for the reconciler.
- **`extraction_runs`**: Append-only audit log of every LLM attempt (succeeded or failed), capturing `instructions`, `prompt`, `raw_response` (including `AiOutputError.text` on schema failure), `model_id`, token usage, cost, and duration.
- **`extracted_values`**: Immutable raw LLM output per `(version_id, field_key)` (`UNIQUE (version_id, field_key)`), with `evidence_quote`, `normalized_quote`, `evidence_start_offset`/`evidence_end_offset`, `gap_reason`, `rejected_quote`, `change_status` (`new` | `unchanged` | `changed`), and `previous_value_id`. A database `CHECK` constraint enforces that every row is either a valid gap (`value IS NULL AND gap_reason IS NOT NULL`) or a grounded value (`value IS NOT NULL AND evidence_quote IS NOT NULL AND normalized_quote IS NOT NULL`).
- **`reviews`**: Append-only human review rows (`approve` or `correct` + optional `note`, `carried_over`, `source_review_id`). Raw `extracted_values.value` is never mutated; the effective value is derived from the latest review so carry-over always compares raw extractions across versions.

---

## Coordination: Postgres vs Redis

**Postgres owns truth; Redis (BullMQ) only delivers work.**

1. **Instant, durable uploads**: `POST /documents` and `POST /documents/:id/versions` write the version, PDF bytes, and `extraction_jobs (status='queued')` in one Postgres transaction, mark earlier `queued` jobs for that document `superseded`, commit, and then enqueue `jobId = versionId` to BullMQ. Duplicate enqueues collapse on `versionId`. If Redis is unavailable at upload time, nothing is lost.
2. **Atomic claim & lease heartbeat**: The worker claims work with an atomic `UPDATE extraction_jobs ... WHERE (status = 'queued' OR (status = 'extracting' AND lease_expires_at < now())) AND attempts < max_attempts RETURNING id`, stamping `worker_id` and `lease_expires_at` and heartbeating every `leaseMs / 3`. Two workers can never claim the same job, and a stale worker whose lease expired cannot commit results after another worker takes over.
3. **Crash & `FLUSHALL` recovery**: `ReconcilerService` runs on worker startup (`OnApplicationBootstrap`) and every 30 seconds (`@Interval(30_000)` via `@nestjs/schedule`). It marks expired-lease jobs that hit `max_attempts` as `failed`, marks stale jobs behind newer versions as `superseded`, and re-enqueues all remaining `queued` and expired-lease `extracting` jobs into BullMQ (clearing any terminal BullMQ job ID first so retries are never silently deduplicated). Running `redis-cli FLUSHALL` or killing a worker mid-extraction loses zero data and leaves zero jobs stuck.
4. **Idempotent writes**: Results replace `extracted_values` for `version_id` inside one transaction guarded by `UNIQUE (version_id, field_key)` and row locks on `documents` and `extraction_jobs`.

---

## Key Decisions (Summary of `DECISIONS.md`)

- **Why NestJS + TypeORM**: Enforces clean runtime module separation (`ApiModule` vs `WorkerModule`) inside one TypeScript codebase, while keeping pure I/O-free domain functions (`src/extraction/domain/`) directly unit-testable and real SQL constraints in committed TypeORM migrations.
- **Why one Docker image with two entrypoints**: One build artifact guarantees API, worker, migrations, and seed stay in lockstep while allowing `backend-api` and `backend-worker` to scale independently.
- **Why `@nestjs/ai` `generateObject` with no agents or `@nestjs/ai/workflows`**:
  - Extraction of a fixed schema from one document is a single deterministic call. Adding `@AgentFunction` tool loops (`maxSteps`) increases latency, cost, and variance for zero benefit.
  - Durability and crash recovery are already owned by Postgres (`extraction_jobs`) + the reconciler. Adding `@nestjs/ai/workflows` would introduce two competing durability layers fighting over retries and state.
  - OpenRouter is wired via `@ai-sdk/openai-compatible` (`supportsStructuredOutputs: true`, `includeUsage: true`) per official `@nestjs/ai` guidance, with a flat nullable wire schema transformed by Zod into `{ value, evidence_quote } | { value: null, gap_reason }` so strict JSON Schema works uniformly across upstream providers.
- **Why exact-substring validation + offset mapping**: Normalizing ligatures, smart quotes, dashes, and whitespace runs catches PDF line-wrapping and column spacing (`twenty-four (24)\nmonths`, `Total Due:      $5,230.29`) while strictly rejecting hallucinated quotes as `gap_reason = 'evidence_not_found'` (dropping the value and storing `rejected_quote` for debugging).
- **Carry-over & superseding**: Matches strictly by `field_key` on raw `value` + `normalized_quote` against the latest prior version that finished with `status = 'extracted'`. If a new version arrives while a previous version is extracting, the older job finishes as `superseded`, retains its run and values for inspection, and never becomes `current_version_id`.
- **Progress count semantics**: `GET /documents/:id/progress` returns `{ total, pending, approved, corrected, carriedOver, gaps }` where `pending + approved + corrected = total` and `carriedOver` is the overlapping count of carried-over reviews.
- **UI polling**: TanStack Query `refetchInterval: 2000` runs only while a document is `queued` or `extracting`, then stops automatically. Extraction is low-frequency and does not justify websocket infrastructure.

See [DECISIONS.md](DECISIONS.md) for the full design record.

---

## Deliberate Cuts & Next Steps

- **Cut for scope**: Authentication/multi-tenant RBAC, S3/GCS object storage for PDFs, OCR for scanned image-only PDFs, and full-text search/pagination on the document list.
- **Next steps**: Add PDF page viewer alongside parsed text, batch document upload, and OpenTelemetry tracing across API -> BullMQ -> OpenRouter calls.

## What Changes at 10,000 Documents

1. **Move PDF blobs out of Postgres**: Store PDFs in S3/GCS keyed by SHA-256 hash using presigned upload URLs so API containers never buffer large files in memory and Postgres backups stay lean.
2. **Paginate & denormalize progress**: Replace full-table list reads with cursor pagination and maintain version progress counters via transactional updates (or materialized view) so list latency stays constant.
3. **Queue partitioning & rate limiting**: Add BullMQ provider rate limiters, per-tenant priority queues, and bounded worker concurrency tuned to upstream LLM RPM/TPM limits.
4. **Multi-page chunking & OCR**: Route image-only PDFs through an OCR step and chunk long multi-page documents with page-numbered provenance.
5. **Leader-elected reconciler**: Guard reconciler ticks with a Postgres advisory lock and batch claims with `FOR UPDATE SKIP LOCKED` when running many worker replicas.
