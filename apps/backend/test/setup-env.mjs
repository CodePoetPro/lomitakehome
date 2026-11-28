process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://lomi:lomi@localhost:5432/lomi_test';
process.env.REDIS_URL =
  process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';
process.env.WORKER_LEASE_MS = process.env.WORKER_LEASE_MS ?? '5000';
process.env.WORKER_MAX_ATTEMPTS = process.env.WORKER_MAX_ATTEMPTS ?? '3';
process.env.LLM_RETRY_ATTEMPTS = process.env.LLM_RETRY_ATTEMPTS ?? '1';
