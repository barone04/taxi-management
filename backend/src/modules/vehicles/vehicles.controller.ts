import type { z } from 'zod';
import { created, ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type {
  assignDriverSchema,
  createVehicleSchema,
  journeysQuery,
  listVehiclesQuery,
  updateVehicleSchema,
} from './vehicles.schema';
import { vehiclesService } from './vehicles.service';

type Id = z.output<typeof IdParams>;

export const vehiclesController = {
  async list({ query }: Ctx<unknown, z.output<typeof listVehiclesQuery>, unknown>) {
    const r = await vehiclesService.list(query);
    return ok(r.items, r.meta);
  },
  async get({ params }: Ctx<unknown, unknown, Id>) {
    return ok(await vehiclesService.get(params.id));
  },
  async create(ctx: Ctx<z.output<typeof createVehicleSchema>, unknown, unknown>) {
    return created(await vehiclesService.create(ctx.body, requireUser(ctx), ctx.ip));
  },
  async update(ctx: Ctx<z.output<typeof updateVehicleSchema>, unknown, Id>) {
    return ok(await vehiclesService.update(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async remove(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await vehiclesService.deactivate(ctx.params.id, requireUser(ctx), ctx.ip));
  },
  async currentPosition(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await vehiclesService.currentPosition(ctx.params.id, requireUser(ctx)));
  },
  async journeys(ctx: Ctx<unknown, z.output<typeof journeysQuery>, Id>) {
    const r = await vehiclesService.journeys(ctx.params.id, ctx.query.from, ctx.query.to, ctx.query.status, requireUser(ctx));
    return ok(r.items, { total: r.total });
  },
  async assignDriver(ctx: Ctx<z.output<typeof assignDriverSchema>, unknown, Id>) {
    return ok(await vehiclesService.assignDriver(ctx.params.id, ctx.body.driverId, ctx.body.note, requireUser(ctx), ctx.ip));
  },
  async assignments(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await vehiclesService.assignments(ctx.params.id));
  },
};
