import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { AppEnv } from '../config/env.js';
import {
  DocumentEntity,
  DocumentFileEntity,
  DocumentVersionEntity,
} from '../database/entities/index.js';
import { ExtractionQueueService } from '../jobs/extraction-queue.service.js';
import { JobLeaseService } from '../jobs/job-lease.service.js';
import { ExtractionCallError, LlmExtractionService } from './llm-extraction.service.js';
import { PdfParseError, PdfParserService } from './pdf-parser.service.js';

@Injectable()
export class ExtractionOrchestratorService {
  private readonly logger = new Logger(ExtractionOrchestratorService.name);
  private readonly workerId = `worker-${process.pid}-${randomUUID().slice(0, 8)}`;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<AppEnv, true>,
    private readonly jobLease: JobLeaseService,
    private readonly pdfParser: PdfParserService,
    private readonly llmExtraction: LlmExtractionService,
    private readonly extractionQueue: ExtractionQueueService,
  ) {}

  async processVersion(versionId: string): Promise<void> {
    const leaseMs = this.config.get('WORKER_LEASE_MS', { infer: true });
    const claim = await this.jobLease.claimJob(versionId, this.workerId, leaseMs);

    if (claim.outcome === 'superseded') {
      this.logger.log(`Version ${versionId} was superseded before claim; skipping`);
      return;
    }
    if (claim.outcome === 'skipped') {
      this.logger.debug(`Version ${versionId} already claimed or terminal; skipping`);
      return;
    }

    const { job } = claim;
    const heartbeatMs = Math.max(1000, Math.floor(leaseMs / 3));
    const heartbeatTimer = setInterval(() => {
      void this.jobLease
        .heartbeatLease(versionId, this.workerId, leaseMs)
        .catch((err) =>
          this.logger.warn(
            `Lease heartbeat error for version ${versionId}: ${
              err instanceof Error ? err.message : String(err)
            }`,
          ),
        );
    }, heartbeatMs);
    heartbeatTimer.unref?.();

    try {
      const version = await this.dataSource.getRepository(DocumentVersionEntity).findOneByOrFail({
        id: versionId,
      });
      const doc = await this.dataSource.getRepository(DocumentEntity).findOneByOrFail({
        id: version.documentId,
      });

      // Parse and store normalized text on DocumentVersion before calling the LLM.
      let parsedText = version.parsedText;
      if (!parsedText || !version.normalizedText) {
        const file = await this.dataSource.getRepository(DocumentFileEntity).findOneByOrFail({
          versionId,
        });
        const parsed = await this.pdfParser.parse(file.content);
        parsedText = parsed.parsedText;
        await this.dataSource.getRepository(DocumentVersionEntity).update(
          { id: versionId },
          {
            parsedText: parsed.parsedText,
            normalizedText: parsed.normalizedText,
            pageCount: parsed.pageCount,
          },
        );
      }

      const extraction = await this.llmExtraction.extract(doc.type, parsedText);

      const outcome = await this.jobLease.commitExtractionResult({
        versionId,
        workerId: this.workerId,
        attemptNumber: job.attempts,
        fields: extraction.fields,
        run: {
          modelName: extraction.modelName,
          provider: extraction.provider,
          modelId: extraction.modelId,
          instructions: extraction.instructions,
          prompt: extraction.prompt,
          rawResponse: extraction.rawResponse,
          inputTokens: extraction.inputTokens,
          outputTokens: extraction.outputTokens,
          totalTokens: extraction.totalTokens,
          costUsd: extraction.costUsd,
          durationMs: extraction.durationMs,
        },
      });

      this.logger.log(
        `Version ${versionId} (doc=${doc.id}, v${version.versionNumber}) finished with status=${outcome.finalStatus}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isParseError = error instanceof PdfParseError;
      const isCallError = error instanceof ExtractionCallError;
      const retryable = !isParseError && (isCallError ? error.retryable : true);

      this.logger.error(
        `Extraction failed for version ${versionId} (attempt ${job.attempts}/${job.maxAttempts}): ${message}`,
      );

      const nextState = await this.jobLease.markFailedOrRetry({
        versionId,
        workerId: this.workerId,
        errorMessage: message,
        retryable,
        failedRun: isCallError
          ? {
              attemptNumber: job.attempts,
              modelName: error.modelName,
              modelId: error.modelId,
              instructions: error.instructions,
              prompt: error.prompt,
              rawResponse: error.rawResponse,
              durationMs: error.durationMs,
            }
          : undefined,
      });

      if (nextState === 'queued') {
        await this.extractionQueue.enqueueVersion(versionId);
      }
    } finally {
      clearInterval(heartbeatTimer);
    }
  }
}
