import baseConfig from './jest.config.mjs';

/** @type {import('jest').Config} */
const config = {
  ...baseConfig,
  roots: ['<rootDir>/test'],
  setupFiles: ['<rootDir>/test/setup-env.mjs'],
  testMatch: ['**/*.int-spec.ts'],
  testTimeout: 30000,
};

export default config;
