# FarmerBD Backend

FarmerBD is a Smart Agri Supply Chain Platform. Farmers list their crops, buyers order them directly, independent transporters deliver, and an admin manages and moderates the platform. This repository contains the **backend REST API only**.

Built for the course **CSC4161 - Advance Programming in Web Technology** and demonstrated through an API client (Thunder Client / Postman) and Swagger UI.

| Resource | Link |
|---|---|
| Live backend (API base URL) | https://farmerbd-backend.onrender.com/api |
| Swagger UI (live, only when `SWAGGER_ENABLED=true` on Render) | https://farmerbd-backend.onrender.com/api/docs |
| GitHub repository | https://github.com/shafikulnayem10/FarmerBD-Backend |
| Web frontend repository | https://github.com/shafikulnayem10/FarmerBD-Frontend |

> **Note on cold starts:** The backend runs on Render's free tier and spins down after 15 minutes of inactivity. The first request after a pause can take around a minute. Open `/api/health` once before testing or a demo to wake the service up.

---

## Table of Contents

1. [Features](#features)
2. [Tech Stack](#tech-stack)
3. [Architecture Overview](#architecture-overview)
4. [Folder Structure](#folder-structure)
5. [Data Model](#data-model)
6. [Local Setup](#local-setup)
7. [Environment Variables](#environment-variables)
8. [API Documentation](#api-documentation)
9. [Testing](#testing)
10. [Core Logic and Design Decisions](#core-logic-and-design-decisions)
11. [Assumptions and Limitations](#assumptions-and-limitations)
12. [Problems Faced and Solutions](#problems-faced-and-solutions)
13. [Deployment](#deployment)
14. [Documentation Index](#documentation-index)

---

## Features

### Authentication and Roles

- Register and login with JWT. Passwords are hashed with bcrypt.
- Logout and password change end all existing sessions of the user (token version).
- Role-based route protection using `JwtGuard`, `RolesGuard` and the `@Roles` decorator.
- Suspended accounts receive `403`.
- Exactly four roles: `FARMER`, `BUYER`, `TRANSPORTER`, `ADMIN`. The first Admin is seeded from environment variables and an Admin cannot self-register.

| Role | What it can do |
|---|---|
| FARMER | Manage own profile, products, images and stock; handle incoming orders; buy Premium; view analytics and reports |
| BUYER | Manage profile and addresses; browse and compare products; cart; checkout (Cash on Delivery or Stripe); track and cancel orders; reviews and wishlist |
| TRANSPORTER | Set availability, see available delivery jobs, claim a job, update delivery status, view earnings |
| ADMIN | Verify farmers and transporters; moderate products and reviews; manage users, categories, fuel price, delivery settings and subscription plans; handle orders, deliveries and payments; platform analytics and reports |

### Catalog

- Public product catalog with search, filters, sorting, comparison and related products.
- Only products of **verified** farmers are public. A farmer's phone and address are never public.
- Products start as `DRAFT`; the farmer publishes them. Images are uploaded to Cloudinary (JPEG/PNG/WebP, up to 5 per product).

### Cart, Delivery Fee and Checkout

- Cart grouped by farmer. One shared `PricingService` calculates the delivery fee everywhere (cart, checkout, delivery).
- The fee depends on distance and the current diesel price set by the Admin. If no diesel price exists, the fee is not shown and checkout returns `409` (no invented price).
- One checkout creates **one order per farmer** inside one database transaction, grouped under one checkout group (one payment).
- Payment methods: **Cash on Delivery** and **Stripe Checkout (test mode only)**. SSLCommerz code is kept behind `PAYMENT_PROVIDER=sslcommerz`.

### Orders and Delivery

```text
PAYMENT_PENDING -> PENDING -> ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT -> DELIVERED -> COMPLETED
                      |
                      +-> REJECTED   (by the farmer)
                      +-> CANCELLED  (by the buyer, admin, or payment expiry)
```

- Order status changes go through one service only; the full timeline is stored.
- Admin can assign a transporter, or a transporter can claim a ready job (two simultaneous claims: one gets `409`).
- Delivered orders become `COMPLETED` automatically after 72 hours if the buyer does not confirm.
- Reject and cancel restore the reserved stock inside a transaction.
- One cart cannot become two orders: checkout locks the cart, and only the ordered items are removed from it.

### Payments (Stripe test mode)

- Stripe Checkout hosted page; amounts in BDT.
- The server never trusts the browser redirect or the webhook body alone. It re-reads the session from Stripe and checks payment status, transaction id, amount and currency.
- Webhook signature verification, idempotent handling, expiry of unpaid checkouts after 30 minutes (stock is released).
- If Stripe cannot be asked, nothing is marked paid or expired; it is checked again later.
- A paid order that is cancelled becomes `REFUND_PENDING`. Refunds are only recorded; the admin refunds in the Stripe test dashboard.

### Premium Subscription, Analytics and Reports

- Plans: FREE, Premium monthly, Premium yearly (admin can change prices).
- Farmer analytics: overview, inventory and reviews for everyone; sales, products, demand, price trends, seasonality and recommendations for Premium. All numbers come from SQL and fixed rules, with no AI.
- Reports for farmer, buyer, transporter and admin in JSON and CSV (Bangladesh time).

### Other

- Review (verified purchase), wishlist, product reports, admin moderation with audit log.
- In-app notifications.
- Rule-based assistant chatbot with optional Groq (main) and Gemini (fallback); read-only tools per role.
- Background jobs (payment expiry, subscription sweep, reminders, order auto-complete) with transaction-level PostgreSQL advisory locks (safe behind Neon's connection pooler).
- Request id, structured error envelope, rate limiting, security headers, Joi environment validation, Swagger/OpenAPI.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | NestJS 12, TypeScript (ESM), REST API |
| Database | PostgreSQL, TypeORM, migrations |
| Authentication | JWT (`@nestjs/jwt`, `passport-jwt`), bcrypt |
| Validation | class-validator, class-transformer, Joi (environment) |
| Security | `@nestjs/throttler`, `helmet` |
| Payments | Stripe Checkout (test mode); SSLCommerz v4 optional |
| Images | Cloudinary |
| AI (optional) | Groq, Gemini |
| API docs | Swagger UI / OpenAPI |
| Testing | Vitest (unit, integration, e2e, security, contract) |
| API client testing | Thunder Client / Postman |
| Backend hosting | Render (free web service) |
| Database hosting | Neon (free PostgreSQL) |

---

## Architecture Overview

```mermaid
flowchart TB
    A["Client<br/>Thunder Client / Postman / Frontend"]
    B["NestJS REST API<br/>Render"]
    C["PostgreSQL<br/>Neon"]
    S["Stripe (test mode)"]
    I["Cloudinary"]
    L["Groq / Gemini (optional)"]
    M["Middleware<br/>request id, logger, helmet, throttler"]
    G["Guards<br/>JwtGuard, RolesGuard, PremiumGuard"]
    D["Controllers + DTO validation"]
    E["Services<br/>business rules, transactions"]
    F["TypeORM Repositories"]

    A -->|"HTTPS / JSON"| B
    B --> M --> G --> D --> E --> F --> C
    E --> S
    E --> I
    E --> L
```

### Architecture Responsibilities

- **Middleware and filters:** request id, logging, one success envelope and one error envelope for every response.
- **Guards:** `JwtGuard` checks the token, `RolesGuard` checks `@Roles(...)`, `PremiumGuard` checks the farmer's subscription.
- **Controllers:** routes and parameters; DTO classes validate the input.
- **Services:** business rules (stock reservation, order lifecycle, pricing, payments) and database transactions.
- **Global ValidationPipe:** `whitelist`, `forbidNonWhitelisted` and `transform` are enabled, so unknown fields are rejected.

---

## Folder Structure

```text
FarmerBD-Backend/
├── .env.example
├── package.json
├── docs/                 PRD, TRD, app flow, database schema, setup guides, tests, report, Postman collections
├── scripts/              test runner, API inventory, doc path check
├── test/                 e2e, security, contract and integration tests
└── src/
    ├── main.ts           bootstrap (prefix, helmet, CORS, pipes, Swagger)
    ├── app.module.ts
    ├── admin/            admin controllers and services
    ├── analytics/        rule-based farmer and platform analytics
    ├── auth/             register, login, logout, JWT strategy, guards
    ├── buyer-orders/     checkout and buyer orders
    ├── buyers/           buyer profile and addresses
    ├── cart/             cart and cart items
    ├── categories/       categories
    ├── chatbot/          assistant, LLM providers, tool registry
    ├── common/           enums, filters, interceptors, guards, utils
    ├── config/           environment validation (Joi)
    ├── database/         TypeORM connection, migrations, db scripts
    ├── deliveries/       delivery workflow
    ├── farmer-orders/    farmer order handling
    ├── farmers/          farmer profile
    ├── health/           health and readiness checks
    ├── jobs/             background jobs
    ├── media/            Cloudinary image storage
    ├── notifications/    in-app notifications
    ├── orders/           order entities, lifecycle, timeline
    ├── payments/         Stripe and SSLCommerz gateways, callbacks, admin payments
    ├── pricing/          delivery fee formula, fuel price, settings
    ├── product-reports/  buyer reports on products
    ├── products/         products, catalog, images, moderation
    ├── reports/          ERP reports (JSON and CSV)
    ├── reviews/          reviews
    ├── subscriptions/    plans, purchase, entitlement
    ├── transporters/     transporter profile and jobs
    ├── users/            user entity and service
    └── wishlist/         wishlist
```

---

## Data Model

The database has **31 tables** created only by migrations. Every table, column, relationship, constraint and ER diagram is in the schema document:

- [docs/05-Backend-Schema.pdf](docs/05-Backend-Schema.pdf)

Main relationships in short:

```mermaid
erDiagram
    USERS ||--o| FARMER_PROFILES : "has"
    USERS ||--o| BUYER_PROFILES : "has"
    USERS ||--o| TRANSPORTER_PROFILES : "has"
    FARMER_PROFILES ||--o{ PRODUCTS : "sells"
    CATEGORIES ||--o{ PRODUCTS : "groups"
    BUYER_PROFILES ||--o| CARTS : "owns"
    CARTS ||--o{ CART_ITEMS : "contains"
    CHECKOUT_GROUPS ||--|{ ORDERS : "groups"
    ORDERS ||--|{ ORDER_ITEMS : "contains"
    ORDERS ||--o{ DELIVERIES : "delivered by"
    CHECKOUT_GROUPS ||--o{ PAYMENT_TRANSACTIONS : "paid by"
    FARMER_PROFILES ||--o{ FARMER_SUBSCRIPTIONS : "buys"
```

### Database Rules

- Migrations only; `synchronize` is always off.
- Products use **soft delete**, so old orders can still show the product.
- Money and quantity columns use a numeric transformer so TypeORM returns numbers instead of strings.
- Stock is changed only inside transactions that lock the product rows.
- Delivery fee, distance and fuel price are saved as a snapshot on the order.
- The database also enforces: positive cart quantity, order line total matching price x quantity, a non-negative delivery fare, one default address per buyer and a single delivery settings row.
- Every transaction gets a `statement_timeout` and a `lock_timeout` (not used for migrations).

---

## Local Setup

### Prerequisites

- Node.js 22 or newer and npm
- PostgreSQL 14 or newer
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/shafikulnayem10/FarmerBD-Backend.git
cd FarmerBD-Backend
```

### 2. Create an Empty Database

Create an empty PostgreSQL database, for example `FarmerBD_DB`. Migration 0001 needs an **empty** database.

### 3. Environment File

**Windows (PowerShell):** `copy .env.example .env`
**Linux / macOS:** `cp .env.example .env`

Fill in the database values, a `JWT_SECRET` of at least 32 characters and the `ADMIN_*` values.

### 4. Install, Migrate, Run

```bash
npm install
npm run migration:run
npm run start:dev
```

The API runs at `http://localhost:3000/api`. Check `http://localhost:3000/api/health`. Swagger UI: `http://localhost:3000/api/docs`.

### 5. First Admin Steps

1. On first start the Admin is created from `ADMIN_*` (only if no Admin exists).
2. Log in as Admin and set the real diesel price: `POST /api/admin/fuel-prices` with `{ "fuelType": "DIESEL", "pricePerLiter": <price>, "effectiveFrom": "YYYY-MM-DD" }`. Without it no delivery fee can be calculated.
3. Verify farmers and transporters (`PATCH /api/admin/farmers/:id/verification`, `PATCH /api/admin/transporters/:id/verification`) so their products and jobs become visible.

### Useful Scripts

```bash
npm run start:dev          # development with auto reload
npm run build              # compile to dist/
npm run start:prod         # run the compiled build
npm run migration:run      # build + apply pending migrations
npm run migration:show     # are migrations pending?
npm run db:whoami          # read-only: which database am I connected to
npm run db:verify          # read-only: pending migrations + schema drift
npm test                   # unit tests (no database)
npm run test:all           # every test + coverage (needs TEST_DATABASE_URL, see Testing)
npm run lint               # oxlint (type-aware)
npm run docs:api           # regenerate the endpoint inventory from docs/openapi.json
```

---

## Environment Variables

Copy `.env.example` to `.env`. **Never commit `.env`.** The full list with comments is in [.env.example](.env.example); see also the Environment Configuration section of [docs/02-TRD.pdf](docs/02-TRD.pdf).

| Group | Variables | Notes |
|---|---|---|
| App | `NODE_ENV`, `PORT`, `FRONTEND_URL`, `BACKEND_PUBLIC_URL` | `FRONTEND_URL` is the allowed CORS origin and the payment result redirect. `BACKEND_PUBLIC_URL` is this API's public URL |
| Database | `DATABASE_URL` (Neon pooled), `DATABASE_MIGRATION_URL` (Neon direct), or `DATABASE_HOST/PORT/USERNAME/PASSWORD/NAME` | `DATABASE_SSL`, `DATABASE_POOL_MAX`, `DATABASE_QUERY_TIMEOUT_MS` are optional |
| Auth | `JWT_SECRET` (32+ characters), `JWT_EXPIRES_IN` | |
| First admin | `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD` | Used once to create the first Admin |
| Payments | `PAYMENT_PROVIDER` (`stripe` or `sslcommerz`), `STRIPE_SECRET_KEY` (`sk_test_`), `STRIPE_WEBHOOK_SECRET` | Live Stripe keys are refused by the app |
| Images | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | **Required** when `NODE_ENV=production` |
| Chatbot (optional) | `CHAT_ENABLED`, `AI_PROVIDER`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `CHAT_DAILY_LIMIT` | Rule-based answers work without keys |
| Tuning | `JOBS_ENABLED`, `THROTTLE_DISABLED`, `ORDER_AUTO_COMPLETE_HOURS`, `ANALYTICS_*` | Optional |

> **Security:** `.env` is excluded through `.gitignore`. Only `.env.example` with placeholder values is committed. Stripe keys are test mode only.

---

## API Documentation

**Base URL**

```text
Production: https://farmerbd-backend.onrender.com/api
Local:      http://localhost:3000/api
```

The complete reference is generated from the code:

- **Swagger UI:** `/api/docs` (JSON: `/api/docs-json`, committed copy: [docs/openapi.json](docs/openapi.json))
- **All routes with access and fields:** [docs/05-backend/API_ENDPOINT_INVENTORY.md](docs/05-backend/API_ENDPOINT_INVENTORY.md)
- **Conventions and key flows:** [docs/API.md](docs/API.md)
- **Real request and response examples:** [docs/05-backend/API_REQUEST_RESPONSE_EXAMPLES.md](docs/05-backend/API_REQUEST_RESPONSE_EXAMPLES.md)

Protected routes need:

```text
Authorization: Bearer <accessToken>
```

### Conventions

- Success: `{ "success": true, "data": ..., "meta"?: { "page", "limit", "total", "totalPages" } }`.
- Error: `{ "success": false, "statusCode", "error", "message", "code"?, "details", "path", "requestId", "timestamp" }`. Use `code` for logic (for example `PREMIUM_REQUIRED`, `INSUFFICIENT_STOCK`, `INVALID_ORDER_TRANSITION`).
- Pagination: `?page=1&limit=10` (maximum 50).
- Unknown request fields are rejected with `400`.
- Rate limits: 100 requests per minute globally; login 5/min; register 10/min; checkout and payment 10/min; chat 10/min; reports 30/hour.

### Status Codes

| Status | Meaning |
|---|---|
| 400 | Validation error |
| 401 | Missing or invalid token |
| 403 | Wrong role, suspended account, or `PREMIUM_REQUIRED` |
| 404 | Not found, or not owned by the logged-in user |
| 409 | Conflict: duplicate data, not enough stock, wrong order status. `PAYMENT_STARTING` and `DELIVERY_CHANGED` mean "try again" |
| 500 | Unexpected error, including a database lock wait that timed out |
| 429 | Rate limit exceeded |
| 502 / 503 | Payment gateway or AI provider unavailable or not configured (`PAYMENT_VERIFICATION_UNAVAILABLE`: try later) |

### Endpoint Overview by Role

| Area | Main endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, `PATCH /auth/password` |
| Public | `GET /products`, `GET /products/:id`, `GET /products/compare`, `GET /categories`, `GET /farmers/:id/public-profile`, `GET /health` |
| Farmer | `/farmers/me`, `/products` (create, update, stock, status, images), `/farmers/me/orders`, `PATCH /orders/:id/accept`, `/reject`, `/status`, `/analytics/me/*`, `/reports/me/*`, `/subscriptions/*` |
| Buyer | `/buyers/me`, `/buyers/me/addresses`, `/cart`, `POST /orders/checkout`, `POST /orders/buy-now`, `POST /checkout-groups/:id/pay`, `/buyers/me/orders`, `PATCH /orders/:id/cancel`, `/confirm-delivery`, `/reviews`, `/wishlist` |
| Transporter | `/transporters/me`, `/transporters/me/available-jobs`, `POST /transporters/me/jobs/:orderId/claim`, `PATCH /deliveries/:id/status`, `/transporters/me/earnings` |
| Admin | `/admin/dashboard`, `/admin/users`, `/admin/farmers`, `/admin/transporters`, `/admin/products/:id/moderation`, `/admin/orders`, `/admin/payments`, `/admin/fuel-prices`, `/admin/delivery-settings`, `/admin/subscription-plans`, `/admin/reports/*`, `/admin/analytics/platform` |
| Shared | `GET /orders/:id` (owner, farmer, assigned transporter or admin), `/notifications`, `/chat/*` |
| Payment callbacks | `GET /payments/stripe/return`, `GET /payments/stripe/cancel`, `POST /payments/stripe/webhook` |

### Example: Checkout with Stripe

```http
POST /api/orders/checkout
```

```json
{
  "addressId": "b3c1f0a2-0000-0000-0000-000000000000",
  "paymentMethod": "STRIPE",
  "note": "Please deliver in the morning"
}
```

The response contains `checkoutGroup`, `orders` and `payment.gatewayUrl`. Open `gatewayUrl` in a browser and pay with the Stripe test card `4242 4242 4242 4242` (any future expiry, any CVC). Stripe sends the browser back to the API, which verifies the payment with Stripe and marks the checkout `PAID`. Without `paymentMethod` the order is Cash on Delivery.

---

## Testing

### Automated tests

**250 automated tests, all passing** (run on 2026-12-25), plus type check, build and lint (0 errors, 8 warnings). Statement coverage is about 84%.

| Category | Tests |
|---|---|
| Unit | 119 |
| Integration (database, jobs, providers) | 18 |
| End-to-end workflows (including concurrent product changes) | 74 |
| Security (including rate limiting) | 24 |
| API contract (OpenAPI and docs in sync) | 15 |

```bash
npm test                       # unit tests only, no database needed
# all tests need a LOCAL throwaway database whose name contains "test":
set TEST_DATABASE_URL=postgres://postgres:<password>@localhost:5432/farmerbd_test    # PowerShell: $env:TEST_DATABASE_URL="..."
npm run test:all
```

The test runner refuses to run against any database that is not local or whose name does not contain `test`, so the real database is never wiped. Details: [docs/testing/AUTOMATED_TEST_REPORT.md](docs/testing/AUTOMATED_TEST_REPORT.md).

Payments, Cloudinary and the chatbot are tested with fake gateways, storage and LLM providers. Stripe test mode was exercised manually once; Cloudinary, Groq and Gemini need your own credentials for a live check.

### Manual testing with Thunder Client or Postman

Import a collection from `docs/Project_API_Testing/`:

- `FarmerBD_Stage3_API.postman_collection.json` - every endpoint
- `FarmerBD_AllRoles_Combined_Flow.json` - a guided flow through all four roles (Thunder Client)

Setup:

1. Create an environment with `baseUrl` = `http://localhost:3000/api` (or the Render URL).
2. Register and log in as each role; keep each `accessToken` in its own variable (`farmerToken`, `buyerToken`, ...). Never use one role's token for another role.
3. Step-by-step manual guide: [docs/testing/MANUAL_TESTING_GUIDE.md](docs/testing/MANUAL_TESTING_GUIDE.md).

---

## Core Logic and Design Decisions

### 1. Stock Reservation with Row Locks

**Where:** `ProductsService.reserveStock` and `restoreStock`

When two buyers order the last items at the same time, a plain read then update can sell the same stock twice. To prevent this:

1. Checkout runs inside one `dataSource.transaction`.
2. Product ids are **sorted** before locking, so two checkouts lock product rows in the same order and do not deadlock each other.
3. Each product is read with a `pessimistic_write` lock.
4. The product must exist, be `ACTIVE`, meet the minimum order quantity and have enough stock. Otherwise the whole checkout fails with `409` and nothing is saved.
5. Stock is decreased; at 0 the product becomes `OUT_OF_STOCK`.

The same idea protects other writes:

- The cart row is locked during checkout and during cart changes.
- A product edit locks the row and writes only the changed columns, so it cannot undo a sale or an admin block.
- Two "Pay" requests for one checkout are serialised with an advisory lock.
- Payment callbacks and expiry lock rows in the same order.

### 2. One Order Lifecycle Service

Only `OrderLifecycleService` writes `orders.status`. Allowed transitions live in one map; anything else returns `409 INVALID_ORDER_TRANSITION`. Every order action locks the order row first, so a farmer accepting and a buyer cancelling at the same moment cannot leave a wrong state. Each change is added to the order timeline.

### 3. One Delivery Fee Formula

`PricingService.quoteDeliveryFee` is the single place that calculates the fee, from distance (district centre coordinates times a road factor), the current diesel price and admin-editable settings. The server calculates it; the client never sends a price. The fee, distance and fuel price are saved on the order as a snapshot. The transporter's fare equals the buyer's delivery fee, so the platform takes no delivery commission. Details: [docs/01-PRD.pdf](docs/01-PRD.pdf).

### 4. One Checkout, One Payment, Many Orders

A cart can hold products from many farmers. Checkout creates one order per farmer, grouped in one checkout group that is paid once. If anything fails, everything rolls back.

### 5. Never Trust the Payment Redirect

The browser redirect and the webhook body are only hints. The server asks Stripe for the Checkout Session and checks status, transaction id, amount and currency before marking anything paid. A different amount is flagged and never applied. Repeated callbacks are safe (idempotent). Unpaid checkouts expire after 30 minutes and stock is released.

### 6. Rule-based Analytics

No machine learning or LLM computes a number. Analytics are SQL plus fixed rules. Market benchmarks are hidden when there are fewer than 3 farmers or 5 orders in a group, to protect privacy. Platform revenue comes only from subscriptions.

### 7. Other Decisions

- **Soft delete for products:** old orders keep a valid reference.
- **Ownership returns 404:** a user who asks for someone else's record gets `404`, so ids are not leaked.
- **Validation at the API boundary:** DTOs with `whitelist` and `forbidNonWhitelisted`.
- **Separate stock route and stock log:** every stock change can be traced.
- **Chatbot safety:** read-only tools per role, no SQL written by the model, prompt-injection checks, daily limit.

---

## Assumptions and Limitations

### Assumptions

- Online payment is for development only (Stripe test keys); no real money moves.
- Farmers and transporters must be verified by an Admin before they appear publicly.
- Registration is allowed for `FARMER`, `BUYER` and `TRANSPORTER`. Admin accounts come only from environment variables.

### Limitations

- Backend only. This repository has no frontend code; the web app is in [FarmerBD-Frontend](https://github.com/shafikulnayem10/FarmerBD-Frontend).
- Refunds are only recorded. The admin refunds in the Stripe dashboard and marks it in the API.
- Payouts to farmers and transporters are outside the software.
- No email, SMS or push notifications (in-app only), no refresh tokens, no password reset by email.
- Distances use district centres times a road factor, not real road routing.
- The approved delivery fee formula can produce large fees for small, long-distance orders.
- Caches and rate limits are in memory per instance (fine for one Render instance).
- Stripe test mode was checked once on a local backend; Cloudinary, Groq, Gemini and SSLCommerz are tested only with fakes.
- A database lock timeout or deadlock is answered as `500`, not as a retryable status.
- `npm audit` (2026-12-25) reports a high severity finding in a production dependency (`es-toolkit` through `@nestjs/config`). A fix is available and not yet applied.
- Free hosting introduces cold-start delays.

More: the Gaps, Limitations and Inconsistencies section of [docs/02-TRD.pdf](docs/02-TRD.pdf).

---

## Problems Faced and Solutions

### 1. ESM Project and Import Paths

**Problem:** The project uses ES modules, so relative imports need a `.js` extension even in TypeScript files. Entities that reference each other also caused circular-import errors.
**Solution:** Added `.js` to every relative import and used `import type { Relation }` for bidirectional entity relations.

### 2. Overselling Stock

**Problem:** Two buyers ordering the last items together could both succeed.
**Solution:** One transaction with `pessimistic_write` locks; product ids sorted before locking to avoid deadlocks.

### 3. Partial Orders When One Item Fails

**Problem:** A cart with products from several farmers could save some orders and fail on another.
**Solution:** All orders of one checkout are created in the same transaction.

### 4. Cancel and Accept at the Same Time

**Problem:** The buyer could cancel while the farmer accepts.
**Solution:** Every order action locks the order row first and then checks the current status.

### 5. Numeric Values Returned as Strings

**Problem:** PostgreSQL `numeric` columns came back as strings in JSON.
**Solution:** A numeric transformer on money and quantity columns.

### 6. Schema Changes Without Data Loss

**Problem:** The first version relied on `synchronize`, which is unsafe for a real database.
**Solution:** Moved to migrations (`InitialSchema`, `SeedReferenceData`, and later additive ones). `synchronize` is now always off, and guarded `db:whoami` and `db:reset` scripts protect the hosted database.

### 7. SSLCommerz Servers Not Reachable

**Problem:** The SSLCommerz sandbox could not be reached, so online payment could not be tested.
**Solution:** Added a gateway interface. Stripe Checkout (test mode) is now the default; SSLCommerz stays behind `PAYMENT_PROVIDER`.

### 8. Render Build: `nest: not found`

**Problem:** Render sets `NODE_ENV=production`, so `npm ci` skipped dev dependencies, and the build tools (`@nestjs/cli`, `typescript`) were missing.
**Solution:** Build command `npm ci --include=dev && npm run build`.

### 9. Free Hosting Cold Start

**Problem:** Render's free web service sleeps after 15 minutes, so the first request takes about a minute.
**Solution:** It cannot be removed on the free tier. Open `/api/health` once before a demo.

---

### 10. Concurrency Gaps Found by a Database Audit

**Problem:** Some requests arriving together could overwrite each other, and the job lock was not reliable behind Neon's connection pooler.
**Solution:** Row locks before reading, one lock order for payments, transaction-level advisory locks, per-transaction time limits and migration 0005. Not every one of these fixes has its own automated test; see [docs/testing/REQUIREMENT_TEST_MATRIX.md](docs/testing/REQUIREMENT_TEST_MATRIX.md).

---

## Deployment

| Component | Provider | Configuration |
|---|---|---|
| Database | Neon (PostgreSQL, free tier) | `DATABASE_URL` (pooled) and `DATABASE_MIGRATION_URL` (direct) |
| Backend | Render (free web service) | Branch deployed automatically on every push |

**Build Command:**

```bash
npm ci --include=dev && npm run build
```

**Start Command** (applies pending migrations, then starts the server):

```bash
npm run migration:run:prod && npm run start:prod
```

**Health Check Path:** `/api/health` (readiness: `/api/health/ready`)

**Environment Variables on Render (names only, set the values in the Render dashboard):**

```env
NODE_ENV=production
DATABASE_URL=<neon pooled connection string>
DATABASE_MIGRATION_URL=<neon direct connection string>
JWT_SECRET=<32+ random characters>
JWT_EXPIRES_IN=3600
ADMIN_NAME=<admin name>
ADMIN_EMAIL=<admin email>
ADMIN_PHONE=<admin phone>
ADMIN_PASSWORD=<strong password>
FRONTEND_URL=<frontend URL>
BACKEND_PUBLIC_URL=https://farmerbd-backend.onrender.com
PAYMENT_PROVIDER=stripe
STRIPE_SECRET_KEY=<sk_test_...>
STRIPE_WEBHOOK_SECRET=<whsec_...>
CLOUDINARY_CLOUD_NAME=<cloud name>
CLOUDINARY_API_KEY=<api key>
CLOUDINARY_API_SECRET=<api secret>
```

Notes:

- In production the Cloudinary variables are required; the app does not start without them.
- Stripe webhook endpoint (Stripe Dashboard, test mode): `https://farmerbd-backend.onrender.com/api/payments/stripe/webhook`. For local testing use `stripe listen --forward-to localhost:3000/api/payments/stripe/webhook`. Payments are still verified on the redirect without the webhook.
- After the first deploy, log in as Admin and set the diesel price, otherwise no delivery fee is calculated.

More: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/EXTERNAL_CREDENTIAL_SETUP_GUIDE.md](docs/EXTERNAL_CREDENTIAL_SETUP_GUIDE.md).

---

## Documentation Index

| Need | Document |
|---|---|
| Product requirements and business rules | [PDF](docs/01-PRD.pdf), [Word](docs/01-PRD.docx) |
| Architecture, security, deployment, API list | [PDF](docs/02-TRD.pdf), [Word](docs/02-TRD.docx) |
| User and system flows | [PDF](docs/03-App-Flow.pdf), [Word](docs/03-App-Flow.docx) |
| Database schema and ER diagrams | [PDF](docs/05-Backend-Schema.pdf), [Word](docs/05-Backend-Schema.docx) |
| API conventions and routes | [docs/API.md](docs/API.md), [docs/openapi.json](docs/openapi.json) |
| Deployment and credentials | [Deployment](docs/DEPLOYMENT.md), [External credential setup](docs/EXTERNAL_CREDENTIAL_SETUP_GUIDE.md) |
| Migrations | [docs/05-backend/DATABASE_MIGRATIONS.md](docs/05-backend/DATABASE_MIGRATIONS.md) |
| Stripe and other integrations | [Stripe](docs/05-backend/STRIPE_PAYMENT_INTEGRATION.md), [Integrations](docs/05-backend/INTEGRATION_GUIDE.md) |
| Testing | [Test report](docs/testing/AUTOMATED_TEST_REPORT.md), [Manual testing guide](docs/testing/MANUAL_TESTING_GUIDE.md), [Requirement test matrix](docs/testing/REQUIREMENT_TEST_MATRIX.md) |
| Project report and course requirements | [Report](docs/Project_Report/), [Requirements](docs/Project_Requirements/) |
| Postman and Thunder Client collections | [docs/Project_API_Testing/](docs/Project_API_Testing/) |

---

**Built with NestJS, TypeORM, PostgreSQL and TypeScript.**