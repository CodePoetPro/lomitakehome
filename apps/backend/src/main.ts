import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api/api.module.js';
import type { AppEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('ApiBootstrap');
  const app = await NestFactory.create(ApiModule);
  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);

  const corsOrigin = config.get('CORS_ORIGIN', { infer: true });
  app.enableCors({
    origin: corsOrigin === '*' ? true : corsOrigin.split(',').map((s) => s.trim()),
  });

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  logger.log(`HTTP API listening on http://0.0.0.0:${port}`);
}

bootstrap().catch((err) => {
  console.error('[api] Fatal startup error:', err);
  process.exit(1);
});
