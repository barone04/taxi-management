import type { z } from 'zod';
import { created, ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type { assignVehicleSchema, createDriverSchema, listDriversQuery, updateDriverSchema } from './drivers.schema';
import { driversService } from './drivers.service';

type Id = z.output<typeof IdParams>;

export const driversController = {
  async list({ query }: Ctx<unknown, z.output<typeof listDriversQuery>, unknown>) {
    const r = await driversService.list(query);
    return ok(r.items, r.meta);
  },
  async get(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await driversService.get(ctx.params.id, requireUser(ctx)));
  },
  async create(ctx: Ctx<z.output<typeof createDriverSchema>, unknown, unknown>) {
    return created(await driversService.create(ctx.body, requireUser(ctx), ctx.ip));
  },
  async update(ctx: Ctx<z.output<typeof updateDriverSchema>, unknown, Id>) {
    return ok(await driversService.update(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async remove(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await driversService.deactivate(ctx.params.id, requireUser(ctx), ctx.ip));
  },
  async assignVehicle(ctx: Ctx<z.output<typeof assignVehicleSchema>, unknown, Id>) {
    return ok(await driversService.assignVehicle(ctx.params.id, ctx.body.vehicleId, ctx.body.note, requireUser(ctx), ctx.ip));
  },
  async assignments(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await driversService.assignments(ctx.params.id, requireUser(ctx)));
  },
};
