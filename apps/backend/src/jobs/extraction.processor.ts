import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ExtractionOrchestratorService } from '../extraction/extraction-orchestrator.service.js';
import { EXTRACTION_QUEUE_NAME, type ExtractVersionJobData } from './queue.constants.js';

@Injectable()
@Processor(EXTRACTION_QUEUE_NAME, { concurrency: 3 })
export class ExtractionProcessor extends WorkerHost {
  constructor(private readonly orchestrator: ExtractionOrchestratorService) {
    super();
  }

  async process(job: Job<ExtractVersionJobData>): Promise<void> {
    await this.orchestrator.processVersion(job.data.versionId);
  }
}
