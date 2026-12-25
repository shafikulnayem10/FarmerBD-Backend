# Technical Requirements Document (TRD)

Product requirements: [../01-product/PRD.md](../01-product/PRD.md). This document says how they are met.

## 1. Platform

| Item | Choice |
|---|---|
| Runtime | Node.js 22+, TypeScript 6 (ESM, `nodenext`) |
| Framework | NestJS 12 (Express 5 platform) |
| Database | PostgreSQL 16+ (Neon in production, local PostgreSQL in development; tests have run on 18.x and 16.16) |
| ORM | TypeORM 1.1 with explicit migrations, `synchronize: false` |
| Hosting | Render (web service) + Neon (database) — see [../06-project-plan/DEPLOYMENT_PLAN.md](../06-project-plan/DEPLOYMENT_PLAN.md) |
| External services | Stripe Checkout in test mode (payments; SSLCommerz switchable), Cloudinary (images), Groq / Gemini (optional chat) |

Full list with versions: [TECHNOLOGY_STACK.md](TECHNOLOGY_STACK.md).

## 2. API requirements

- REST over HTTPS, JSON bodies, prefix `/api`; multipart only for image upload (field `image`).
- Success envelope `{ success: true, data, meta? }`; error envelope with `statusCode`, `error`, `message`, `code`, `details`, `path`, `requestId`, `timestamp` ([../05-backend/ERROR_HANDLING.md](../05-backend/ERROR_HANDLING.md)).
- Pagination `page` (≥1) and `limit` (1–50, default 10) with `meta: { page, limit, total, totalPages }`.
- OpenAPI 3 document generated from code at `/api/docs-json`, Swagger UI at `/api/docs` (disabled in production unless `SWAGGER_ENABLED=true`). Committed copy: `docs/openapi.json`.
- 165 operations (see [../05-backend/API_ENDPOINT_INVENTORY.md](../05-backend/API_ENDPOINT_INVENTORY.md)).

## 3. Security requirements

Detailed in [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md). Summary: bcrypt (cost 10), JWT HS256 with ≥32-char
secret and server-side session version, role + ownership checks, whitelist validation, Helmet, strict CORS to
`FRONTEND_URL`, rate limits, payment validation by server, upload content checks, CSV formula-injection protection,
no secrets in logs or responses.

## 4. Data requirements

- 31 tables, UUID keys, `numeric` money, `timestamptz` times. See [DATABASE_DESIGN.md](DATABASE_DESIGN.md).
- Invariants are enforced by database constraints, not only by code (stock ≥ 0, totals add up, one active delivery, unique transaction ids, ...).
- Every state change of an order is written to `order_status_history`; every admin action to `admin_action_logs`.

## 5. Consistency requirements

| Concern | Mechanism |
|---|---|
| Overselling | Checkout locks product rows (`SELECT … FOR UPDATE`) in a fixed order and decrements stock in the same transaction |
| Double-processing a payment | Row lock on the payment transaction + idempotent status checks; IPN and redirect can arrive in any order |
| Double claim of a job | Row lock on the order + partial unique index on active deliveries |
| Concurrent checkouts by one buyer | The cart row is locked before it is read; cart changes take the same lock |
| Two payment starts for one checkout or subscription | Transaction-level advisory lock |
| Product edit during a sale or an admin block | Row lock; only the changed columns are written |
| Payment callback against expiry | One lock order (payment transaction first) |
| Long waits | Per-transaction `statement_timeout` and `lock_timeout` |
| Order status writes | Only `OrderLifecycleService` changes order status, using one transition table |
| Delivery fee | Only `PricingService` computes it; the same code quotes and charges |

## 6. Background jobs

`@nestjs/schedule` (disable with `JOBS_ENABLED=false`): payment expiry every 5 min, subscription sweep hourly,
renewal reminders 10:00 Asia/Dhaka, order auto-complete hourly (after `ORDER_AUTO_COMPLETE_HOURS`, default 72).
Correctness never depends on them: expiry and premium are also checked when data is read (Render free instances sleep).
Each job holds a transaction-level advisory lock while it runs, which keeps one pool connection busy for that time.

## 7. Performance

- Indexes on all foreign keys used in filters and on catalog search columns (see DATABASE_DESIGN).
- Pool size `DATABASE_POOL_MAX` (default 10), statement timeout `DATABASE_QUERY_TIMEOUT_MS` (default 15 s); report queries limited to 10 s (`QUERY_TIMEOUT`).
- In-memory caches: categories (until changed), analytics (short TTL).
- List endpoints are always paginated (max 50).

## 8. Observability

- `X-Request-Id` (a server-generated UUID; client values are ignored so logs cannot be forged) on every response, included in errors and logs.
- `GET /api/health` (process) and `GET /api/health/ready` (database round-trip).
- Errors 5xx are logged with stack server-side only.

## 9. Testing requirements

Vitest projects: unit, integration, e2e, security, contract; 250 automated tests (database projects run on a disposable local database).
See [../06-project-plan/TESTING_STRATEGY.md](../06-project-plan/TESTING_STRATEGY.md) and [../testing/AUTOMATED_TEST_REPORT.md](../testing/AUTOMATED_TEST_REPORT.md).

## 10. Constraints

- Free tiers: Render (sleeps after inactivity), Neon (limited compute/storage), Cloudinary free, Groq/Gemini free quotas.
- Stripe test mode only (live keys are rejected at startup); SSLCommerz sandbox is available with `PAYMENT_PROVIDER=sslcommerz`.
- No SMS/email provider: notifications are in-app only.
