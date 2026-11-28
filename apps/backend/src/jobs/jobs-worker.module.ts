import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { ExtractionModule } from '../extraction/extraction.module.js';
import { ExtractionProcessor } from './extraction.processor.js';
import { ReconcilerService } from './reconciler.service.js';

@Module({
  imports: [CoreModule, ExtractionModule],
  providers: [ExtractionProcessor, ReconcilerService],
  exports: [ExtractionProcessor, ReconcilerService],
})
export class JobsWorkerModule {}
