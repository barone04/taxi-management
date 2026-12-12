import type { z } from 'zod';
import { ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type { trackingListQuery, trackingOneQuery } from './tracking.schema';
import { trackingService } from './tracking.service';

export const trackingController = {
  async list({ query }: Ctx<unknown, z.output<typeof trackingListQuery>, unknown>) {
    const r = await trackingService.list(query);
    return ok(r.items, r.meta);
  },
  async getOne(ctx: Ctx<unknown, z.output<typeof trackingOneQuery>, z.output<typeof IdParams>>) {
    return ok(await trackingService.getOne(ctx.params.id, ctx.query.trailMinutes, requireUser(ctx)));
  },
};
