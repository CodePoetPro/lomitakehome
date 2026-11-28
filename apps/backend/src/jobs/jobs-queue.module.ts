import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ExtractionQueueService } from './extraction-queue.service.js';
import { EXTRACTION_QUEUE_NAME } from './queue.constants.js';

@Module({
  imports: [
    BullModule.registerQueue({
      name: EXTRACTION_QUEUE_NAME,
    }),
  ],
  providers: [ExtractionQueueService],
  exports: [BullModule, ExtractionQueueService],
})
export class JobsQueueModule {}
