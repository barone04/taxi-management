import type { z } from 'zod';
import { created, ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type {
  assignTripSchema,
  cancelTripSchema,
  completeTripSchema,
  createTripSchema,
  listTripsQuery,
  routeQuery,
  startTripSchema,
  updateTripSchema,
} from './trips.schema';
import { tripsService } from './trips.service';

type Id = z.output<typeof IdParams>;

export const tripsController = {
  async list(ctx: Ctx<unknown, z.output<typeof listTripsQuery>, unknown>) {
    const r = await tripsService.list(ctx.query, requireUser(ctx));
    return ok(r.items, r.meta);
  },
  async get(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await tripsService.get(ctx.params.id, requireUser(ctx)));
  },
  async create(ctx: Ctx<z.output<typeof createTripSchema>, unknown, unknown>) {
    return created(await tripsService.create(ctx.body, requireUser(ctx), ctx.ip));
  },
  async update(ctx: Ctx<z.output<typeof updateTripSchema>, unknown, Id>) {
    return ok(await tripsService.update(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async assign(ctx: Ctx<z.output<typeof assignTripSchema>, unknown, Id>) {
    return ok(await tripsService.assign(ctx.params.id, ctx.body.vehicleId, ctx.body.driverId, requireUser(ctx), ctx.ip));
  },
  async start(ctx: Ctx<z.output<typeof startTripSchema>, unknown, Id>) {
    return ok(await tripsService.start(ctx.params.id, ctx.body.startedAt, requireUser(ctx), ctx.ip));
  },
  async complete(ctx: Ctx<z.output<typeof completeTripSchema>, unknown, Id>) {
    return ok(await tripsService.complete(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async cancel(ctx: Ctx<z.output<typeof cancelTripSchema>, unknown, Id>) {
    return ok(await tripsService.cancel(ctx.params.id, ctx.body.reason, requireUser(ctx), ctx.ip));
  },
  async route(ctx: Ctx<unknown, z.output<typeof routeQuery>, Id>) {
    return ok(await tripsService.route(ctx.params.id, ctx.query, requireUser(ctx)));
  },
  async statistics(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await tripsService.statistics(ctx.params.id, requireUser(ctx)));
  },
  async statusHistory(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await tripsService.statusHistory(ctx.params.id, requireUser(ctx)));
  },
};
