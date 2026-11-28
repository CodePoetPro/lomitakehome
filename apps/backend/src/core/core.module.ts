import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { type AppEnv, validateEnv } from '../config/env.js';
import { DatabaseModule } from '../database/database.module.js';
import { JobsQueueModule } from '../jobs/jobs-queue.module.js';

export function parseRedisUrl(redisUrl: string): {
  host: string;
  port: number;
  password?: string;
  db?: number;
} {
  const parsed = new URL(redisUrl);
  const dbPath = parsed.pathname.replace(/^\//, '');
  return {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number(parsed.port) : 6379,
    ...(parsed.password ? { password: decodeURIComponent(parsed.password) } : {}),
    ...(dbPath ? { db: Number(dbPath) } : {}),
  };
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
      validate: validateEnv,
    }),
    DatabaseModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => ({
        connection: {
          ...parseRedisUrl(config.get('REDIS_URL', { infer: true })),
          maxRetriesPerRequest: null,
        },
      }),
    }),
    JobsQueueModule,
  ],
  exports: [ConfigModule, DatabaseModule, JobsQueueModule],
})
export class CoreModule {}
