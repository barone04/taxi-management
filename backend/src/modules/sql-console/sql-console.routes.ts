import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env';
import { prisma } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import { ApiRouter, ok, requireUser } from '../../utils/api-router';
import { AppError } from '../../utils/errors';

/**
 * Read-only SQL console for ADMIN (demo / ad-hoc reporting).
 *
 * Queries never run as the app's own DB user (a superuser in docker): they run
 * on a separate connection that logs in as a low-privilege role, so functions
 * like pg_read_file / COPY ... PROGRAM and SET ROLE escapes are not available.
 * The role is read-only by default and has a statement timeout.
 * Enabled only when SQL_CONSOLE_PASSWORD is set.
 */
const ROLE = 'taxi_sql_readonly';
const MAX_ROWS = 1000;
// Columns hidden from the console: password / API key hashes, refresh tokens
const USER_COLS = 'id, username, email, full_name, role_id, is_active, last_login_at, created_at, updated_at';
const DEVICE_COLS = 'id, vehicle_id, device_code, imei, api_key_prefix, status, last_seen_at, created_at, updated_at';

let ready: Promise<PrismaClient> | null = null;

async function setup(password: string) {
  const stmts = [
    `DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${ROLE}') THEN CREATE ROLE ${ROLE}; END IF; END $$`,
    `ALTER ROLE ${ROLE} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 5 PASSWORD '${password}'`,
    `ALTER ROLE ${ROLE} SET default_transaction_read_only = on`,
    `ALTER ROLE ${ROLE} SET statement_timeout = '10s'`,
    `GRANT USAGE ON SCHEMA public TO ${ROLE}`,
    // re-run on every start so tables added by later migrations are covered
    `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${ROLE}`,
    `REVOKE SELECT ON users, gps_devices, refresh_tokens FROM ${ROLE}`,
    `GRANT SELECT (${USER_COLS}) ON users TO ${ROLE}`,
    `GRANT SELECT (${DEVICE_COLS}) ON gps_devices TO ${ROLE}`,
  ];
  for (const s of stmts) await prisma.$executeRawUnsafe(s);
  const url = new URL(env.DATABASE_URL);
  url.username = ROLE;
  url.password = password;
  url.searchParams.set('connection_limit', '2');
  const client = new PrismaClient({ datasourceUrl: url.toString() });
  await client.$connect();
  return client;
}

function readonlyClient() {
  const password = env.SQL_CONSOLE_PASSWORD;
  if (!password) throw AppError.forbidden('Chức năng truy vấn SQL chưa được bật (thiếu SQL_CONSOLE_PASSWORD)');
  ready ??= setup(password).catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/** Strips leading comments and trailing semicolons; returns the statement to run. */
export function normalizeSql(sql: string) {
  return sql
    .replace(/^(\s*--[^\n]*(\n|$)|\s*\/\*[\s\S]*?\*\/)*/, '')
    .trim()
    .replace(/;\s*$/, '')
    .trim();
}

export async function runQuery(sql: string) {
  const text = normalizeSql(sql);
  if (!/^(select|with|values|table|explain)\b/i.test(text)) {
    throw AppError.badRequest('Chỉ hỗ trợ một câu lệnh đọc dữ liệu: SELECT, WITH, VALUES, TABLE hoặc EXPLAIN');
  }
  const db = await readonlyClient();
  const started = Date.now();
  try {
    if (/^explain\b/i.test(text)) {
      const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(text);
      return { columns: rows[0] ? Object.keys(rows[0]) : [], rows, truncated: false, durationMs: Date.now() - started };
    }
    // to_json() turns every column (geography, numeric, bigint...) into plain JSON
    // and keeps the column order; the outer LIMIT caps the result size.
    const raw = await db.$queryRawUnsafe<Array<{ r: Record<string, unknown> }>>(
      `SELECT to_json(q) AS r FROM (\n${text}\n) q LIMIT ${MAX_ROWS + 1}`,
    );
    const rows = raw.slice(0, MAX_ROWS).map((x) => x.r);
    return { columns: rows[0] ? Object.keys(rows[0]) : [], rows, truncated: raw.length > MAX_ROWS, durationMs: Date.now() - started };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      const msg = String((err.meta as { message?: string } | undefined)?.message ?? err.message);
      const hint = msg.includes('at or near ";"') ? ' (mỗi lần chỉ chạy 1 câu: bôi đen câu cần chạy rồi bấm Chạy)' : '';
      throw AppError.badRequest(msg.replace(/^db error:\s*/i, '') + hint);
    }
    throw err;
  }
}

export const sqlConsoleRoutes = new ApiRouter('/api/sql-console', 'SQL console').route(
  {
    method: 'post',
    path: '/',
    summary: 'Chạy 1 câu truy vấn SQL chỉ đọc (tối đa 1000 dòng, timeout 10s)',
    roles: ['ADMIN'],
    body: z.object({ sql: z.string().trim().min(1, 'Chưa nhập câu truy vấn').max(20_000) }),
  },
  async (ctx) => {
    const result = await runQuery(ctx.body.sql);
    await audit({ userId: requireUser(ctx).id, action: 'SQL_QUERY', entityType: 'sql_console', newValue: { sql: ctx.body.sql }, ip: ctx.ip });
    return ok(result);
  },
);
