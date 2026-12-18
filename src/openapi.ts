import type { INestApplication, Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { JwtGuard } from './auth/jwtGuard.guard.js';
import { REQUIRES_PREMIUM } from './subscriptions/premium.guard.js';

/** Access rule of one handler, read from the real guard/role metadata. */
export interface RouteAccess {
  operationId: string;
  authenticated: boolean;
  roles: string[];
  premium: boolean;
}

const ERROR_SCHEMA = {
  type: 'object',
  required: ['success', 'statusCode', 'error', 'message', 'path', 'requestId', 'timestamp'],
  properties: {
    success: { type: 'boolean', example: false },
    statusCode: { type: 'integer', example: 400 },
    error: { type: 'string', example: 'Bad Request' },
    message: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
    code: { type: 'string', nullable: true, example: 'INSUFFICIENT_STOCK' },
    upgradeUrl: { type: 'string', nullable: true },
    details: { nullable: true },
    path: { type: 'string', example: '/api/orders/checkout' },
    requestId: { type: 'string' },
    timestamp: { type: 'string', format: 'date-time' },
  },
};

const ENVELOPE_NOTE =
  'Every success response is wrapped as `{ "success": true, "data": <payload>, "meta"?: { page, limit, total, totalPages } }`. ' +
  'CSV report downloads (`?format=csv`) are returned raw as `text/csv`.';

function guardsOf(target: object): unknown[] {
  return (Reflect.getMetadata(GUARDS_METADATA, target) as unknown[] | undefined) ?? [];
}

/** Reads JwtGuard / @Roles / @RequiresPremium from every controller handler. */
export function collectRouteAccess(app: INestApplication): Map<string, RouteAccess> {
  const discovery = app.get(DiscoveryService);
  const reflector = app.get(Reflector);
  const result = new Map<string, RouteAccess>();
  for (const wrapper of discovery.getControllers()) {
    const controller = wrapper.metatype as Type<unknown> | null;
    if (!controller) continue;
    const proto = controller.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function') continue;
      const fn = handler as (...args: unknown[]) => unknown;
      const guards = [...guardsOf(controller), ...guardsOf(fn)];
      const roles = reflector.getAllAndOverride<string[] | undefined>('roles', [fn, controller]) ?? [];
      const premium = reflector.getAllAndOverride<boolean | undefined>(REQUIRES_PREMIUM, [fn, controller]) ?? false;
      result.set(`${controller.name}_${name}`, {
        operationId: `${controller.name}_${name}`,
        authenticated: guards.includes(JwtGuard),
        roles,
        premium,
      });
    }
  }
  return result;
}

function tagFor(path: string): string {
  const parts = path.replace(/^\/api\/?/, '').split('/').filter((p) => p && !p.startsWith('{'));
  if (parts.length === 0) return 'root';
  if (parts[0] === 'admin') return `admin: ${parts[1] ?? 'general'}`;
  if (parts[0] === 'payments') return 'payments (gateway callbacks)';
  return parts[0];
}

/** Builds the OpenAPI 3 document from the running app. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('FarmerBD API')
    .setDescription(
      'Direct farmer-to-buyer agricultural marketplace for Bangladesh (roles: FARMER, BUYER, TRANSPORTER, ADMIN).\n\n' +
        ENVELOPE_NOTE +
        '\n\nAuthenticate with `POST /api/auth/login`, then send `Authorization: Bearer <accessToken>`.',
    )
    .setVersion('3.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  const access = collectRouteAccess(app);

  document.components = document.components ?? {};
  document.components.schemas = { ...document.components.schemas, ErrorResponse: ERROR_SCHEMA };
  const errorRef = { content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } };

  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of ['get', 'post', 'patch', 'put', 'delete'] as const) {
      const op = item[method];
      if (!op) continue;
      op.tags = [tagFor(path)];
      const rule = op.operationId ? access.get(op.operationId) : undefined;
      const notes: string[] = [];
      op.responses = op.responses ?? {};
      op.responses['400'] = op.responses['400'] ?? { description: 'Validation error', ...errorRef };
      if (rule?.authenticated) {
        op.security = [{ bearer: [] }];
        op.responses['401'] = { description: 'Missing, invalid or expired token, or session ended by logout', ...errorRef };
        op.responses['403'] = {
          description: rule.premium ? 'Wrong role, suspended account, or PREMIUM_REQUIRED (has upgradeUrl)' : 'Wrong role or suspended account',
          ...errorRef,
        };
        notes.push(`**Access:** ${rule.roles.length ? rule.roles.join(', ') : 'any logged-in user'}`);
        if (rule.premium) notes.push('**Premium only** (FARMER with an active premium subscription).');
      } else {
        op.security = [];
        notes.push('**Access:** public (no token needed)');
      }
      if (path.startsWith('/api/payments/stripe')) {
        notes.push(
          path.endsWith('/webhook')
            ? 'Called by Stripe, not by the frontend. Needs a valid Stripe-Signature header (400 otherwise).'
            : 'Stripe sends the buyer\'s browser here, not the frontend code. Responds with a 303 redirect to FRONTEND_URL/payment/result.',
        );
      }
      if (path.startsWith('/api/payments/sslcommerz')) {
        notes.push('Called by SSLCommerz, not by the frontend. Responds with a 303 redirect (or 200 for IPN).');
      }
      op.description = [notes.join('  \n'), op.description].filter(Boolean).join('\n\n');
    }
  }
  return document;
}

/** Serves Swagger UI at /api/docs and the JSON at /api/docs-json. */
export function setupSwagger(app: INestApplication): void {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('api/docs', app, () => document, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { persistAuthorization: true },
  });
}
