import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgres://lomi:lomi@localhost:5432/lomi'),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  // LLM (OpenRouter / OpenAI-compatible)
  OPENROUTER_API_KEY: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
  LLM_MODEL: z.string().min(1).default('openai/gpt-4o-mini'),
  LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).default(45_000),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(200).default(2000),
  LLM_RETRY_ATTEMPTS: z.coerce.number().int().min(1).max(5).default(3),
  LLM_BUDGET_MAX_TOKENS: z.coerce.number().int().min(500).default(16_000),
  LLM_BUDGET_MAX_COST_USD: z.coerce.number().positive().default(0.05),
  LLM_INPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(0.15),
  LLM_OUTPUT_PRICE_PER_MILLION: z.coerce.number().nonnegative().default(0.6),

  // Worker lease & reconciler
  WORKER_LEASE_MS: z.coerce.number().int().min(1000).default(60_000),
  WORKER_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  RECONCILER_INTERVAL_MS: z.coerce.number().int().min(1000).default(30_000),
  FIXTURES_DIR: z.string().optional(),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function validateEnv(raw: Record<string, unknown>): AppEnv {
  return EnvSchema.parse(raw);
}

export function resolveLlmApiKey(env: Pick<AppEnv, 'LLM_API_KEY' | 'OPENROUTER_API_KEY'>): string | undefined {
  const key = env.LLM_API_KEY?.trim() || env.OPENROUTER_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}
