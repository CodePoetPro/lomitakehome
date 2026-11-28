import { Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { ExtractionJobStatus } from '@lomi/shared';
import {
  DocumentEntity,
  DocumentVersionEntity,
  ExtractedValueEntity,
  ExtractionJobEntity,
  ExtractionRunEntity,
  ReviewEntity,
} from '../database/entities/index.js';
import { sortReviewsDesc } from '../documents/document-presenter.js';
import {
  computeCarryOverDiff,
  type BaselineFieldRecord,
  type ValidatedFieldExtraction,
} from '../extraction/domain/index.js';

export type ClaimResult =
  | { outcome: 'claimed'; job: ExtractionJobEntity }
  | { outcome: 'superseded' }
  | { outcome: 'skipped' };

export interface CommitExtractionParams {
  versionId: string;
  workerId: string;
  attemptNumber: number;
  fields: ValidatedFieldExtraction[];
  run: {
    modelName: string;
    provider: string | null;
    modelId: string;
    instructions: string;
    prompt: string;
    rawResponse: string;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    costUsd: number | null;
    durationMs: number;
  };
}

export interface MarkFailureParams {
  versionId: string;
  workerId: string;
  errorMessage: string;
  retryable: boolean;
  failedRun?: {
    attemptNumber: number;
    modelName: string;
    modelId: string;
    instructions: string;
    prompt: string;
    rawResponse: string | null;
    durationMs: number;
  };
}

@Injectable()
export class JobLeaseService {
  private readonly logger = new Logger(JobLeaseService.name);

  constructor(private readonly dataSource: DataSource) {}

  async claimJob(
    versionId: string,
    workerId: string,
    leaseMs: number,
  ): Promise<ClaimResult> {
    // If a newer version already exists for this document, mark this job superseded instead of claiming it.
    const supersededRows = (await this.dataSource.query(
      `
      UPDATE extraction_jobs ej
      SET status = 'superseded',
          worker_id = NULL,
          lease_expires_at = NULL,
          updated_at = now()
      FROM document_versions dv
      WHERE ej.version_id = dv.id
        AND ej.version_id = $1
        AND ej.status IN ('queued', 'extracting')
        AND EXISTS (
          SELECT 1
          FROM document_versions newer
          WHERE newer.document_id = dv.document_id
            AND newer.version_number > dv.version_number
        )
      RETURNING ej.id
      `,
      [versionId],
    )) as [Array<{ id: string }>, number];

    if (Array.isArray(supersededRows[0]) && supersededRows[0].length > 0) {
      return { outcome: 'superseded' };
    }

    // Atomic compare-and-claim so two workers can never claim the same job simultaneously.
    const claimedResult = (await this.dataSource.query(
      `
      UPDATE extraction_jobs
      SET status = 'extracting',
          attempts = attempts + 1,
          worker_id = $1,
          lease_expires_at = now() + ($2::bigint * interval '1 millisecond'),
          started_at = COALESCE(started_at, now()),
          updated_at = now()
      WHERE version_id = $3
        AND attempts < max_attempts
        AND (
          status = 'queued'
          OR (status = 'extracting' AND lease_expires_at IS NOT NULL AND lease_expires_at < now())
        )
      RETURNING id
      `,
      [workerId, leaseMs, versionId],
    )) as [Array<{ id: string }>, number];

    const claimedIds = Array.isArray(claimedResult[0]) ? claimedResult[0] : [];
    if (claimedIds.length === 0) {
      return { outcome: 'skipped' };
    }

    const job = await this.dataSource.getRepository(ExtractionJobEntity).findOneByOrFail({
      id: claimedIds[0].id,
    });
    return { outcome: 'claimed', job };
  }

  async heartbeatLease(
    versionId: string,
    workerId: string,
    leaseMs: number,
  ): Promise<boolean> {
    const result = (await this.dataSource.query(
      `
      UPDATE extraction_jobs
      SET lease_expires_at = now() + ($1::bigint * interval '1 millisecond'),
          updated_at = now()
      WHERE version_id = $2
        AND worker_id = $3
        AND status = 'extracting'
      RETURNING id
      `,
      [leaseMs, versionId, workerId],
    )) as [Array<{ id: string }>, number];

    return Array.isArray(result[0]) && result[0].length > 0;
  }

  async commitExtractionResult(
    params: CommitExtractionParams,
  ): Promise<{ finalStatus: ExtractionJobStatus | 'lost_lease'; runId?: string }> {
    return this.dataSource.transaction(async (manager) => {
      const version = await manager.getRepository(DocumentVersionEntity).findOne({
        where: { id: params.versionId },
      });
      if (!version) {
        return { finalStatus: 'lost_lease' };
      }

      // Lock document first to serialize against concurrent POST /documents/:id/versions.
      await manager
        .getRepository(DocumentEntity)
        .createQueryBuilder('doc')
        .setLock('pessimistic_write')
        .where('doc.id = :docId', { docId: version.documentId })
        .getOne();

      const job = await manager
        .getRepository(ExtractionJobEntity)
        .createQueryBuilder('job')
        .setLock('pessimistic_write')
        .where('job.version_id = :versionId', { versionId: params.versionId })
        .getOne();

      if (!job || job.status !== 'extracting' || job.workerId !== params.workerId) {
        this.logger.warn(
          `Worker ${params.workerId} lost lease for version ${params.versionId}; discarding commit`,
        );
        return { finalStatus: 'lost_lease' };
      }

      const newerVersion = await manager
        .getRepository(DocumentVersionEntity)
        .createQueryBuilder('ver')
        .where('ver.document_id = :docId', { docId: version.documentId })
        .andWhere('ver.version_number > :verNum', { verNum: version.versionNumber })
        .getOne();
      const isSuperseded = newerVersion !== null;

      const runRepo = manager.getRepository(ExtractionRunEntity);
      const savedRun = await runRepo.save(
        runRepo.create({
          jobId: job.id,
          versionId: version.id,
          attemptNumber: params.attemptNumber,
          modelName: params.run.modelName,
          provider: params.run.provider,
          modelId: params.run.modelId,
          instructions: params.run.instructions,
          prompt: params.run.prompt,
          rawResponse: params.run.rawResponse,
          status: 'succeeded',
          errorMessage: null,
          inputTokens: params.run.inputTokens,
          outputTokens: params.run.outputTokens,
          totalTokens: params.run.totalTokens,
          costUsd: params.run.costUsd !== null ? params.run.costUsd.toFixed(6) : null,
          durationMs: params.run.durationMs,
        }),
      );

      // Carry-over baseline is the latest prior version that finished extracting (never a superseded or failed version).
      let baseline: BaselineFieldRecord[] | null = null;
      if (!isSuperseded) {
        const baselineVersion = await manager
          .getRepository(DocumentVersionEntity)
          .createQueryBuilder('ver')
          .innerJoin(ExtractionJobEntity, 'j', 'j.version_id = ver.id')
          .where('ver.document_id = :docId', { docId: version.documentId })
          .andWhere('ver.version_number < :verNum', { verNum: version.versionNumber })
          .andWhere('j.status = :status', { status: 'extracted' })
          .orderBy('ver.version_number', 'DESC')
          .getOne();

        if (baselineVersion) {
          const prevValues = await manager.getRepository(ExtractedValueEntity).find({
            where: { versionId: baselineVersion.id },
          });
          const prevIds = prevValues.map((v) => v.id);
          const prevReviews =
            prevIds.length > 0
              ? await manager.getRepository(ReviewEntity).find({
                  where: { extractedValueId: In(prevIds) },
                })
              : [];

          const reviewsByVal = new Map<string, ReviewEntity[]>();
          for (const rev of prevReviews) {
            const list = reviewsByVal.get(rev.extractedValueId) ?? [];
            list.push(rev);
            reviewsByVal.set(rev.extractedValueId, list);
          }

          baseline = prevValues.map((pv) => {
            const latest = sortReviewsDesc(reviewsByVal.get(pv.id) ?? [])[0] ?? null;
            return {
              id: pv.id,
              fieldKey: pv.fieldKey,
              value: pv.value,
              normalizedQuote: pv.normalizedQuote,
              gapReason: pv.gapReason,
              latestReview: latest
                ? {
                    id: latest.id,
                    action: latest.action,
                    correctedValue: latest.correctedValue,
                    note: latest.note,
                  }
                : null,
            };
          });
        }
      }

      const decisions = computeCarryOverDiff(params.fields, baseline);

      // Idempotent replacement of this version's extracted values within one transaction,
      // backed by UNIQUE (version_id, field_key).
      const valueRepo = manager.getRepository(ExtractedValueEntity);
      await valueRepo.delete({ versionId: version.id });

      const insertedValues = await valueRepo.save(
        decisions.map((decision) =>
          valueRepo.create({
            versionId: version.id,
            runId: savedRun.id,
            fieldKey: decision.field.fieldKey,
            fieldType: decision.field.fieldType,
            value: decision.field.value,
            evidenceQuote: decision.field.evidenceQuote,
            normalizedQuote: decision.field.normalizedQuote,
            evidenceStartOffset: decision.field.evidenceStartOffset,
            evidenceEndOffset: decision.field.evidenceEndOffset,
            gapReason: decision.field.gapReason,
            rejectedQuote: decision.field.rejectedQuote,
            changeStatus: decision.changeStatus,
            previousValueId: decision.previousValueId,
          }),
        ),
      );

      if (!isSuperseded) {
        const valueByKey = new Map(insertedValues.map((v) => [v.fieldKey, v]));
        const reviewRepo = manager.getRepository(ReviewEntity);
        const carryOvers: ReviewEntity[] = [];

        for (const decision of decisions) {
          if (!decision.carryOverReview) continue;
          const inserted = valueByKey.get(decision.field.fieldKey);
          if (!inserted) continue;
          carryOvers.push(
            reviewRepo.create({
              extractedValueId: inserted.id,
              action: decision.carryOverReview.action,
              correctedValue: decision.carryOverReview.correctedValue,
              note: decision.carryOverReview.note,
              carriedOver: true,
              sourceReviewId: decision.carryOverReview.sourceReviewId,
            }),
          );
        }

        if (carryOvers.length > 0) {
          await reviewRepo.save(carryOvers);
        }
      }

      const finalStatus: ExtractionJobStatus = isSuperseded ? 'superseded' : 'extracted';
      await manager.getRepository(ExtractionJobEntity).update(
        { id: job.id },
        {
          status: finalStatus,
          workerId: null,
          leaseExpiresAt: null,
          lastError: null,
          completedAt: new Date(),
        },
      );

      return { finalStatus, runId: savedRun.id };
    });
  }

  async markFailedOrRetry(
    params: MarkFailureParams,
  ): Promise<'queued' | 'failed' | 'lost_lease'> {
    return this.dataSource.transaction(async (manager) => {
      const job = await manager
        .getRepository(ExtractionJobEntity)
        .createQueryBuilder('job')
        .setLock('pessimistic_write')
        .where('job.version_id = :versionId', { versionId: params.versionId })
        .getOne();

      if (!job || job.status !== 'extracting' || job.workerId !== params.workerId) {
        return 'lost_lease';
      }

      if (params.failedRun) {
        const runRepo = manager.getRepository(ExtractionRunEntity);
        await runRepo.save(
          runRepo.create({
            jobId: job.id,
            versionId: params.versionId,
            attemptNumber: params.failedRun.attemptNumber,
            modelName: params.failedRun.modelName,
            provider: null,
            modelId: params.failedRun.modelId,
            instructions: params.failedRun.instructions,
            prompt: params.failedRun.prompt,
            rawResponse: params.failedRun.rawResponse,
            status: 'failed',
            errorMessage: params.errorMessage,
            inputTokens: null,
            outputTokens: null,
            totalTokens: null,
            costUsd: null,
            durationMs: params.failedRun.durationMs,
          }),
        );
      }

      const shouldRetry = params.retryable && job.attempts < job.maxAttempts;
      const nextStatus: 'queued' | 'failed' = shouldRetry ? 'queued' : 'failed';

      await manager.getRepository(ExtractionJobEntity).update(
        { id: job.id },
        {
          status: nextStatus,
          workerId: null,
          leaseExpiresAt: null,
          lastError: params.errorMessage,
          completedAt: nextStatus === 'failed' ? new Date() : null,
        },
      );

      return nextStatus;
    });
  }

  async failExpiredExhaustedJobs(): Promise<number> {
    const result = (await this.dataSource.query(
      `
      UPDATE extraction_jobs
      SET status = 'failed',
          worker_id = NULL,
          lease_expires_at = NULL,
          last_error = COALESCE(last_error, 'Extraction lease expired after max attempts'),
          completed_at = now(),
          updated_at = now()
      WHERE status = 'extracting'
        AND lease_expires_at IS NOT NULL
        AND lease_expires_at < now()
        AND attempts >= max_attempts
      RETURNING id
      `,
    )) as [Array<{ id: string }>, number];

    return Array.isArray(result[0]) ? result[0].length : 0;
  }

  async supersedeStalePendingJobs(): Promise<number> {
    const result = (await this.dataSource.query(
      `
      UPDATE extraction_jobs ej
      SET status = 'superseded',
          worker_id = NULL,
          lease_expires_at = NULL,
          updated_at = now()
      FROM document_versions dv
      WHERE ej.version_id = dv.id
        AND (
          ej.status = 'queued'
          OR (ej.status = 'extracting' AND ej.lease_expires_at IS NOT NULL AND ej.lease_expires_at < now())
        )
        AND EXISTS (
          SELECT 1
          FROM document_versions newer
          WHERE newer.document_id = dv.document_id
            AND newer.version_number > dv.version_number
        )
      RETURNING ej.id
      `,
    )) as [Array<{ id: string }>, number];

    return Array.isArray(result[0]) ? result[0].length : 0;
  }

  async findRecoverableVersionIds(): Promise<string[]> {
    const rows = (await this.dataSource.query(
      `
      SELECT version_id
      FROM extraction_jobs
      WHERE (status = 'queued' AND attempts < max_attempts)
         OR (
           status = 'extracting'
           AND lease_expires_at IS NOT NULL
           AND lease_expires_at < now()
           AND attempts < max_attempts
         )
      ORDER BY created_at ASC
      `,
    )) as Array<{ version_id: string }>;

    return rows.map((row) => row.version_id);
  }
}
