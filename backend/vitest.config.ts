import { defineConfig } from 'vitest/config';
import { TEST_ENV } from './tests/helpers/test-env';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Applied to process.env in every worker before any module is loaded.
    env: TEST_ENV,
    setupFiles: ['tests/setup/env.setup.ts'],
    globalSetup: ['tests/setup/global-setup.ts'],
    // Integration tests share one database: run files one at a time.
    pool: 'forks',
    fileParallelism: false,
    maxWorkers: 1,
    isolate: true,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
