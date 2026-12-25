# Backend architecture

System view, modules and provider pattern: [../02-technical/SYSTEM_ARCHITECTURE.md](../02-technical/SYSTEM_ARCHITECTURE.md).

## Folder layout

```
src/
  main.ts, app.module.ts, app.setup.ts, openapi.ts
  config/            env validation (Joi), typed config
  common/            enums, DTO helpers, validators, guards, filters, interceptors, middleware, utils
  database/          data source, migrations/, scripts/ (migrate, whoami, reset, verify-schema, export-openapi)
  auth/ users/       authentication and accounts
  farmers/ buyers/ transporters/
  categories/ products/ media/ wishlist/ cart/
  buyer-orders/ farmer-orders/ orders/ deliveries/ pricing/
  payments/ subscriptions/
  analytics/ reports/ reviews/ product-reports/ notifications/ chatbot/
  admin/ jobs/ health/ root/
test/                e2e, security, contract, integration tests + support/ (app, world)
scripts/             test-all, API inventory generator, doc path checker
docs/                this documentation
```

## Request pipeline

1. `RequestIdMiddleware` sets `X-Request-Id`.
2. Helmet, CORS, `trust proxy`.
3. Guards: `UserThrottlerGuard` (global) → `JwtGuard` → `RolesGuard` → `PremiumGuard` (per route).
4. `ValidationPipe` (whitelist, forbid unknown, transform) → DTO.
5. Controller → service. Services own transactions (`dataSource.transaction`).
6. `ResponseEnvelopeInterceptor` (`src/common/interceptors/response-envelope.interceptor.ts`) wraps results as `{ success: true, data, meta? }` (CSV/streams are passed through).
7. `GlobalExceptionFilter` (`src/common/filters/global-exception.filter.ts`) converts any error into the error envelope ([ERROR_HANDLING.md](ERROR_HANDLING.md)).

## Conventions in code

- ESM with `.js` import suffixes; strict TypeScript.
- DTOs in `dtos/*.dto.ts` / `*.dtos.ts` (picked up by the Swagger plugin).
- Entities use explicit `name:` for snake_case columns; constraints are named (`CHK_…`, `UQ_…`, `FK_…`).
- A change that depends on what it just read locks the row inside the transaction, then reads (cart, product, farmer and transporter profile, delivery settings, buyer default address).
- Lock order for money: payment transaction, then checkout group; for subscriptions payment transaction, then farmer, then subscription.
- Where the reverse order would be needed, the request is refused and retried instead (409 `DELIVERY_CHANGED`).
- Business invariants live in small pure modules with unit tests (`src/orders/order-transitions.ts`, `src/cart/cart-math.ts`, `src/pricing/pricing-math.ts`, analytics rules in `src/analytics/`, entitlement in `src/subscriptions/entitlement.service.ts`).
- No module writes another module's tables except through its service (`OrderLifecycleService`, `PricingService`, `NotificationsService`, `AdminLogsService`).
