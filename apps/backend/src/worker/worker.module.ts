import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AiModule } from '@nestjs/ai';
import { resolveLlmApiKey, type AppEnv } from '../config/env.js';
import { CoreModule } from '../core/core.module.js';
import { ExtractionModule } from '../extraction/extraction.module.js';
import { JobsWorkerModule } from '../jobs/jobs-worker.module.js';

const usageLogger = new Logger('AiUsage');

function createMissingKeyFetch(): typeof fetch {
  return async () => {
    throw new Error(
      'Missing OPENROUTER_API_KEY or LLM_API_KEY environment variable. Set it and retry extraction.',
    );
  };
}

@Module({
  imports: [
    CoreModule,
    ScheduleModule.forRoot(),
    AiModule.forRootAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => {
        const apiKey = resolveLlmApiKey({
          LLM_API_KEY: config.get('LLM_API_KEY', { infer: true }),
          OPENROUTER_API_KEY: config.get('OPENROUTER_API_KEY', { infer: true }),
        });
        const baseURL = config.get('LLM_BASE_URL', { infer: true });
        const modelId = config.get('LLM_MODEL', { infer: true });
        const timeoutMs = config.get('LLM_TIMEOUT_MS', { infer: true });
        const retryAttempts = config.get('LLM_RETRY_ATTEMPTS', { infer: true });
        const maxOutputTokens = config.get('LLM_MAX_OUTPUT_TOKENS', { infer: true });
        const maxTokens = config.get('LLM_BUDGET_MAX_TOKENS', { infer: true });
        const maxCost = config.get('LLM_BUDGET_MAX_COST_USD', { infer: true });
        const inputPrice = config.get('LLM_INPUT_PRICE_PER_MILLION', { infer: true });
        const outputPrice = config.get('LLM_OUTPUT_PRICE_PER_MILLION', { infer: true });

        const provider = createOpenAICompatible({
          name: 'openrouter',
          baseURL,
          apiKey: apiKey ?? 'missing-api-key',
          supportsStructuredOutputs: true,
          includeUsage: true,
          headers: {
            'HTTP-Referer': 'https://lomilabs.ai',
            'X-Title': 'Lomi Document Extraction',
          },
          ...(apiKey ? {} : { fetch: createMissingKeyFetch() }),
        });

        return {
          models: {
            default: {
              model: provider(modelId),
              pricing: {
                input: inputPrice,
                output: outputPrice,
              },
              maxOutputTokens,
            },
          },
          defaults: {
            timeout: timeoutMs,
            retry: {
              attempts: retryAttempts,
            },
            budget: {
              maxTokens,
              maxCost,
            },
          },
          onUsage: (event) => {
            usageLogger.log(
              `${event.label ?? 'extraction'} model=${event.model.modelId} tokens=${event.usage.totalTokens} cost=$${(event.cost ?? 0).toFixed(6)}`,
            );
          },
        };
      },
    }),
    ExtractionModule,
    JobsWorkerModule,
  ],
})
export class WorkerModule {}
