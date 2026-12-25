# FarmerBD API reference (Stage 3)

Base URL: `http://localhost:3000/api` locally, `https://farmerbd-backend.onrender.com/api` in production.

## Conventions

- **Auth:** `Authorization: Bearer <accessToken>` from `POST /api/auth/login`.
- **Roles:** exactly four - `FARMER`, `BUYER`, `TRANSPORTER`, `ADMIN` (admin cannot self-register).
- **Success envelope (D4):** `{ "success": true, "data": ..., "meta"?: { page, limit, total, totalPages } }`.
- **Error envelope:** `{ "success": false, "statusCode", "error", "message", "code"?, "upgradeUrl"?, "details", "path", "requestId", "timestamp" }`.
  Common `code` values: `PREMIUM_REQUIRED` (403, with `upgradeUrl`), `INVALID_ORDER_TRANSITION`, `INSUFFICIENT_STOCK`, `OUT_OF_STOCK`,
  `PRODUCT_UNAVAILABLE`, `BELOW_MIN_ORDER`, `FUEL_PRICE_UNAVAILABLE`, `PICKUP_DISTRICT_MISSING`, `DISTRICT_LOCATION_MISSING`,
  `JOB_ALREADY_TAKEN`, `CHECKOUT_NOT_PAYABLE`, `AMOUNT_OUT_OF_RANGE`, `PAYMENT_GATEWAY_NOT_CONFIGURED`, `CHAT_DISABLED`,
  `CHAT_PROVIDER_UNAVAILABLE`, `CHAT_DAILY_LIMIT`, `DUPLICATE`, `REFERENCE_CONFLICT`, `QUERY_TIMEOUT`,
  `PAYMENT_STARTING`, `PAYMENT_VERIFICATION_UNAVAILABLE`, `DELIVERY_CHANGED`.
- **Pagination:** `?page=1&limit=10` (default 10, max 50; `page` starts at 1). Responses carry `meta: { page, limit, total, totalPages }`.
- **Validation:** unknown body/query fields are rejected (400) on endpoints that take a DTO.
- **Rate limits:** default 100/min per user or IP; login 5/min; register 10/min; payment start 10/min; chat 10/min and
  `CHAT_DAILY_LIMIT`/day; product reports 5/h; reports 30/h (CSV 5/h); payment callbacks 60/min.
- **Dates:** reports and analytics group by Bangladesh time (Asia/Dhaka). Money is BDT with 2 decimals.

## Key flows

### Buyer checkout (one checkout = one payment)
1. `GET /api/cart?addressId=<id>` - per-farmer groups with the delivery fee quoted by the single `PricingService`.
   If a fee cannot be quoted, `deliveryFee` is `null` with `deliveryErrorCode` (e.g. `FUEL_PRICE_UNAVAILABLE`).
2. `POST /api/orders/checkout` `{ addressId, paymentMethod: "CASH_ON_DELIVERY" | "STRIPE", note? }` (`SSLCOMMERZ` only when `PAYMENT_PROVIDER=sslcommerz`)
   (or `POST /api/orders/buy-now` with `productId`, `quantity`). One order per farmer; stock is reserved in the same transaction;
   fee, distance and diesel price are snapshotted on each order.
3. COD: orders are `PENDING` and the farmer is notified. Online: orders are `PAYMENT_PENDING` (hidden from farmers) and
   `data.payment.gatewayUrl` is returned - redirect the browser there.
4. Stripe sends the browser to `GET /api/payments/stripe/return` and posts signed events to `POST /api/payments/stripe/webhook`.
   The server retrieves the Checkout Session itself (never trusting the browser or the event body), checks tran_id, amount
   and currency, then redirects (303) to `${FRONTEND_URL}/payment/result?group=<groupNumber>`. The frontend then reads
   `GET /api/checkout-groups/:id`. Details: docs/05-backend/STRIPE_PAYMENT_INTEGRATION.md. With `PAYMENT_PROVIDER=sslcommerz`,
   SSLCommerz calls `POST /api/payments/sslcommerz/{success|fail|cancel|ipn}` instead.
5. Unpaid online checkouts expire after `PAYMENT_EXPIRY_MINUTES` (30): orders `CANCELLED` (`PAYMENT_EXPIRED`), stock restored.
   Expiry runs lazily on read/pay and in a 5-minute job; the gateway is asked first, and if it cannot be reached the
   expiry waits for a later run.

### Order lifecycle
`PAYMENT_PENDING -> PENDING -> ACCEPTED -> PREPARING -> READY_FOR_PICKUP -> IN_TRANSIT -> DELIVERED -> COMPLETED`
(plus `REJECTED`, `CANCELLED`). Only `OrderLifecycleService` changes `orders.status`; every change is in `GET /api/orders/:id/timeline`.
`DELIVERED` auto-completes after `ORDER_AUTO_COMPLETE_HOURS` (72). Cancelling/rejecting a paid order sets payment `REFUND_PENDING`;
an admin refunds in the payment gateway dashboard (Stripe test mode, or SSLCommerz) and records it with `POST /api/admin/orders/:id/refund`.

### Delivery
Admin assigns (`PATCH /api/admin/orders/:id/assign-transporter`) or a verified, available transporter whose service districts
include the pickup district claims (`POST /api/transporters/me/jobs/:orderId/claim`; a second claim gets 409 `JOB_ALREADY_TAKEN`).
Transporter: `PATCH /api/deliveries/:id/status` `PICKED_UP -> IN_TRANSIT -> DELIVERED` or `FAILED` (reason required);
`PATCH /api/deliveries/:id/decline`. The delivery fare equals the buyer's delivery fee; FarmerBD takes nothing.

### Premium subscription
`GET /api/subscriptions/plans` -> `POST /api/subscriptions { planId }` -> redirect to `data.payment.gatewayUrl`.
After a validated payment the subscription is `ACTIVE` from `max(now, end of current coverage)`. Access is decided by dates.
Premium-only endpoints answer `403 { code: "PREMIUM_REQUIRED", upgradeUrl }` for FREE farmers.

### Analytics (deterministic, rule-based)
Every response carries `dataScope: "FARMERBD_PLATFORM_ONLY"`, `scopeNote`, `generatedAt`, `window`, `dataQuality`.
The farmer is always the one in the JWT; no endpoint takes a farmerId. Cross-farmer benchmarks are hidden for buckets with
fewer than 3 farmers or 5 orders.

### Reports (ERP)
All accept `from`, `to` (YYYY-MM-DD), `groupBy` (`day|week|month`) or `preset` (`THIS_WEEK|LAST_WEEK|THIS_MONTH|LAST_MONTH`),
and `format=json|csv` (max 24 months). Farmer CSV requires PREMIUM.

### Chatbot
`POST /api/chat/conversations` -> `POST /api/chat/conversations/:id/messages { content }` -> `{ reply, sources[], provider, messageId }`.
Read-only tools per role; `CHAT_ENABLED=false` returns 503 `CHAT_DISABLED`.

## All routes

Generated from `docs/openapi.json` (`npm run docs:api`). Details per route: [05-backend/API_ENDPOINT_INVENTORY.md](05-backend/API_ENDPOINT_INVENTORY.md).

| Method | Path | Access |
|---|---|---|
| GET | `/api/admin/analytics/platform` | ADMIN |
| GET | `/api/admin/categories` | ADMIN |
| POST | `/api/admin/categories` | ADMIN |
| DELETE | `/api/admin/categories/:id` | ADMIN |
| PATCH | `/api/admin/categories/:id` | ADMIN |
| GET | `/api/admin/dashboard` | ADMIN |
| GET | `/api/admin/deliveries` | ADMIN |
| PATCH | `/api/admin/deliveries/:id/cancel` | ADMIN |
| GET | `/api/admin/delivery-settings` | ADMIN |
| PATCH | `/api/admin/delivery-settings` | ADMIN |
| GET | `/api/admin/farmers` | ADMIN |
| PATCH | `/api/admin/farmers/:id/verification` | ADMIN |
| GET | `/api/admin/fuel-prices` | ADMIN |
| POST | `/api/admin/fuel-prices` | ADMIN |
| GET | `/api/admin/orders` | ADMIN |
| GET | `/api/admin/orders/:id` | ADMIN |
| PATCH | `/api/admin/orders/:id/assign-transporter` | ADMIN |
| PATCH | `/api/admin/orders/:id/cancel` | ADMIN |
| POST | `/api/admin/orders/:id/refund` | ADMIN |
| GET | `/api/admin/payments` | ADMIN |
| GET | `/api/admin/payments/:id` | ADMIN |
| POST | `/api/admin/payments/:id/mark-refunded` | ADMIN |
| POST | `/api/admin/payments/:id/reject-hold` | ADMIN |
| POST | `/api/admin/payments/:id/release` | ADMIN |
| GET | `/api/admin/product-reports` | ADMIN |
| GET | `/api/admin/product-reports/:id` | ADMIN |
| PATCH | `/api/admin/product-reports/:id/status` | ADMIN |
| GET | `/api/admin/products` | ADMIN |
| PATCH | `/api/admin/products/:id/moderation` | ADMIN |
| GET | `/api/admin/products/:id/stock-logs` | ADMIN |
| GET | `/api/admin/reports/deliveries` | ADMIN |
| GET | `/api/admin/reports/district-supply` | ADMIN |
| GET | `/api/admin/reports/inventory` | ADMIN |
| GET | `/api/admin/reports/orders` | ADMIN |
| GET | `/api/admin/reports/payments` | ADMIN |
| GET | `/api/admin/reports/platform-revenue` | ADMIN |
| GET | `/api/admin/reports/sales` | ADMIN |
| GET | `/api/admin/reports/stock-adjustments` | ADMIN |
| GET | `/api/admin/reports/subscriptions` | ADMIN |
| GET | `/api/admin/reviews` | ADMIN |
| PATCH | `/api/admin/reviews/:id/visibility` | ADMIN |
| GET | `/api/admin/subscription-plans` | ADMIN |
| POST | `/api/admin/subscription-plans` | ADMIN |
| PATCH | `/api/admin/subscription-plans/:id` | ADMIN |
| GET | `/api/admin/subscriptions` | ADMIN |
| PATCH | `/api/admin/subscriptions/:id/revoke` | ADMIN |
| POST | `/api/admin/subscriptions/grant` | ADMIN |
| GET | `/api/admin/transporters` | ADMIN |
| POST | `/api/admin/transporters` | ADMIN |
| PATCH | `/api/admin/transporters/:id/verification` | ADMIN |
| GET | `/api/admin/users` | ADMIN |
| PATCH | `/api/admin/users/:id/status` | ADMIN |
| GET | `/api/analytics/me/demand` | FARMER (PREMIUM) |
| GET | `/api/analytics/me/inventory` | FARMER |
| GET | `/api/analytics/me/overview` | FARMER |
| GET | `/api/analytics/me/price-trends` | FARMER (PREMIUM) |
| GET | `/api/analytics/me/products` | FARMER (PREMIUM) |
| GET | `/api/analytics/me/recommendations` | FARMER (PREMIUM) |
| GET | `/api/analytics/me/reviews` | FARMER |
| GET | `/api/analytics/me/sales` | FARMER (PREMIUM) |
| GET | `/api/analytics/me/seasonality` | FARMER (PREMIUM) |
| POST | `/api/auth/login` | public (no token needed) |
| POST | `/api/auth/logout` | any logged-in user |
| GET | `/api/auth/me` | any logged-in user |
| PATCH | `/api/auth/password` | any logged-in user |
| POST | `/api/auth/register` | public (no token needed) |
| GET | `/api/buyers/me` | BUYER |
| PATCH | `/api/buyers/me` | BUYER |
| GET | `/api/buyers/me/addresses` | BUYER |
| POST | `/api/buyers/me/addresses` | BUYER |
| DELETE | `/api/buyers/me/addresses/:id` | BUYER |
| PATCH | `/api/buyers/me/addresses/:id` | BUYER |
| GET | `/api/buyers/me/checkout-groups` | BUYER |
| GET | `/api/buyers/me/orders` | BUYER |
| GET | `/api/buyers/me/product-reports` | BUYER |
| GET | `/api/buyers/me/reviewable-items` | BUYER |
| GET | `/api/buyers/me/reviews` | BUYER |
| DELETE | `/api/cart` | BUYER |
| GET | `/api/cart` | BUYER |
| POST | `/api/cart/items` | BUYER |
| DELETE | `/api/cart/items/:itemId` | BUYER |
| PATCH | `/api/cart/items/:itemId` | BUYER |
| GET | `/api/categories` | public (no token needed) |
| GET | `/api/chat/conversations` | any logged-in user |
| POST | `/api/chat/conversations` | any logged-in user |
| DELETE | `/api/chat/conversations/:id` | any logged-in user |
| GET | `/api/chat/conversations/:id/messages` | any logged-in user |
| POST | `/api/chat/conversations/:id/messages` | any logged-in user |
| GET | `/api/checkout-groups/:id` | BUYER |
| POST | `/api/checkout-groups/:id/pay` | BUYER |
| GET | `/api/deliveries/:id` | TRANSPORTER, ADMIN |
| PATCH | `/api/deliveries/:id/decline` | TRANSPORTER |
| PATCH | `/api/deliveries/:id/status` | TRANSPORTER |
| GET | `/api/deliveries/fare-estimate` | any logged-in user |
| GET | `/api/farmers/:farmerId/products` | public (no token needed) |
| GET | `/api/farmers/:farmerId/public-profile` | public (no token needed) |
| GET | `/api/farmers/me` | FARMER |
| PATCH | `/api/farmers/me` | FARMER |
| GET | `/api/farmers/me/orders` | FARMER |
| GET | `/api/farmers/me/products` | FARMER |
| GET | `/api/farmers/me/products/:id` | FARMER |
| POST | `/api/farmers/me/profile-image` | FARMER |
| GET | `/api/fuel-prices/current` | public (no token needed) |
| GET | `/api/health` | public (no token needed) |
| GET | `/api/health/ready` | public (no token needed) |
| GET | `/api/notifications` | any logged-in user |
| PATCH | `/api/notifications/:id/read` | any logged-in user |
| PATCH | `/api/notifications/read-all` | any logged-in user |
| GET | `/api/notifications/unread-count` | any logged-in user |
| GET | `/api/orders/:id` | any logged-in user |
| PATCH | `/api/orders/:id/accept` | FARMER |
| PATCH | `/api/orders/:id/cancel` | BUYER |
| PATCH | `/api/orders/:id/confirm-delivery` | BUYER |
| PATCH | `/api/orders/:id/reject` | FARMER |
| PATCH | `/api/orders/:id/status` | FARMER |
| GET | `/api/orders/:id/timeline` | any logged-in user |
| POST | `/api/orders/buy-now` | BUYER |
| POST | `/api/orders/checkout` | BUYER |
| POST | `/api/payments/sslcommerz/cancel` | public (no token needed) |
| POST | `/api/payments/sslcommerz/fail` | public (no token needed) |
| POST | `/api/payments/sslcommerz/ipn` | public (no token needed) |
| POST | `/api/payments/sslcommerz/success` | public (no token needed) |
| GET | `/api/payments/stripe/cancel` | public (no token needed) |
| GET | `/api/payments/stripe/return` | public (no token needed) |
| POST | `/api/payments/stripe/webhook` | public (no token needed) |
| GET | `/api/products` | public (no token needed) |
| POST | `/api/products` | FARMER |
| DELETE | `/api/products/:id` | FARMER |
| GET | `/api/products/:id` | public (no token needed) |
| PATCH | `/api/products/:id` | FARMER |
| GET | `/api/products/:id/related` | public (no token needed) |
| GET | `/api/products/:id/reviews` | public (no token needed) |
| GET | `/api/products/:id/reviews/summary` | public (no token needed) |
| PATCH | `/api/products/:id/stock` | FARMER |
| GET | `/api/products/:productId/images` | FARMER |
| POST | `/api/products/:productId/images` | FARMER |
| DELETE | `/api/products/:productId/images/:imageId` | FARMER |
| PATCH | `/api/products/:productId/images/:imageId/primary` | FARMER |
| POST | `/api/products/:productId/reports` | BUYER |
| PATCH | `/api/products/:productID/status` | FARMER |
| GET | `/api/products/compare` | public (no token needed) |
| GET | `/api/reports/me/deliveries` | TRANSPORTER |
| GET | `/api/reports/me/inventory` | FARMER |
| GET | `/api/reports/me/purchases` | BUYER |
| GET | `/api/reports/me/sales` | FARMER |
| GET | `/api/reports/me/stock-adjustments` | FARMER |
| POST | `/api/reviews` | BUYER |
| DELETE | `/api/reviews/:id` | BUYER |
| PATCH | `/api/reviews/:id` | BUYER |
| GET | `/api` | public (no token needed) |
| POST | `/api/subscriptions` | FARMER |
| GET | `/api/subscriptions/me` | FARMER |
| GET | `/api/subscriptions/me/history` | FARMER |
| GET | `/api/subscriptions/plans` | public (no token needed) |
| GET | `/api/transporters/me` | TRANSPORTER |
| PATCH | `/api/transporters/me` | TRANSPORTER |
| PATCH | `/api/transporters/me/availability` | TRANSPORTER |
| GET | `/api/transporters/me/available-jobs` | TRANSPORTER |
| GET | `/api/transporters/me/deliveries` | TRANSPORTER |
| GET | `/api/transporters/me/earnings` | TRANSPORTER |
| POST | `/api/transporters/me/jobs/:orderId/claim` | TRANSPORTER |
| GET | `/api/wishlist` | BUYER |
| DELETE | `/api/wishlist/:productId` | BUYER |
| POST | `/api/wishlist/:productId` | BUYER |
| GET | `/api/wishlist/:productId/status` | BUYER |

165 operations.
