import { Prisma, PrismaClient } from '@prisma/client';
import { logger } from '../config/logger';

/**
 * Single PrismaClient for the whole process. Prisma maintains a connection
 * pool; its size is controlled with `connection_limit` / `pool_timeout` in
 * DATABASE_URL.
 */
export const prisma = new PrismaClient({
  log: [
    { emit: 'event', level: 'warn' },
    { emit: 'event', level: 'error' },
  ],
});

prisma.$on('warn', (e) => logger.warn({ prisma: e.message }, 'prisma warning'));
prisma.$on('error', (e) => logger.error({ prisma: e.message }, 'prisma error'));

export type Tx = Prisma.TransactionClient;
export type Db = PrismaClient | Tx;

export { Prisma };
