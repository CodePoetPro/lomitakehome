import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ExtractionOrchestratorService } from '../extraction/extraction-orchestrator.service.js';
import { EXTRACTION_QUEUE_NAME, type ExtractVersionJobData } from './queue.constants.js';

@Injectable()
@Processor(EXTRACTION_QUEUE_NAME, { concurrency: 3 })
export class ExtractionProcessor extends WorkerHost {
  private readonly logger = new Logger(ExtractionProcessor.name);

  constructor(private readonly orchestrator: ExtractionOrchestratorService) {
    super();
  }

  async process(job: Job<ExtractVersionJobData>): Promise<void> {
    await this.orchestrator.processVersion(job.data.versionId);
  }

  @OnWorkerEvent('error')
  onWorkerError(error: Error): void {
    this.logger.warn(`BullMQ worker error (reconciler will recover from Postgres): ${error.message}`);
  }
}
