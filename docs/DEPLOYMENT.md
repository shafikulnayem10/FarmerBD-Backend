# FarmerBD backend: setup, database and deployment (Stage 3)

## 1. Local setup

```bash
npm ci
cp .env.example .env        # then fill in values (never commit .env)
npm run migration:run       # builds, then applies all migrations
npm run start:dev
```

Requirements: Node.js 22+, PostgreSQL 14+ (Neon or local).

`synchronize` is always `false`. The schema changes only through migrations in `src/database/migrations`
(registered in `src/database/migrations/index.ts`).

| Script | What it does |
|---|---|
| `npm run migration:run` | build + apply pending migrations (uses `DATABASE_MIGRATION_URL` if set, else `DATABASE_URL`) |
| `npm run migration:run:prod` | apply migrations from an existing `dist/` (Render start command) |
| `npm run migration:revert` | revert the last migration |
| `npm run migration:show` | report whether migrations are pending |
| `npm run migration:generate -- src/database/migrations/<Name>` | diff entities vs. DB into a new migration (review it before committing) |
| `npm run db:whoami` | **read-only**: prints database name, host label, user, server version and table row counts (never passwords) |
| `npm run db:reset` | **destructive**: drops and recreates schema `public`. Guarded, see section 3 |
| `npm test` | unit tests (no database) |
| `npm run test:e2e` / `npm run test:int` | end-to-end tests against a throwaway local DB (`TEST_DATABASE_URL`) |

### Migrations

| Migration | Content |
|---|---|
| `1765900000001-InitialSchema` | Every table, enum, index (incl. partial unique indexes), CHECK and foreign key; `uuid-ossp`; sequences `order_number_seq`, `checkout_group_number_seq`. Requires an **empty** database. |
| `1765900000002-SeedReferenceData` | 9 categories, 64 district coordinates, delivery settings (mileage 8 km/l, operating factor 2.5, base ৳150, minimum ৳300, road factor 1.3), plans FREE ৳0, PREMIUM_MONTHLY ৳299/30 days, PREMIUM_YEARLY ৳2,999/365 days. **No diesel price** is seeded. |
| `1765900000003-AddUserTokenVersion` | `users.token_version` for logout and password change. |
| `1765900000004-AddStripePaymentMethod` | `STRIPE` value in the payment-method enums. |
| `1765900000005-AddIntegrityConstraints` | Extra integrity rules; see [05-backend/DATABASE_MIGRATIONS.md](05-backend/DATABASE_MIGRATIONS.md). |

All five were applied to an empty PostgreSQL 16 database on 2026-12-25: `db:verify` reports no drift (4 known
TypeORM default-expression notices are ignored). Revert and re-apply is covered by the integration test.

## 2. After the first migration (required admin steps)

1. Set `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD` before the first boot; the first admin is created then.
2. Log in as admin and enter the **real current diesel price**:
   `POST /api/admin/fuel-prices { "fuelType": "DIESEL", "pricePerLiter": <current BPC price>, "effectiveFrom": "YYYY-MM-DD" }`.
   Until then the cart shows `deliveryFee: null` (`FUEL_PRICE_UNAVAILABLE`) and checkout returns 409. This is deliberate:
   the system does not invent a fuel price.
3. Review delivery settings (`GET/PATCH /api/admin/delivery-settings`) and plan prices (`/api/admin/subscription-plans`).

## 3. Resetting the Neon demo database (only if needed)

The old app created its schema with `synchronize`, so migration 0001 cannot run on top of it. If the Neon database is the
**demo** database and its data may be lost:

1. Use the Neon **dev branch** first (decision D1) if possible.
2. Run the read-only check and read the output carefully:
   ```bash
   npm run db:whoami
   ```
3. Only if the printed database name and host label are the intended demo database, run (PowerShell example):
   ```powershell
   $env:CONFIRM_RESET_DATABASE="<database name printed by whoami>"
   $env:CONFIRM_RESET_HOST_LABEL="<host label printed by whoami>"
   npm run db:reset
   npm run migration:run
   ```
   `db:reset` refuses to run when `NODE_ENV=production` or when either confirmation does not match the live connection.

Automated tests never connect to Neon; they refuse hosted databases and run on a throwaway local PostgreSQL database.

## 4. Render deployment

- Build command: `npm ci --include=dev && npm run build` (the build needs dev dependencies)
- Start command: `npm run migration:run:prod && npm run start:prod`
- Health check path: `/api/health` (readiness: `/api/health/ready`)
- Environment: everything in `.env.example`. In production (`NODE_ENV=production`) the Cloudinary variables are required
  (and the SSLCommerz ones only when `PAYMENT_PROVIDER=sslcommerz`). Set `DATABASE_URL` to the Neon **pooled** string and `DATABASE_MIGRATION_URL` to the **direct** string.
- `BACKEND_PUBLIC_URL` must be the public Render URL: Stripe sends the browser to `/api/payments/stripe/return`.
  Add the webhook endpoint `https://<render-host>/api/payments/stripe/webhook` in the Stripe Dashboard (test mode) and put its
  signing secret in `STRIPE_WEBHOOK_SECRET`. See [05-backend/STRIPE_PAYMENT_INTEGRATION.md](05-backend/STRIPE_PAYMENT_INTEGRATION.md).
- Render free instances sleep. Nothing correctness-critical depends on timers: checkout groups expire lazily when read or
  paid, premium access is decided by dates, and jobs catch up when the instance wakes. Jobs use transaction-level PostgreSQL advisory locks,
  which work behind Neon's pooler, so running more than one instance is safe.

## 5. External credentials still needed for external verification

| Service | Variables | Without them |
|---|---|---|
| Stripe **test mode** (default) | `STRIPE_SECRET_KEY` (`sk_test_`), `STRIPE_WEBHOOK_SECRET` | Online checkout and subscriptions return `PAYMENT_GATEWAY_NOT_CONFIGURED`; COD works. Tested only with a fake gateway. |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Image upload fails; everything else works. Tested with fake storage. |
| Groq (and optionally Gemini) | `GROQ_API_KEY` (+ `GEMINI_API_KEY`, `GEMINI_MODEL`), `CHAT_ENABLED=true` | Rule-based answers still work; LLM questions return 503. Tested with a scripted fake LLM. |

Live Stripe keys are refused by the app. Never use live SSLCommerz credentials (`SSLCOMMERZ_IS_LIVE=true`) without explicit authorization.
