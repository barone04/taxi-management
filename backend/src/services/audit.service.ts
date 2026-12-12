import { Prisma } from '@prisma/client';
import { logger } from '../config/logger';
import { prisma, type Db } from '../database/prisma';

const SENSITIVE = new Set(['passwordHash', 'password', 'apiKeyHash', 'apiKey', 'tokenHash']);

function sanitize(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (k, v) => {
      if (SENSITIVE.has(k)) return '[REDACTED]';
      if (typeof v === 'bigint') return v.toString();
      return v;
    }),
  );
}

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  ip?: string | null;
}

/** Record an audit log entry. Pass the transaction client to make it atomic with the change. */
export async function audit(entry: AuditEntry, db: Db = prisma) {
  try {
    await db.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        oldValue: sanitize(entry.oldValue),
        newValue: sanitize(entry.newValue),
        ipAddress: entry.ip ?? null,
      },
    });
  } catch (err) {
    // Inside a transaction we want the failure to propagate; outside it is best-effort.
    if (db !== prisma) throw err;
    logger.warn({ err, action: entry.action }, 'failed to write audit log');
  }
}
