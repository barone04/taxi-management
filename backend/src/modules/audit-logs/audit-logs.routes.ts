import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { ApiRouter, ok } from '../../utils/api-router';
import { pageMeta, paginationQuery, skipTake } from '../../utils/pagination';

const listAuditQuery = z.object({
  ...paginationQuery,
  entityType: z.string().max(50).optional(),
  entityId: z.string().max(64).optional(),
  action: z.string().max(50).optional(),
  userId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const auditLogsRoutes = new ApiRouter('/api/audit-logs', 'Audit logs').route(
  { method: 'get', path: '/', summary: 'Nhật ký thao tác (audit log)', roles: ['ADMIN'], query: listAuditQuery },
  async ({ query: q }) => {
    const where: Prisma.AuditLogWhereInput = {
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to } } : {}),
      ...(q.search
        ? { OR: [{ action: { contains: q.search, mode: 'insensitive' } }, { entityType: { contains: q.search, mode: 'insensitive' } }] }
        : {}),
    };
    const [items, total] = await prisma.$transaction([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: q.sortOrder },
        include: { user: { select: { id: true, username: true, fullName: true } } },
        ...skipTake(q.page, q.pageSize),
      }),
      prisma.auditLog.count({ where }),
    ]);
    return ok(
      items.map((i) => ({ ...i, id: i.id.toString() })),
      pageMeta(q.page, q.pageSize, total),
    );
  },
);
