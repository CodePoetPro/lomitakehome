import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ExtractionQueueService } from './extraction-queue.service.js';
import { JobLeaseService } from './job-lease.service.js';

@Injectable()
export class ReconcilerService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ReconcilerService.name);
  private running = false;

  constructor(
    private readonly jobLease: JobLeaseService,
    private readonly extractionQueue: ExtractionQueueService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.reconcileOnce();
  }

  @Interval(30_000)
  async scheduledReconcile(): Promise<void> {
    await this.reconcileOnce();
  }

  async reconcileOnce(): Promise<{
    failedExpired: number;
    supersededStale: number;
    requeued: number;
  }> {
    if (this.running) {
      return { failedExpired: 0, supersededStale: 0, requeued: 0 };
    }
    this.running = true;
    try {
      const failedExpired = await this.jobLease.failExpiredExhaustedJobs();
      const supersededStale = await this.jobLease.supersedeStalePendingJobs();
      const recoverable = await this.jobLease.findRecoverableVersionIds();

      let requeued = 0;
      for (const versionId of recoverable) {
        const ok = await this.extractionQueue.enqueueVersion(versionId);
        if (ok) requeued += 1;
      }

      if (failedExpired > 0 || supersededStale > 0 || requeued > 0) {
        this.logger.log(
          `Reconciler tick: requeued=${requeued}, failedExpired=${failedExpired}, supersededStale=${supersededStale}`,
        );
      }

      return { failedExpired, supersededStale, requeued };
    } catch (error) {
      this.logger.error(
        `Reconciler tick failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { failedExpired: 0, supersededStale: 0, requeued: 0 };
    } finally {
      this.running = false;
    }
  }
}
