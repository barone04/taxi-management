import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { audit } from '../../services/audit.service';
import {
  getSettings,
  invalidateSettingsCache,
  SETTING_DEFAULTS,
  SETTING_LIMITS,
  type SettingKey,
} from '../../services/settings.service';
import { ApiRouter, ok, requireUser } from '../../utils/api-router';
import { AppError } from '../../utils/errors';

const keys = Object.keys(SETTING_DEFAULTS) as [SettingKey, ...SettingKey[]];

export const updateSettingsSchema = z
  .record(z.enum(keys), z.number())
  .refine((v) => Object.keys(v).length > 0, 'Không có dữ liệu cập nhật');

/** settings.service holds the business logic; this module only exposes it over HTTP. */
export const settingsService = {
  async list() {
    const [values, rows] = await Promise.all([getSettings(true), prisma.systemSetting.findMany()]);
    const desc = new Map(rows.map((r) => [r.key, r]));
    return keys.map((k) => ({
      key: k,
      value: values[k],
      defaultValue: SETTING_DEFAULTS[k],
      min: SETTING_LIMITS[k][0],
      max: SETTING_LIMITS[k][1],
      description: desc.get(k)?.description ?? null,
      updatedAt: desc.get(k)?.updatedAt ?? null,
    }));
  },

  async update(input: Partial<Record<SettingKey, number>>, actorId: string, ip?: string) {
    for (const [k, v] of Object.entries(input) as Array<[SettingKey, number]>) {
      const [min, max] = SETTING_LIMITS[k];
      if (v < min || v > max) throw AppError.badRequest(`${k} phải trong khoảng ${min} - ${max}`);
    }
    const before = await getSettings(true);
    await prisma.$transaction(async (tx) => {
      for (const [k, v] of Object.entries(input) as Array<[SettingKey, number]>) {
        await tx.systemSetting.upsert({
          where: { key: k },
          create: { key: k, value: v, updatedBy: actorId },
          update: { value: v, updatedBy: actorId },
        });
      }
      await audit(
        {
          userId: actorId,
          action: 'UPDATE',
          entityType: 'system_settings',
          oldValue: Object.fromEntries(Object.keys(input).map((k) => [k, before[k as SettingKey]])),
          newValue: input,
          ip,
        },
        tx,
      );
    });
    invalidateSettingsCache();
    return this.list();
  },
};

export const settingsRoutes = new ApiRouter('/api/settings', 'Settings')
  .route(
    { method: 'get', path: '/', summary: 'Danh sách cấu hình hệ thống (ngưỡng xử lý hành trình, cảnh báo, bảng giá)', roles: ['ADMIN', 'DISPATCHER'] },
    async () => ok(await settingsService.list()),
  )
  .route(
    { method: 'patch', path: '/', summary: 'Cập nhật cấu hình hệ thống', roles: ['ADMIN'], body: updateSettingsSchema },
    async (ctx) => ok(await settingsService.update(ctx.body, requireUser(ctx).id, ctx.ip)),
  );
