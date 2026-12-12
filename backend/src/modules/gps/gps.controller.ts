import type { z } from 'zod';
import { ok, type Ctx, type IdParams } from '../../utils/api-router';
import type { gpsBatchSchema, gpsPointSchema, historyQuery } from './gps.schema';
import { gpsService } from './gps.service';

export const gpsController = {
  async single(ctx: Ctx<z.output<typeof gpsPointSchema>, unknown, unknown>) {
    const r = await gpsService.ingest([ctx.body], { device: ctx.device, user: ctx.user });
    if (r.rejected.length) {
      ctx.res.status(422).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Điểm GPS bị từ chối', details: r.rejected },
      });
      return;
    }
    // 201 = stored, 200 = duplicate (idempotent re-send)
    return { data: { ...r, duplicate: r.accepted === 0 }, status: r.accepted ? 201 : 200 };
  },

  async batch(ctx: Ctx<z.output<typeof gpsBatchSchema>, unknown, unknown>) {
    const r = await gpsService.ingest(ctx.body.points, { device: ctx.device, user: ctx.user });
    return { data: { ...r, positions: undefined }, status: r.accepted ? 201 : 200 };
  },

  async history(ctx: Ctx<unknown, z.output<typeof historyQuery>, z.output<typeof IdParams>>) {
    const r = await gpsService.history(ctx.params.id, ctx.query);
    return ok(r.data, r.meta);
  },
};
