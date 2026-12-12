import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'dotenv';

/**
 * Environment shared by the vitest config (worker env), the global setup
 * (prisma migrate deploy) and the per-file setup. The tests ONLY ever talk to
 * the dedicated test database.
 */
const DEFAULT_TEST_DATABASE_URL =
  'postgresql://taxi:change_me_db_password@localhost:5432/taxi_management_test?schema=public';

export const BACKEND_ROOT = path.resolve(__dirname, '..', '..');

function fromDotEnv(): string | undefined {
  try {
    return parse(fs.readFileSync(path.join(BACKEND_ROOT, '.env')))['TEST_DATABASE_URL'] || undefined;
  } catch {
    return undefined;
  }
}

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || fromDotEnv() || DEFAULT_TEST_DATABASE_URL;

/** Refuse to run against anything that is not a `*_test` database. */
export function assertTestDatabase(url: string | undefined): asserts url is string {
  const dbName = url ? new URL(url).pathname.replace(/^\//, '') : '';
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run tests against database "${dbName}" (DATABASE_URL must point to a *_test database)`);
  }
}

assertTestDatabase(TEST_DATABASE_URL);

export const TEST_ENV: Record<string, string> = {
  NODE_ENV: 'test',
  DATABASE_URL: TEST_DATABASE_URL,
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789-abcdefghijklmnop',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789-abcdefghijklmnop',
  JWT_ACCESS_TTL: '15m',
  ENABLE_JOBS: 'false',
  LOG_LEVEL: 'silent',
  CORS_ORIGINS: 'http://localhost:5173',
  APP_TIMEZONE: 'Asia/Ho_Chi_Minh',
};
