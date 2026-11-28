import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import {
  EXTRACTION_QUEUE_NAME,
  EXTRACT_VERSION_JOB_NAME,
  type ExtractVersionJobData,
} from './queue.constants.js';

@Injectable()
export class ExtractionQueueService {
  private readonly logger = new Logger(ExtractionQueueService.name);

  constructor(
    @InjectQueue(EXTRACTION_QUEUE_NAME)
    private readonly queue: Queue<ExtractVersionJobData>,
  ) {}

  async enqueueVersion(versionId: string): Promise<boolean> {
    try {
      const existing = await this.queue.getJob(versionId);
      if (existing) {
        const state = await existing.getState();
        if (state === 'completed' || state === 'failed') {
          await existing.remove();
        } else {
          // Already waiting, active, delayed, or prioritized; deduplicate cleanly.
          return true;
        }
      }

      await this.queue.add(
        EXTRACT_VERSION_JOB_NAME,
        { versionId },
        {
          jobId: versionId,
          removeOnComplete: true,
          removeOnFail: true,
        },
      );
      return true;
    } catch (error) {
      this.logger.warn(
        `Failed to enqueue version ${versionId} to Redis (reconciler will pick it up from Postgres): ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  }
}
