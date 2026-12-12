import http from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './config/logger';
import { prisma } from './database/prisma';
import { startJobs, stopJobs } from './services/jobs.service';
import { createSocketServer } from './sockets';

async function main() {
  await prisma.$connect();
  const app = createApp();
  const server = http.createServer(app);
  const io = createSocketServer(server);
  server.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Taxi backend listening'));
  if (env.ENABLE_JOBS) startJobs();

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    stopJobs();
    io.close();
    server.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
});
