import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { AiService } from '@nestjs/ai';
import { FakeModel, overrideModels, type FakeAnswer } from '@nestjs/ai/testing';
import type { Queue } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { DocumentDetailDto, DocumentProgressDto } from '@lomi/shared';
import { ApiModule } from '../src/api/api.module.js';
import { createDataSource } from '../src/database/data-source.js';
import {
  DocumentVersionEntity,
  ExtractedValueEntity,
  ExtractionJobEntity,
} from '../src/database/entities/index.js';
import { DocumentsController } from '../src/documents/documents.controller.js';
import { ExtractionOrchestratorService } from '../src/extraction/extraction-orchestrator.service.js';
import { ExtractionProcessor } from '../src/jobs/extraction.processor.js';
import { EXTRACTION_QUEUE_NAME } from '../src/jobs/queue.constants.js';
import { ReconcilerService } from '../src/jobs/reconciler.service.js';
import { ReviewsController } from '../src/reviews/reviews.controller.js';
import { WorkerModule } from '../src/worker/worker.module.js';

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  'postgres://lomi:lomi@localhost:5432/lomi_test';
const TEST_REDIS_URL =
  process.env.TEST_REDIS_URL ?? process.env.REDIS_URL ?? 'redis://localhost:6379/1';

const FIXTURES_DIR = resolve(process.cwd(), '../../fixtures/documents');
const INVOICE_V1_PDF = readFileSync(resolve(FIXTURES_DIR, 'invoice-001.pdf'));
const INVOICE_V2_PDF = readFileSync(resolve(FIXTURES_DIR, 'invoice-001.v2.pdf'));

function invoiceV1Answer() {
  return {
    object: {
      invoice_number: {
        value: 'INV-2025-0847',
        evidence_quote: 'Invoice Number: INV-2025-0847',
        gap_reason: null,
      },
      issue_date: {
        value: '2025-09-14',
        evidence_quote: 'Issue Date: 2025-09-14',
        gap_reason: null,
      },
      due_date: {
        value: '2025-10-14',
        evidence_quote: 'Due Date: 2025-10-14',
        gap_reason: null,
      },
      vendor_name: {
        value: 'MERIDIAN OFFICE SUPPLIES LLC',
        evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC',
        gap_reason: null,
      },
      total_amount: {
        value: '$5,230.29',
        evidence_quote: 'Total Due: $5,230.29',
        gap_reason: null,
      },
    },
    usage: { inputTokens: 300, outputTokens: 120 },
  };
}

function invoiceV2Answer() {
  return {
    object: {
      invoice_number: {
        value: 'INV-2025-0847',
        evidence_quote: 'Invoice Number: INV-2025-0847',
        gap_reason: null,
      },
      issue_date: {
        value: '2025-09-14',
        evidence_quote: 'Issue Date: 2025-09-14',
        gap_reason: null,
      },
      due_date: {
        value: '2025-11-13',
        evidence_quote: 'Due Date: 2025-11-13',
        gap_reason: null,
      },
      vendor_name: {
        value: 'MERIDIAN OFFICE SUPPLIES LLC',
        evidence_quote: 'MERIDIAN OFFICE SUPPLIES LLC',
        gap_reason: null,
      },
      total_amount: {
        value: '$6,126.45',
        evidence_quote: 'Total Due: $6,126.45',
        gap_reason: null,
      },
    },
    usage: { inputTokens: 340, outputTokens: 130 },
  };
}

async function waitFor<T>(
  fn: () => Promise<T>,
  predicate: (val: T) => boolean,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastVal: T;
  while (Date.now() < deadline) {
    lastVal = await fn();
    if (predicate(lastVal)) {
      return lastVal;
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Condition not met within ${timeoutMs}ms; last value: ${JSON.stringify(lastVal!)}`);
}

describe('Extraction, Review, Carry-Over & Recovery Integration (Real Postgres + Redis)', () => {
  let apiApp: INestApplication;
  let workerApp: INestApplicationContext;
  let dataSource: DataSource;
  let queue: Queue;
  let fakeModel: FakeModel;
  let nextModelResponder: ((prompt: string) => Promise<FakeAnswer> | FakeAnswer) | null = null;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.REDIS_URL = TEST_REDIS_URL;
    process.env.WORKER_LEASE_MS = '5000';
    process.env.WORKER_MAX_ATTEMPTS = '3';
    process.env.LLM_RETRY_ATTEMPTS = '1';

    // Run migrations cleanly on the test database before booting Nest apps.
    const migrationDs = createDataSource(TEST_DB_URL);
    await migrationDs.initialize();
    await migrationDs.runMigrations({ transaction: 'all' });
    await migrationDs.destroy();

    fakeModel = new FakeModel(async (call) => {
      if (nextModelResponder) {
        return nextModelResponder(call.lastUserMessage ?? '');
      }
      const msg = call.lastUserMessage ?? '';
      return msg.includes('INVOICE (REVISED)') ? invoiceV2Answer() : invoiceV1Answer();
    });

    const apiModuleRef = await Test.createTestingModule({
      imports: [ApiModule],
    }).compile();
    apiApp = apiModuleRef.createNestApplication();
    await apiApp.init();

    const workerModuleRef = await overrideModels(
      Test.createTestingModule({
        imports: [WorkerModule],
      }),
      { default: fakeModel },
    ).compile();
    workerApp = workerModuleRef;
    await workerApp.init();

    dataSource = apiApp.get(DataSource);
    queue = apiApp.get<Queue>(getQueueToken(EXTRACTION_QUEUE_NAME));
  });

  beforeEach(async () => {
    nextModelResponder = null;
    await dataSource.query(
      'TRUNCATE TABLE reviews, extracted_values, extraction_runs, extraction_jobs, document_files, document_versions, documents CASCADE',
    );
    const redisClient = (await queue.getBackend().client) as unknown as {
      call: (command: string) => Promise<unknown>;
    };
    await redisClient.call('FLUSHDB');
  });

  afterAll(async () => {
    if (workerApp) await workerApp.close();
    if (apiApp) await apiApp.close();
  });

  it('keeps API and Worker module graphs strictly isolated', () => {
    expect(() => apiApp.get(AiService)).toThrow();
    expect(() => apiApp.get(ExtractionProcessor)).toThrow();
    expect(() => apiApp.get(ReconcilerService)).toThrow();
    expect(() => workerApp.get(DocumentsController)).toThrow();
    expect(() => workerApp.get(ReviewsController)).toThrow();
    expect(workerApp.get(AiService)).toBeDefined();
    expect(workerApp.get(ReconcilerService)).toBeDefined();
  });

  it('acceptance: invoice v1 -> review all 5 -> upload invoice v2 leaves exactly the 2 changed fields pending', async () => {
    const uploadV1 = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .field('title', 'Invoice — Meridian Office Supplies')
      .attach('file', INVOICE_V1_PDF, 'invoice-001.pdf')
      .expect(201);

    const createdDoc = uploadV1.body as DocumentDetailDto;
    expect(createdDoc.currentVersionNumber).toBe(1);

    const extractedV1 = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${createdDoc.id}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );

    expect(extractedV1.values).toHaveLength(5);
    expect(extractedV1.viewedVersion.parsedText).toContain('MERIDIAN OFFICE SUPPLIES LLC');
    expect(extractedV1.runs).toHaveLength(1);
    expect(extractedV1.runs[0].totalTokens).toBe(420);

    // Review all 5 fields on v1 (4 approvals, 1 correction with note).
    for (const val of extractedV1.values) {
      if (val.fieldKey === 'vendor_name') {
        await request(apiApp.getHttpServer())
          .post(`/values/${val.id}/review`)
          .send({
            action: 'correct',
            correctedValue: 'Meridian Office Supplies LLC',
            note: 'Title case preferred',
          })
          .expect(201);
      } else {
        await request(apiApp.getHttpServer())
          .post(`/values/${val.id}/review`)
          .send({ action: 'approve' })
          .expect(201);
      }
    }

    const v1Progress = (
      await request(apiApp.getHttpServer()).get(`/documents/${createdDoc.id}/progress`).expect(200)
    ).body as DocumentProgressDto;
    expect(v1Progress).toMatchObject({
      total: 5,
      pending: 0,
      approved: 4,
      corrected: 1,
      carriedOver: 0,
      gaps: 0,
    });

    // Upload invoice v2.
    await request(apiApp.getHttpServer())
      .post(`/documents/${createdDoc.id}/versions`)
      .attach('file', INVOICE_V2_PDF, 'invoice-001.v2.pdf')
      .expect(201);

    const extractedV2 = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${createdDoc.id}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.currentVersionNumber === 2 && doc.status === 'extracted',
    );

    const pendingFields = extractedV2.values.filter((v) => v.reviewStatus === 'pending');
    const carriedOverFields = extractedV2.values.filter((v) => v.carriedOver);

    expect(pendingFields.map((v) => v.fieldKey).sort()).toEqual(['due_date', 'total_amount']);
    expect(carriedOverFields.map((v) => v.fieldKey).sort()).toEqual([
      'invoice_number',
      'issue_date',
      'vendor_name',
    ]);

    // Pending items sort first.
    expect(extractedV2.values.slice(0, 2).every((v) => v.reviewStatus === 'pending')).toBe(true);

    // Changed fields include previous value and previous review.
    const totalField = extractedV2.values.find((v) => v.fieldKey === 'total_amount')!;
    expect(totalField.changeStatus).toBe('changed');
    expect(totalField.value).toBe('$6,126.45');
    expect(totalField.previousValue?.value).toBe('$5,230.29');
    expect(totalField.previousValue?.latestReview?.action).toBe('approve');

    // Carried-over correction keeps raw extraction untouched and derives effectiveValue.
    const vendorField = extractedV2.values.find((v) => v.fieldKey === 'vendor_name')!;
    expect(vendorField.value).toBe('MERIDIAN OFFICE SUPPLIES LLC');
    expect(vendorField.effectiveValue).toBe('Meridian Office Supplies LLC');
    expect(vendorField.carriedOver).toBe(true);
    expect(vendorField.latestReview?.sourceReviewId).toBeTruthy();

    // Old v1 stays completely queryable with its original values and reviews.
    const v1Historic = (
      await request(apiApp.getHttpServer())
        .get(`/documents/${createdDoc.id}/versions/1`)
        .expect(200)
    ).body as DocumentDetailDto;
    expect(v1Historic.viewedVersion.versionNumber).toBe(1);
    expect(v1Historic.values.find((v) => v.fieldKey === 'total_amount')?.value).toBe('$5,230.29');
  });

  it('idempotent double run: extracting the same version twice never duplicates values', async () => {
    const upload = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .attach('file', INVOICE_V1_PDF, 'invoice-001.pdf')
      .expect(201);
    const docId = (upload.body as DocumentDetailDto).id;
    const versionId = (upload.body as DocumentDetailDto).currentVersionId;

    await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );

    // Simulate a duplicate delivery directly to the orchestrator AND a forced second run.
    const orchestrator = workerApp.get(ExtractionOrchestratorService);
    await orchestrator.processVersion(versionId);

    // Force status back to 'queued' and run a second full extraction on the same version.
    await dataSource
      .getRepository(ExtractionJobEntity)
      .update({ versionId }, { status: 'queued', attempts: 0 });
    await orchestrator.processVersion(versionId);

    const storedValues = await dataSource.getRepository(ExtractedValueEntity).find({
      where: { versionId },
    });
    expect(storedValues).toHaveLength(5);
  });

  it('recovers after a worker kill mid-extraction via expired lease reconciliation', async () => {
    const upload = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .attach('file', INVOICE_V1_PDF, 'invoice-001.pdf')
      .expect(201);
    const docId = (upload.body as DocumentDetailDto).id;
    const versionId = (upload.body as DocumentDetailDto).currentVersionId;

    await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );

    // Simulate a crashed worker that left the job stuck in 'extracting' with an expired lease.
    await dataSource.getRepository(ExtractedValueEntity).delete({ versionId });
    await dataSource.getRepository(ExtractionJobEntity).update(
      { versionId },
      {
        status: 'extracting',
        attempts: 1,
        workerId: 'dead-worker-pid-9999',
        leaseExpiresAt: new Date(Date.now() - 60_000),
        completedAt: null,
      },
    );

    const reconciler = workerApp.get(ReconcilerService);
    const summary = await reconciler.reconcileOnce();
    expect(summary.requeued).toBeGreaterThanOrEqual(1);

    const recovered = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );

    expect(recovered.values).toHaveLength(5);
    expect(recovered.attempts).toBe(2);
  });

  it('recovers after Redis FLUSHALL without losing any Postgres state or sticking jobs', async () => {
    // Pause worker briefly by removing queue jobs after upload and running FLUSHALL.
    const upload = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .attach('file', INVOICE_V1_PDF, 'invoice-001.pdf')
      .expect(201);
    const docId = (upload.body as DocumentDetailDto).id;
    const versionId = (upload.body as DocumentDetailDto).currentVersionId;

    await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );

    // Simulate a brand new version queued in Postgres right before Redis loses everything via FLUSHALL.
    await dataSource.getRepository(ExtractedValueEntity).delete({ versionId });
    await dataSource.getRepository(ExtractionJobEntity).update(
      { versionId },
      {
        status: 'queued',
        attempts: 0,
        workerId: null,
        leaseExpiresAt: null,
        completedAt: null,
      },
    );

    const redisClient = (await queue.getBackend().client) as unknown as {
      call: (command: string) => Promise<unknown>;
    };
    await redisClient.call('FLUSHALL');

    // Reconciler rebuilds Redis work from Postgres truth.
    const reconciler = workerApp.get(ReconcilerService);
    const summary = await reconciler.reconcileOnce();
    expect(summary.requeued).toBe(1);

    const recovered = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );
    expect(recovered.values).toHaveLength(5);
  });

  it('supersedes a version mid-extraction, keeps its results without making it current, and carries over from latest extracted', async () => {
    // Upload and extract v1, then approve all 5 fields.
    const uploadV1 = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .attach('file', INVOICE_V1_PDF, 'invoice-001.pdf')
      .expect(201);
    const docId = (uploadV1.body as DocumentDetailDto).id;

    const extractedV1 = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'extracted',
    );
    for (const val of extractedV1.values) {
      await request(apiApp.getHttpServer())
        .post(`/values/${val.id}/review`)
        .send({ action: 'approve' })
        .expect(201);
    }

    // Hold v2 mid-LLM call using a deferred promise.
    let v2StartedResolve!: () => void;
    const v2Started = new Promise<void>((r) => {
      v2StartedResolve = r;
    });
    let releaseV2!: () => void;
    const v2Gate = new Promise<void>((r) => {
      releaseV2 = r;
    });

    let callCount = 0;
    nextModelResponder = async () => {
      callCount += 1;
      if (callCount === 1) {
        v2StartedResolve();
        await v2Gate;
        return invoiceV2Answer();
      }
      return invoiceV2Answer();
    };

    // Upload v2 (pauses mid-extraction).
    await request(apiApp.getHttpServer())
      .post(`/documents/${docId}/versions`)
      .attach('file', INVOICE_V2_PDF, 'invoice-001.v2.pdf')
      .expect(201);

    await v2Started;

    // While v2 is still extracting, upload v3!
    await request(apiApp.getHttpServer())
      .post(`/documents/${docId}/versions`)
      .attach('file', INVOICE_V2_PDF, 'invoice-001.v3.pdf')
      .expect(201);

    // Wait for v3 to finish extracting while v2 is still in flight, then release v2.
    await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.currentVersionNumber === 3 && doc.status === 'extracted',
    );

    releaseV2();

    // Wait for v2's job to finish as 'superseded'.
    const v2Job = await waitFor(
      async () => {
        const v2 = await dataSource.getRepository(DocumentVersionEntity).findOneByOrFail({
          documentId: docId,
          versionNumber: 2,
        });
        return dataSource.getRepository(ExtractionJobEntity).findOneByOrFail({
          versionId: v2.id,
        });
      },
      (job) => job.status === 'superseded',
    );
    expect(v2Job.status).toBe('superseded');

    // v2's results are kept and queryable, but current_version_id remains v3.
    const v2Detail = (
      await request(apiApp.getHttpServer()).get(`/documents/${docId}/versions/2`).expect(200)
    ).body as DocumentDetailDto;
    expect(v2Detail.viewedVersion.status).toBe('superseded');
    expect(v2Detail.values).toHaveLength(5);

    const currentDetail = (
      await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200)
    ).body as DocumentDetailDto;
    expect(currentDetail.currentVersionNumber).toBe(3);
    expect(currentDetail.status).toBe('extracted');
    // v3 carried over the 3 unchanged fields from v1 (the latest extracted baseline).
    expect(currentDetail.progress.carriedOver).toBe(3);
    expect(currentDetail.progress.pending).toBe(2);
  });

  it('marks unparseable PDFs as failed and allows manual retry via POST /documents/:id/retry', async () => {
    const upload = await request(apiApp.getHttpServer())
      .post('/documents')
      .field('type', 'invoice')
      .attach('file', Buffer.from('not-a-valid-pdf'), 'corrupt.pdf')
      .expect(201);
    const docId = (upload.body as DocumentDetailDto).id;

    const failedDoc = await waitFor(
      async () => {
        const res = await request(apiApp.getHttpServer()).get(`/documents/${docId}`).expect(200);
        return res.body as DocumentDetailDto;
      },
      (doc) => doc.status === 'failed',
    );
    expect(failedDoc.lastError).toMatch(/Failed to parse PDF/i);

    const retried = await request(apiApp.getHttpServer())
      .post(`/documents/${docId}/retry`)
      .expect(200);
    expect(['queued', 'extracting', 'failed']).toContain((retried.body as DocumentDetailDto).status);
  });
});
