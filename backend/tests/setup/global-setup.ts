import { execSync } from 'node:child_process';
import { assertTestDatabase, BACKEND_ROOT, TEST_ENV } from '../helpers/test-env';

/** Apply migrations to the test database once per run (idempotent). */
export default function setup() {
  assertTestDatabase(TEST_ENV.DATABASE_URL);
  execSync('npx prisma migrate deploy', {
    cwd: BACKEND_ROOT,
    env: { ...process.env, ...TEST_ENV },
    stdio: 'pipe',
  });
}
