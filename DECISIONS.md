# Engineering Decisions

Living record of architecture decisions, trade-offs, deliberate cuts, and scaling notes.

## Stack and Monorepo Layout

### Why NestJS + TypeORM (over Express + Prisma/Drizzle)
- **Dependency injection and module boundaries**: NestJS lets the HTTP API (`ApiModule`) and background worker (`WorkerModule`) live in one TypeScript codebase while strictly separating their runtime module graphs. `ApiModule` never instantiates `AiModule`, BullMQ processors, or the reconciler, and `WorkerModule` never boots an HTTP server or loads controllers.
- **TypeORM with explicit migrations (`synchronize: false`)**: Every foreign key, unique constraint (`(version_id, field_key)`), check constraint (enforcing gap/evidence invariants at the database level), and reconciler composite index (`(status, lease_expires_at)`) is written directly in SQL migrations committed to git. Migrations run once in a dedicated compose step rather than racing on app startup.
- **I/O-free domain layer**: Normalization, prompt construction, Zod response schema, verbatim evidence validation, and carry-over diffing live as plain functions under `apps/backend/src/extraction/domain/`. Nest services only wire I/O around them, keeping unit tests fast and deterministic.

### Why One Docker Image with Two Entrypoints
- `apps/backend` builds once into a single container image with two entrypoints (`dist/main.js` for HTTP, `dist/worker.js` for BullMQ + reconciler) plus CLI entrypoints for migrations and seeding.
- One artifact guarantees the API and worker always agree on TypeORM entities, migrations, and shared contracts, while still allowing independent horizontal scaling of API replicas vs LLM worker replicas.

### Monorepo Boundaries (`pnpm` workspaces + Turborepo)
- `packages/shared`: API contract DTOs, enums, Zod validation schemas, and expected-field definitions consumed by both `apps/backend` and `apps/web`.
- `apps/backend`: NestJS API, worker, TypeORM migrations, and fixture seeder.
- `apps/web`: Vite + React + TanStack Query reviewer UI.
- `turbo.json` wires `build`, `typecheck`, `lint`, and `test` with real `^build` dependencies and output caching.

## Persistence & Coordination (Postgres vs Redis)

### Postgres Owns Truth, Redis Delivers Work
- **Upload path**: A single Postgres transaction inserts `document_versions`, `document_files`, and `extraction_jobs` (`status = 'queued'`), updates `documents.current_version_id`, and marks any earlier `queued` jobs for that document `superseded`. BullMQ enqueue (`jobId = versionId`) runs after commit.
- **Crash and Redis `FLUSHALL` recovery**: The worker claims jobs with an atomic `UPDATE ... WHERE status IN (...) RETURNING` using a worker ID and lease (`lease_expires_at`), heartbeating the lease while working. A reconciler runs on worker startup and every 30 seconds to re-enqueue `queued` jobs and recover expired-lease `extracting` jobs (marking them `failed` once `attempts >= max_attempts`). Losing Redis loses zero state and leaves zero jobs stuck in `extracting`.
- **BullMQ deduplication nuance**: Queue jobs use `jobId = versionId` with `removeOnComplete: true` and `removeOnFail: true`, and re-enqueues clear any terminal job entry first so retries and lease recoveries are never silently dropped while active duplicates collapse.
- **PDF blob storage**: Uploaded PDF bytes are stored in a dedicated `document_files` table (1:1 with `document_versions`) so uploads stay atomic with version creation and work across separate API/worker containers without shared filesystem mounts.

## Extraction & `@nestjs/ai`

### Why `@nestjs/ai` Structured Calls, and Why No Agents or `@nestjs/ai/workflows`
- **Single deterministic `generateObject` call**: Extracting a fixed set of fields from a single document is a one-step structured task. Running an agent loop (`@AgentFunction`, `maxSteps`) adds latency, token cost, and non-determinism with no upside.
- **No `@nestjs/ai/workflows` durable runs**: Durability, leasing, retries, and crash recovery are already owned by Postgres (`extraction_jobs`) plus the worker reconciler. Adding `@nestjs/ai/workflows` would create two competing durability layers fighting over state ownership and retry counts.
- **OpenRouter via `@ai-sdk/openai-compatible`**: Follows the official `@nestjs/ai` "One package for many providers" pattern (`supportsStructuredOutputs: true`, `includeUsage: true`). Changing models is a single env var (`LLM_MODEL`), and pointing `LLM_BASE_URL` at OpenAI or another OpenAI-compatible gateway works with zero code changes.
- **Wire schema transform**: Across OpenRouter upstream providers, strict JSON Schema mode handles flat nullable object fields (`{ value, evidence_quote, gap_reason }`) more reliably than `anyOf` unions. The Zod schema sends the flat object shape on the wire and transforms/validates it into the exact `{ value, evidence_quote } | { value: null, gap_reason }` union on parse.
- **Hallucination defense**: Normalized evidence quotes must appear as an exact substring of the version's normalized text. Any quote that fails validation discards the extracted value, records `value = null`, `gap_reason = 'evidence_not_found'`, and preserves `rejected_quote` for debugging. A Postgres `CHECK` constraint enforces this invariant at the database level as well.

## Reviews & Re-extraction Carry-Over

### Append-Only Reviews Beside Raw Extractions
- `extracted_values` holds the immutable raw LLM output. `reviews` are append-only rows (`approve` or `correct` + optional `note`), and the effective value is derived from the latest review.
- Never mutating raw extractions ensures v2 carry-over always compares raw v2 extraction against raw v1 extraction, even when v1 was corrected by a human.

### Carry-Over Matching Semantics
- Fields match by `field_key`, never by character offset or line number.
- A non-gap field is `unchanged` when both its raw `value` and `normalized_quote` equal the latest prior `extracted` version's row for that `field_key`. Unchanged fields with a prior review copy that latest review (`carried_over = true`, `source_review_id` linked). Unchanged fields without a prior review remain `pending` (`change_status = 'unchanged'`).
- A gap field (`value: null`) only carries over a prior review if the baseline version also had a gap with the same `gap_reason` and a human review.
- **Superseding mid-extraction**: If a new version arrives while a previous version is extracting, the older job transitions to `superseded` on claim or completion, retains its `extraction_runs` and `extracted_values` for audit/history, and never becomes `current_version_id`. Carry-over always baselines against the latest version that finished with `status = 'extracted'`.

### Progress Counts Semantics
- `GET /documents/:id/progress` returns `{ total, pending, approved, corrected, carriedOver, gaps }` where `pending + approved + corrected = total`, and `carriedOver` counts how many of `approved + corrected` originated from carry-over.

## UI Decisions

### Polling vs WebSockets / SSE
- Document extraction is a low-frequency state transition (seconds, once per upload). TanStack Query `refetchInterval` polls every 2 seconds only while at least one document (or the viewed document) is `queued` or `extracting`, then stops automatically. No extra websocket infrastructure or reconnect logic is needed.

## Deliberate Cuts & What Changes at 10,000 Documents

### Deliberate Cuts (Scoped for Take-Home)
- No authentication/RBAC (single reviewer persona).
- PDF blobs live in Postgres `document_files` rather than S3/GCS.
- No OCR fallback for scanned image-only PDFs (text-layer PDFs only).
- Offset-based pagination/filtering is minimal on the list view.

### What Changes at 10,000+ Documents
1. **Object storage for PDFs**: Move `document_files.content` out of Postgres to S3/GCS keyed by SHA-256 content hash, using presigned URLs for uploads so API memory does not buffer large files.
2. **List pagination & denormalized progress**: Replace per-document review aggregation on list queries with cursor-based pagination and materialized/triggered progress counters on `document_versions`.
3. **LLM concurrency & rate limiting**: Partition BullMQ queues by priority/provider with BullMQ rate limiters, per-tenant token budgets, and prompt caching for long multi-page documents.
4. **Multi-page chunking & OCR**: Add an OCR stage (Textract/Document AI) for image PDFs and page-anchored extraction with page number provenance instead of single-prompt full-text extraction.
5. **Reconciler scaling**: Add `SELECT ... FOR UPDATE SKIP LOCKED` batching on the reconciler and run a single leader-elected reconciler instance (or advisory lock) when scaling workers horizontally.
