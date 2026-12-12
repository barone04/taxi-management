import { z } from 'zod';
import type { RoleName } from '../types/auth';

interface Operation {
  method: string;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  auth: 'none' | 'user' | 'device' | 'userOrDevice';
  roles?: RoleName[];
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
  produces: string;
  successStatus: number;
}

const operations: Operation[] = [];

export function registerOperation(op: Operation) {
  operations.push(op);
}

type JsonSchema = Record<string, unknown> & { properties?: Record<string, JsonSchema>; required?: string[] };

function toSchema(schema: z.ZodType): JsonSchema {
  try {
    const s = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
    delete s.$schema;
    return s;
  } catch {
    return { type: 'object' };
  }
}

function toParameters(schema: z.ZodType | undefined, where: 'query' | 'path') {
  if (!schema) return [];
  const s = toSchema(schema);
  const props = s.properties ?? {};
  const required = new Set(s.required ?? []);
  return Object.entries(props).map(([name, prop]) => ({
    name,
    in: where,
    required: where === 'path' ? true : required.has(name) && !('default' in prop),
    schema: prop,
    description: (prop.description as string | undefined) ?? undefined,
  }));
}

const errorResponse = {
  description: 'Lỗi',
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
};

export function buildOpenApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of operations) {
    const oPath = op.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
    const security =
      op.auth === 'none'
        ? []
        : op.auth === 'device'
          ? [{ deviceApiKey: [] }]
          : op.auth === 'userOrDevice'
            ? [{ deviceApiKey: [] }, { bearerAuth: [] }]
            : [{ bearerAuth: [] }];
    const roleNote = op.roles?.length ? `\n\n**Quyền:** ${op.roles.join(', ')}` : '';
    paths[oPath] ??= {};
    paths[oPath][op.method] = {
      tags: [op.tag],
      summary: op.summary,
      description: (op.description ?? '') + roleNote,
      security,
      parameters: [...toParameters(op.params, 'path'), ...toParameters(op.query, 'query')],
      ...(op.body
        ? { requestBody: { required: true, content: { 'application/json': { schema: toSchema(op.body) } } } }
        : {}),
      responses: {
        [String(op.successStatus)]: {
          description: 'Thành công',
          content:
            op.produces === 'text/csv'
              ? { 'text/csv': { schema: { type: 'string' } } }
              : { 'application/json': { schema: { $ref: '#/components/schemas/Success' } } },
        },
        400: errorResponse,
        ...(op.auth !== 'none' ? { 401: errorResponse, 403: errorResponse } : {}),
        404: errorResponse,
        409: errorResponse,
        422: errorResponse,
      },
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'Taxi Trip Management & Journey Tracking API',
      version: '1.0.0',
      description:
        'REST API quản lý chuyến xe, phương tiện, tài xế, tiếp nhận dữ liệu GPS và truy xuất hành trình taxi.\n\n' +
        '* Người dùng: đăng nhập `POST /api/auth/login`, dùng `Authorization: Bearer <accessToken>`.\n' +
        '* Thiết bị GPS: gửi header `X-API-Key: <device api key>`.\n' +
        '* Thời gian luôn ở định dạng ISO-8601 (UTC).',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        deviceApiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
      schemas: {
        Success: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: {},
            meta: { type: 'object', additionalProperties: true },
          },
        },
        Error: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'VALIDATION_ERROR' },
                message: { type: 'string' },
                details: {},
              },
            },
            requestId: { type: 'string' },
          },
        },
      },
    },
    paths,
  };
}
