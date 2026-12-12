/**
 * Runs in every test worker BEFORE the test file (and therefore before any
 * app module such as src/config/env.ts) is imported. dotenv never overrides
 * variables that are already set, so backend/.env cannot redirect the tests
 * to the development database.
 */
import { assertTestDatabase, TEST_ENV } from '../helpers/test-env';

Object.assign(process.env, TEST_ENV);
assertTestDatabase(process.env.DATABASE_URL);
