import type { z } from 'zod';
import { created, ok, requireUser, type Ctx, type IdParams } from '../../utils/api-router';
import type { createUserSchema, listUsersQuery, updateUserSchema } from './users.schema';
import { usersService } from './users.service';

type Id = z.output<typeof IdParams>;

export const usersController = {
  async list({ query }: Ctx<unknown, z.output<typeof listUsersQuery>, unknown>) {
    const r = await usersService.list(query);
    return ok(r.items, r.meta);
  },
  async roles() {
    return ok(await usersService.roles());
  },
  async get({ params }: Ctx<unknown, unknown, Id>) {
    return ok(await usersService.get(params.id));
  },
  async create(ctx: Ctx<z.output<typeof createUserSchema>, unknown, unknown>) {
    return created(await usersService.create(ctx.body, requireUser(ctx), ctx.ip));
  },
  async update(ctx: Ctx<z.output<typeof updateUserSchema>, unknown, Id>) {
    return ok(await usersService.update(ctx.params.id, ctx.body, requireUser(ctx), ctx.ip));
  },
  async remove(ctx: Ctx<unknown, unknown, Id>) {
    return ok(await usersService.deactivate(ctx.params.id, requireUser(ctx), ctx.ip));
  },
};
