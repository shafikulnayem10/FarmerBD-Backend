# Stage 3 implementation report

> **Note (2026-12-18):** online payment has since moved from SSLCommerz to Stripe (test mode), with SSLCommerz kept behind
> `PAYMENT_PROVIDER`. This report is kept as written; see [05-backend/STRIPE_PAYMENT_INTEGRATION.md](05-backend/STRIPE_PAYMENT_INTEGRATION.md).
> Later changes (ACID audit fixes, migrations 3 to 5, deployment) are recorded in [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

Source of truth: `FarmerBD Stage 2 — Final Architecture Design.pdf` (decisions D1–D8). This file records what was built,
how it was verified, and where the implementation intentionally differs from, or adds to, the PDF.

## Business rules kept

- Exactly four roles: FARMER, BUYER, TRANSPORTER, ADMIN. ADMIN cannot self-register. `BuyerType` (INDIVIDUAL, RETAILER,
  RESTAURANT, WHOLESALER) is only a buyer *description*, not a role or intermediary.
- Farmer -> Buyer direct; transporters only deliver.
- No marketplace or delivery commission. The delivery fare stored on the delivery row is the buyer's delivery fee.
  Platform revenue = premium subscriptions only (`platformRevenue.source = "SUBSCRIPTIONS_ONLY"`).
- Analytics are deterministic SQL + rules. No ML, NLP or LLM computes any number. Comment text is never interpreted.

## Modules

| Area | Module / key files |
|---|---|
| Database | `src/database/*` (one options builder, migrations, `db:whoami`, guarded `db:reset`) |
| Cross-cutting | `common/filters/global-exception.filter.ts`, `common/interceptors/response-envelope.interceptor.ts`, `common/guards/user-throttler.guard.ts`, `common/throttle/limits.ts`, `common/utils/*` |
| Catalog | `products/catalog.service.ts`, `products/public-product-scope.ts` (D2), images (`product-images.*`), compare, related, public farmer profile |
| Moderation | `products/product-moderation.service.ts`, `admin/admin-products.*`, `product-reports/*`, `reviews/*` (admin visibility) |
| Reviews / wishlist | `reviews/*` (verified purchase, 90-day window, 30-day edit), `wishlist/*` |
| Pricing | `pricing/pricing.service.ts` (`quoteDeliveryFee`, the single formula), `pricing/pricing-math.ts` |
| Cart / checkout | `cart/cart.service.ts`, `buyer-orders/checkout.service.ts` (CheckoutGroup = one payment) |
| Orders | `orders/order-lifecycle.service.ts` (only writer of `orders.status`), `orders/order-transitions.ts`, timeline/history |
| Delivery | `deliveries/deliveries.service.ts` (admin assign, claim, status, decline, cancel), `transporters/*` |
| Payments | `payments/*` (gateway interface, SSLCommerz v4, fake gateway for tests, purpose-handler registry, admin payments) |
| Subscriptions | `subscriptions/*` (plans, purchase, stacking, grant/revoke, `EntitlementService`, `PremiumGuard`) |
| Analytics | `analytics/analytics.config.ts`, `analytics/analytics-rules.ts` (pure rules), `analytics/analytics.service.ts` |
| Reports (ERP) | `reports/*` (ReportPeriodDto, presets, JSON/CSV, 10 s statement timeout) |
| Chatbot | `chatbot/*` (LlmProvider, Groq, Gemini, ToolRegistry, RuleBasedResponder, ChatbotService) |
| Jobs | `jobs/jobs.service.ts` (payment expiry 5 min, subscription sweep hourly, reminder 10:00 Dhaka, auto-complete hourly; advisory locks) |
| Notifications | `notifications/*` (in-app) |

## Design decisions and deviations (please review)

1. **Delivery rows per order**: the PDF's 1:1 `deliveries.order_id` became many rows per order with a partial unique index
   `UQ_deliveries_active_order` (only one ASSIGNED/PICKED_UP/IN_TRANSIT row). Declines and failures keep their history.
2. **`orders.pickup_district` snapshot** added so delivery pricing and routes stay correct if a farmer moves later.
3. **Endpoint moves/removals (not backward compatible):**
   - `PATCH /api/admin/products/:id/status` removed -> `PATCH /api/admin/products/:id/moderation` (`moderationStatus`, `reason`).
   - `GET /api/orders/:id` moved from the buyer controller to `OrdersController` and now serves BUYER, FARMER, TRANSPORTER and ADMIN with ownership checks.
   - Farmer profile routes are under `/api/farmers/me`.
4. **Admin `POST /api/admin/payments/:id/reject-hold`** added for on-hold (risk_level = 1) payments the admin decides not to accept.
5. **No diesel price is seeded.** The PDF's formula needs a real price; inventing one would produce fake fees.
6. **Product creation stays DRAFT** (existing behaviour); the farmer publishes with `PATCH /api/products/:id/status`.
7. **Gemini fallback** receives only public-data tools *and only the latest user message* (no earlier private answers).
8. **Cart** returns `deliveryErrorCode` beside `deliveryMessage` when a fee cannot be quoted.
9. **Category list cache** is cleared after admin category changes.
10. **Coverage gaps after a revoke**: a new purchase starts at the end of the latest active coverage (`max(expires_at)`),
    even if an earlier subscription was revoked. This matches the PDF's stacking rule; it can leave a gap after a revoke.

## Verification

All commands below were run on Windows with Node 22 and a throwaway local PostgreSQL 18 cluster
(`postgres://postgres@localhost:54329/farmerbd_test`). The Neon database was never contacted.

| Check | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | pass |
| `npm run build` | pass |
| `npm run lint` | 0 errors, 14 warnings (style; listed by oxlint) |
| `npm test` (unit) | 5 files, 58 tests, all pass |
| `npm run test:e2e` | 2 files, 41 tests, all pass |
| Migrations up / revert / revert / up | pass; schema drift check: 4 known TypeORM default-expression false positives only |
| `node dist/main.js` smoke test | boots; `/api/health` 200; public catalog 200; premium route 401 without token |

The e2e suites cover: envelopes, registration rules, D2 visibility gate, verification, contact redaction, cart pricing and
the missing-diesel case, COD checkout and stock reservation, cross-user 404s, farmer/transporter state machines, single
claim (409), fare = delivery fee, COD paid on delivery, completion and one review per item, fake-gateway payment success,
forged callbacks ignored, IPN idempotency, refund-pending on cancel, amount mismatch flagged, expiry job restoring stock,
premium gating with `upgradeUrl`, JWT-only farmer identity, subscription activation and revoke, platform revenue =
subscriptions, chatbot rules/tools/injection/role isolation/503, product blocking + audit log, concurrent checkout without
overselling, auto-complete job, grant stacking and sweep, every analytics endpoint, price-benchmark hiding, every report in
JSON and CSV, every chatbot tool for its role, notification ownership.

Bugs found and fixed by these tests: `AdminModule` missing `OrdersModule` import (app would not boot), payments report
reading `orders.status` instead of `orders.payment_status`.

## Not externally verified

- SSLCommerz sandbox (no credentials provided): request/response mapping follows the v4 docs but was only exercised
  through `FakePaymentGateway`.
- Cloudinary uploads (no credentials): exercised with fake storage.
- Groq / Gemini (no keys): exercised with a scripted fake provider.
- Neon: migrations not applied there (the existing synchronize-built schema must be reset first; needs your confirmation).

## Known limitations

- In-memory cache and throttling are per instance (fine for one Render instance; swap the store for Redis if scaling out).
- Notifications are in-app only (no SMS/email).
- Refunds are recorded, not executed; the admin refunds in the SSLCommerz merchant panel.
- District distance uses straight-line distance x road factor, not road routing.
- Seasonality needs 12 months of FarmerBD history before it reports an index.
