import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { JobLeaseService } from '../jobs/job-lease.service.js';
import { ExtractionOrchestratorService } from './extraction-orchestrator.service.js';
import { LlmExtractionService } from './llm-extraction.service.js';
import { PdfParserService } from './pdf-parser.service.js';

@Module({
  imports: [CoreModule],
  providers: [
    PdfParserService,
    LlmExtractionService,
    JobLeaseService,
    ExtractionOrchestratorService,
  ],
  exports: [
    PdfParserService,
    LlmExtractionService,
    JobLeaseService,
    ExtractionOrchestratorService,
  ],
})
export class ExtractionModule {}
