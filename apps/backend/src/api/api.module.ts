import { Module } from '@nestjs/common';
import { CoreModule } from '../core/core.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { HealthController } from './health.controller.js';

@Module({
  imports: [CoreModule, DocumentsModule],
  controllers: [HealthController],
})
export class ApiModule {}
