import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { CoreModule } from '../core/core.module.js';

@Module({
  imports: [CoreModule, ScheduleModule.forRoot()],
})
export class WorkerModule {}
