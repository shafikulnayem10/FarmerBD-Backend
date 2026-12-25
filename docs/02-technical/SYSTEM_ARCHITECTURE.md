# System architecture

Mermaid source: [../diagrams/SYSTEM_ARCHITECTURE.mmd](../diagrams/SYSTEM_ARCHITECTURE.mmd).

```mermaid
flowchart LR
  subgraph Clients
    WEB["Frontend SPA (planned)<br/>FRONTEND_URL"]
  end
  subgraph Render["Render web service"]
    API["NestJS API /api<br/>Helmet · CORS · Throttler · ValidationPipe"]
    JOBS["Scheduled jobs<br/>(same process)"]
  end
  DB[("PostgreSQL<br/>Neon / local")]
  SSL["Stripe Checkout (test mode)<br/>session + retrieve API + signed webhook<br/>(SSLCommerz switchable)"]
  CLD["Cloudinary<br/>image storage"]
  LLM["Groq / Gemini<br/>(optional chat)"]
  WEB -- "HTTPS JSON + Bearer JWT" --> API
  WEB -- "browser redirect to pay" --> SSL
  SSL -- "return/cancel redirect + signed webhook" --> API
  API -- "retrieve session" --> SSL
  API --> DB
  JOBS --> DB
  API -- "upload/delete" --> CLD
  WEB -- "image URLs" --> CLD
  API -- "chat completion + tool calls" --> LLM
```

## Layers inside the API

```mermaid
flowchart TB
  C["Controllers<br/>(routes, guards, DTOs)"] --> S["Services<br/>(business rules, transactions)"]
  S --> L["Single-writer services<br/>OrderLifecycleService · PricingService · Entitlement"]
  S --> R["TypeORM repositories / QueryBuilder"]
  L --> R
  R --> PG[("PostgreSQL")]
  S --> P["Providers behind interfaces<br/>PaymentGateway · ImageStorage · LlmProvider"]
```

| Cross-cutting piece | File |
|---|---|
| Global prefix, Helmet, CORS, validation, response envelope, exception filter, Swagger | `src/app.setup.ts`, `src/openapi.ts` |
| Request id | `src/common/middleware/request-id.middleware.ts` |
| Auth guards | `src/auth/jwtGuard.guard.ts`, `src/auth/roles/roles/roles.guard.ts`, `src/auth/jwtStrategy.strategy.ts`, `src/subscriptions/premium.guard.ts` |
| Rate limits | `src/common/throttle/limits.ts`, `src/common/guards/user-throttler.guard.ts` |
| Config validation | `src/config/env.validation.ts` (Joi; the app refuses to start on bad config) |
| Migrations / scripts | `src/database/migrations`, `src/database/scripts` |

## Modules

| Module | Responsibility |
|---|---|
| auth, users | Register, login, logout, password, JWT strategy, first admin |
| farmers, buyers, transporters | Profiles, addresses, verification state, availability |
| categories, products, media | Catalog, visibility rule, images, stock adjustments |
| wishlist, cart | Buyer wishlist; cart with per-farmer fee quote |
| buyer-orders, farmer-orders, orders | Checkout, buy-now, order views, transitions, timeline |
| pricing, deliveries | Fee formula, district coordinates, fuel prices; jobs, claims, status, earnings |
| payments | Stripe gateway (default) and SSLCommerz gateway, return/cancel/webhook and SSLCommerz callbacks, admin payment ops |
| subscriptions | Plans, purchase, stacking, entitlement, premium guard |
| analytics, reports | Rule-based analytics; JSON/CSV reports |
| reviews, product-reports | Verified reviews; buyer reports and moderation |
| notifications | In-app notifications |
| chatbot | Rule answers, LLM providers, read-only tool registry |
| admin | Dashboard, users, verification, moderation, settings, audit log |
| jobs, health, root | Scheduled jobs, health checks, root info |

## Transactions and concurrency

| Situation | What protects it |
|---|---|
| Two checkouts of one cart | The cart row is locked first; cart changes take the same lock. Only the ordered items are removed from the cart |
| Two buyers, last stock | Product rows locked (`FOR UPDATE`) in id order, stock decremented in the same transaction |
| Farmer edits a product while it sells or is blocked | The product row is locked and only the changed columns are written |
| Two "Pay" requests for one checkout or subscription | Transaction-level advisory lock; the second request reuses the open attempt or gets 409 `PAYMENT_STARTING` |
| Payment callback and expiry at the same time | Same lock order everywhere: payment transaction, then checkout group (or farmer, then subscription) |
| Gateway cannot be asked whether something was paid | Expiry is postponed to a later run; it is never treated as "not paid" |
| Scheduled job on two instances | `pg_try_advisory_xact_lock` inside a transaction, so it also works behind Neon's connection pooler |
| A transaction that waits too long | `TransactionTimeoutSubscriber` (`src/database/db-options.ts`) sets `statement_timeout` to 90% and `lock_timeout` to two thirds of `DATABASE_QUERY_TIMEOUT_MS` for each transaction (not for migrations) |

## Provider pattern

External services sit behind interfaces so tests run without network and the real provider is chosen by config:

| Interface | Real | Test / fallback |
|---|---|---|
| `PaymentGateway` | `StripeGateway` (`src/payments/gateway/stripe.gateway.ts`, test keys only) or `SslcommerzGateway`, chosen by `PAYMENT_PROVIDER` | `FakePaymentGateway` (`src/payments/gateway/fake-payment.gateway.ts`, tests) |
| `StorageProvider` | `CloudinaryStorageProvider` | `FakeStorage` (tests, `test/support/app.ts`); 503 `STORAGE_NOT_CONFIGURED` without credentials |
| `LlmProvider` | `GroqProvider`, `GeminiProvider` with fallback | `FakeLlmProvider` (tests); rule answers when none configured |

A mock passing in tests does **not** prove the real service works; see [../testing/AUTOMATED_TEST_REPORT.md](../testing/AUTOMATED_TEST_REPORT.md).
