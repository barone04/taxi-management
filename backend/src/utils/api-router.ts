import { Router, type Request, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import {
  authenticateDevice,
  authenticateUser,
  authenticateUserOrDevice,
  authorize,
} from '../middlewares/auth.middleware';
import type { AuthUser, DeviceAuth, RoleName } from '../types/auth';
import { AppError } from './errors';
import { registerOperation } from '../docs/registry';

export type AuthMode = 'none' | 'user' | 'device' | 'userOrDevice';
type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

export interface RouteDef<B extends z.ZodType, Q extends z.ZodType, P extends z.ZodType> {
  method: Method;
  path: string;
  summary: string;
  description?: string;
  auth?: AuthMode;
  roles?: RoleName[];
  body?: B;
  query?: Q;
  params?: P;
  middlewares?: RequestHandler[];
  /** Response media type, for documentation. */
  produces?: 'application/json' | 'text/csv';
  successStatus?: number;
}

export interface Ctx<B, Q, P> {
  req: Request;
  res: Response;
  body: B;
  query: Q;
  params: P;
  user: AuthUser | undefined;
  device: DeviceAuth | undefined;
  ip: string | undefined;
}

export interface HandlerResult {
  data: unknown;
  meta?: unknown;
  status?: number;
}

/** Ctx for routes that require an authenticated user. */
export function requireUser(ctx: { user: AuthUser | undefined }): AuthUser {
  if (!ctx.user) throw AppError.unauthorized();
  return ctx.user;
}

const idParams = z.object({ id: z.uuid({ message: 'ID không hợp lệ' }) });
export const IdParams = idParams;

/**
 * Small wrapper around express.Router that wires, from ONE declaration:
 * authentication -> RBAC -> zod validation -> handler -> uniform JSON response,
 * and registers the operation in the OpenAPI document.
 */
export class ApiRouter {
  readonly router = Router();

  constructor(
    readonly basePath: string,
    readonly tag: string,
  ) {}

  route<
    B extends z.ZodType = z.ZodUnknown,
    Q extends z.ZodType = z.ZodUnknown,
    P extends z.ZodType = z.ZodUnknown,
  >(
    def: RouteDef<B, Q, P>,
    handler: (ctx: Ctx<z.output<B>, z.output<Q>, z.output<P>>) => Promise<HandlerResult | void>,
  ) {
    const auth = def.auth ?? 'user';
    const chain: RequestHandler[] = [];
    if (auth === 'user') chain.push(authenticateUser);
    if (auth === 'device') chain.push(authenticateDevice);
    if (auth === 'userOrDevice') chain.push(authenticateUserOrDevice);
    if (auth !== 'none') chain.push(authorize(def.roles, auth === 'device' || auth === 'userOrDevice'));
    if (def.middlewares) chain.push(...def.middlewares);

    chain.push(async (req, res, next) => {
      try {
        const body = def.body ? await def.body.parseAsync(req.body ?? {}) : req.body;
        const query = def.query ? await def.query.parseAsync(req.query ?? {}) : req.query;
        const params = def.params ? await def.params.parseAsync(req.params ?? {}) : req.params;
        const result = await handler({
          req,
          res,
          body: body as never,
          query: query as never,
          params: params as never,
          user: req.user,
          device: req.device,
          ip: req.ip,
        });
        if (res.headersSent || !result) return;
        const status = result.status ?? def.successStatus ?? 200;
        if (status === 204) {
          res.status(204).end();
          return;
        }
        res.status(status).json({ success: true, data: result.data, ...(result.meta ? { meta: result.meta } : {}) });
      } catch (err) {
        next(err);
      }
    });

    this.router[def.method](def.path, ...chain);
    registerOperation({
      method: def.method,
      path: `${this.basePath}${def.path}`,
      tag: this.tag,
      summary: def.summary,
      description: def.description,
      auth,
      roles: def.roles,
      body: def.body,
      query: def.query,
      params: def.params,
      produces: def.produces ?? 'application/json',
      successStatus: def.successStatus ?? 200,
    });
    return this;
  }
}

export const ok = (data: unknown, meta?: unknown): HandlerResult => ({ data, meta });
export const created = (data: unknown): HandlerResult => ({ data, status: 201 });
