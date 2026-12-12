/**
 * Manually apply the GPS retention policy (system setting `gps.retentionDays`).
 * The backend also runs this automatically every day; use this for cron/ops.
 *   npm run gps:retention            (compiled, in Docker)
 *   npx tsx src/database/retention.ts (dev)
 */
import 'dotenv/config';
import { prisma } from './prisma';
import { applyGpsRetention } from '../services/jobs.service';

async function main() {
  const deleted = await applyGpsRetention();
  console.log(`GPS retention applied: deleted ${deleted} positions older than the retention window.`);
}

main()
  .catch((err) => {
    console.error('GPS retention failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
