import type { z } from 'zod';
import { created, ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type { createDeviceSchema, listDevicesQuery, updateDeviceSchema } from './gps-devices.schema';
import { gpsDevicesService } from './gps-devices.service';

type Id = z.output<typeof IdParams>;

export const gpsDevicesController = {
  async list({ query }: Ctx<unknown, z.output<typeof listDevicesQuery>, unknown>) {
    const r = await gpsDevicesService.list(query);
    return ok(r.items, r.meta);
  },
  async get({ params }: Ctx<unknown, unknown, Id>) {
    return ok(await gpsDevicesService.get(params.id));
  },
  async create(ctx: Ctx<z.output<typeof createDeviceSchema>, unknown, unknown>) {
    return created(await gpsDevicesService.create(ctx.body, requireUser(ctx), ctx.ip));
  },
  async update(ctx: Ctx<z.output<typeof updateDeviceSchema>, unknown, Id>) {
    return ok(await gpsDevicesService.update(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async rotateKey(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await gpsDevicesService.rotateKey(ctx.params.id, requireUser(ctx), ctx.ip));
  },
  async remove(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await gpsDevicesService.deactivate(ctx.params.id, requireUser(ctx), ctx.ip));
  },
};
