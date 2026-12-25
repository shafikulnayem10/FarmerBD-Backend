# Frontend handoff

Everything a frontend developer needs to start building against the FarmerBD backend.
Backend state: all features implemented and deployed; 250 automated tests pass on a local database (2026-12-25)
([testing/AUTOMATED_TEST_REPORT.md](testing/AUTOMATED_TEST_REPORT.md)). Cloudinary and AI are **not yet verified with real
credentials**; Stripe test mode was checked once, locally — see item 28.

## Contents

1. [Product in one paragraph](#1-product-in-one-paragraph) · 2. [Run the backend locally](#2-run-the-backend-locally) · 3. [Base URL and environment](#3-base-url-and-environment) · 4. [API reference sources](#4-api-reference-sources) · 5. [Roles](#5-roles) · 6. [Authentication](#6-authentication) · 7. [Token storage](#7-token-storage) · 8. [Response envelope](#8-response-envelope) · 9. [Errors](#9-errors) · 10. [Validation errors](#10-validation-errors) · 11. [Pagination](#11-pagination) · 12. [Filtering and sorting](#12-filtering-and-sorting) · 13. [Money, units, dates](#13-money-units-dates) · 14. [Images](#14-images) · 15. [Cart and delivery fees](#15-cart-and-delivery-fees) · 16. [Checkout and payments](#16-checkout-and-payments) · 17. [Payment result page](#17-payment-result-page) · 18. [Order and delivery status](#18-order-and-delivery-status) · 19. [Premium gating](#19-premium-gating) · 20. [Analytics](#20-analytics) · 21. [Reports and CSV](#21-reports-and-csv) · 22. [Notifications](#22-notifications) · 23. [Assistant chat](#23-assistant-chat) · 24. [Rate limits](#24-rate-limits) · 25. [Page → API map](#25-page--api-map) · 26. [TypeScript types](#26-typescript-types) · 27. [Folder structure and build order](#27-folder-structure-and-build-order) · 28. [Limitations and not-yet-verified parts](#28-limitations-and-not-yet-verified-parts) · 29. [Checklist before you start](#29-checklist-before-you-start)

## 1. Product in one paragraph

Farmers sell produce directly to buyers; independent transporters deliver; an admin verifies and moderates. Buyers pay
cash on delivery or online (Stripe card payment, test mode). Farmers can buy Premium for advanced, rule-based analytics. Details:
[01-product/PRD.md](01-product/PRD.md).

## 2. Run the backend locally

```bash
npm install
cp .env.example .env        # fill database + JWT_SECRET + ADMIN_* + FRONTEND_URL=http://localhost:5173
npm run migration:run
npm run start:dev           # http://localhost:3000/api
```

First setup as admin (log in with `ADMIN_EMAIL`/`ADMIN_PASSWORD`):
`POST /api/admin/fuel-prices` (`{"fuelType":"DIESEL","pricePerLiter":<real price>,"effectiveFrom":"YYYY-MM-DD"}`) — without it
no delivery fee can be quoted. Then register test users through the API and verify farmers/transporters.
The Thunder Client collection `docs/Project_API_Testing/FarmerBD_AllRoles_Combined_Flow.json` walks through all roles.

## 3. Base URL and environment

Frontend env: `VITE_API_URL=http://localhost:3000/api`. Backend env: `FRONTEND_URL` must equal the frontend origin
(CORS and payment redirects).

The deployed API is `https://farmerbd-backend.onrender.com/api`. A browser front end can call it only when its origin equals
the `FRONTEND_URL` set on Render. The free instance sleeps when idle, so the first request can be slow.

## 4. API reference sources

- Swagger UI: `http://localhost:3000/api/docs` (JSON: `/api/docs-json`; file: `docs/openapi.json`) — you can generate a typed client from it.
- Endpoint inventory with access and fields: [05-backend/API_ENDPOINT_INVENTORY.md](05-backend/API_ENDPOINT_INVENTORY.md)
- Real request/response examples: [05-backend/API_REQUEST_RESPONSE_EXAMPLES.md](05-backend/API_REQUEST_RESPONSE_EXAMPLES.md)
- Client code sample: [05-backend/FRONTEND_INTEGRATION_GUIDE.md](05-backend/FRONTEND_INTEGRATION_GUIDE.md)

## 5. Roles

`FARMER`, `BUYER`, `TRANSPORTER`, `ADMIN` — exactly four. Registration offers the first three. Show menus by role from
`GET /api/auth/me`. Matrix: [01-product/USER_ROLES_AND_PERMISSIONS.md](01-product/USER_ROLES_AND_PERMISSIONS.md).

## 6. Authentication

`POST /api/auth/login` → `{ accessToken, user }`. Send `Authorization: Bearer <accessToken>`. Token lifetime 1 hour by
default; no refresh token → on 401 send the user to login. `POST /api/auth/logout` ends all sessions of the user.
`PATCH /api/auth/password` returns a new `accessToken` — replace the stored one.

## 7. Token storage

Keep it in memory with a `sessionStorage` copy (survives reload, cleared when the tab closes). Never put it in URLs.
Clear it on 401 and on logout.

## 8. Response envelope

Success: `{ success: true, data, meta? }`. Error: see item 9. Always read `data`.

## 9. Errors

`{ success:false, statusCode, error, message, code?, upgradeUrl?, details, path, requestId, timestamp }`.
Use `code` for logic and `message` for display. Full list: [05-backend/ERROR_HANDLING.md](05-backend/ERROR_HANDLING.md).
Retry later or again for `PAYMENT_STARTING`, `PAYMENT_VERIFICATION_UNAVAILABLE` and `DELIVERY_CHANGED`.

## 10. Validation errors

400 with `details: [{ field, errors: string[] }]`. Unknown fields are rejected — send only documented fields.

## 11. Pagination

`?page=1&limit=10` (limit ≤ 50). `meta: { page, limit, total, totalPages }`.

## 12. Filtering and sorting

Marketplace: `search, categoryId, district, minPrice, maxPrice, inStock, sort (newest | price_asc | price_desc | rating)`.
Other lists' filters are in the inventory (query parameters per endpoint).

## 13. Money, units, dates

Money: numbers in BDT, 2 decimals, computed by the server — display only. Units: `KG, MAUND, DOZEN, PIECE, LITER`.
Dates: ISO UTC strings; show in Asia/Dhaka.

## 14. Images

Upload `multipart/form-data`, field `image`, JPEG/PNG/WebP ≤ 2 MB, max 5 per product:
`POST /api/products/:productId/images`, `POST /api/farmers/me/profile-image`. Lists return `primaryImageUrl`
(thumbnail-size URL) or `null` → show a placeholder.

## 15. Cart and delivery fees

`GET /api/cart?addressId=<id>` returns `groups` per farmer with `subtotal`, `deliveryFee`, `deliveryDistanceKm` and
totals. When a fee cannot be computed, `deliveryFee` is `null` and `deliveryErrorCode`/`deliveryMessage` explain why —
disable checkout. `feeIsEstimate: true` means the final fee is fixed at checkout.

## 16. Checkout and payments

`POST /api/orders/checkout { addressId, paymentMethod?: "CASH_ON_DELIVERY" | "STRIPE" (default COD), note? }` or
`POST /api/orders/buy-now { productId, quantity, addressId, paymentMethod }`.
Response `{ checkoutGroup, orders[], payment }`. For STRIPE: `window.location.href = payment.gatewayUrl` (the Stripe hosted page; test card 4242 4242 4242 4242). Stripe returns the browser through the API to `/payment/result`. See [05-backend/STRIPE_PAYMENT_INTEGRATION.md](05-backend/STRIPE_PAYMENT_INTEGRATION.md).
A pending group can be paid again with `POST /api/checkout-groups/:id/pay` until `expiresAt` (30 min).

## 17. Payment result page

Route `/payment/result`. Query: `group=<groupNumber>` (checkout), `subscription=<id>` (Premium) or
`status=processing|unknown`. Do not trust the query: poll `GET /api/buyers/me/checkout-groups` (find by `groupNumber`)
/ `GET /api/checkout-groups/:id` or `GET /api/subscriptions/me` every ~3 s until the status is final.

## 18. Order and delivery status

Diagrams and who may act: [03-application-flow/ORDER_AND_DELIVERY_FLOW.md](03-application-flow/ORDER_AND_DELIVERY_FLOW.md).
Show only the buttons for allowed next steps; the server refuses others (409 `INVALID_ORDER_TRANSITION`).
Timeline: `GET /api/orders/:id/timeline`.

## 19. Premium gating

Premium routes answer 403 `{ code: "PREMIUM_REQUIRED", upgradeUrl }` for FREE farmers. Use `GET /api/subscriptions/me`
(`tier: FREE | PREMIUM`) to decide what to show, and still handle the 403.

## 20. Analytics

Farmer: `/api/analytics/me/{overview,inventory,reviews}` (FREE) and `/api/analytics/me/{sales,products,demand,price-trends,seasonality,recommendations}` (PREMIUM).
Admin: `GET /api/admin/analytics/platform`. Values are deterministic and from FarmerBD data only; label charts that way.
Benchmarks may be absent (privacy threshold) — show "Not enough market data yet".

## 21. Reports and CSV

`/api/reports/me/*` (farmer, buyer, transporter) and `/api/admin/reports/*`. Add `format=csv` to download (farmer CSV is
Premium). Period: query parameters per report in the inventory.

## 22. Notifications

`GET /api/notifications`, `GET /api/notifications/unread-count` (poll every 30–60 s or on focus),
`PATCH /api/notifications/:id/read`, `PATCH /api/notifications/read-all`. In-app only (no push/SMS/email).

## 23. Assistant chat

`POST /api/chat/conversations`, `GET /api/chat/conversations`, `GET|POST /api/chat/conversations/:id/messages`,
`DELETE /api/chat/conversations/:id`. When AI is not configured it answers simple questions from rules;
`CHAT_DISABLED` / `CHAT_DAILY_LIMIT` must be shown nicely.

## 24. Rate limits

Default 100/min; login 5/min; register 10/min; checkout/payment 10/min; chat 10/min; product reports 5/h;
reports 30/h (CSV 5/h). 429 → ask the user to wait.

## 25. Page → API map

| Page | Role | Main API calls |
|---|---|---|
| Marketplace | public | `GET /api/products`, `GET /api/categories` |
| Product details | public | `GET /api/products/:id`, `GET /api/products/:id/related`, `GET /api/products/:id/reviews`, `GET /api/products/:id/reviews/summary` |
| Compare | public | `GET /api/products/compare?ids=` |
| Farmer page | public | `GET /api/farmers/:farmerId/public-profile`, `GET /api/farmers/:farmerId/products` |
| Login / register | public | `POST /api/auth/login`, `POST /api/auth/register` |
| Cart | BUYER | `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:itemId`, `DELETE /api/cart/items/:itemId` |
| Checkout | BUYER | `GET /api/buyers/me/addresses`, `POST /api/orders/checkout`, `POST /api/orders/buy-now` |
| Payment result | BUYER/FARMER | `GET /api/buyers/me/checkout-groups`, `GET /api/checkout-groups/:id`, `POST /api/checkout-groups/:id/pay`, `GET /api/subscriptions/me` |
| My orders | BUYER | `GET /api/buyers/me/orders`, `GET /api/orders/:id`, `GET /api/orders/:id/timeline`, `PATCH /api/orders/:id/cancel`, `PATCH /api/orders/:id/confirm-delivery` |
| Reviews | BUYER | `GET /api/buyers/me/reviewable-items`, `POST /api/reviews`, `PATCH /api/reviews/:id` |
| Wishlist | BUYER | `GET /api/wishlist`, `POST /api/wishlist/:productId`, `DELETE /api/wishlist/:productId` |
| Buyer profile | BUYER | `GET /api/buyers/me`, `PATCH /api/buyers/me`, `/api/buyers/me/addresses` |
| Farmer overview | FARMER | `GET /api/analytics/me/overview`, `GET /api/farmers/me/orders`, `GET /api/subscriptions/me` |
| Farmer products | FARMER | `GET /api/farmers/me/products`, `POST /api/products`, `PATCH /api/products/:id`, `PATCH /api/products/:productID/status`, `PATCH /api/products/:id/stock` |
| Product images | FARMER | `GET /api/products/:productId/images`, `POST /api/products/:productId/images` |
| Farmer orders | FARMER | `GET /api/farmers/me/orders`, `PATCH /api/orders/:id/accept`, `PATCH /api/orders/:id/reject`, `PATCH /api/orders/:id/status` |
| Farmer analytics | FARMER | `GET /api/analytics/me/sales` … (item 20) |
| Subscription | FARMER | `GET /api/subscriptions/plans`, `POST /api/subscriptions`, `GET /api/subscriptions/me/history` |
| Transporter home | TRANSPORTER | `GET /api/transporters/me`, `PATCH /api/transporters/me/availability` |
| Jobs | TRANSPORTER | `GET /api/transporters/me/available-jobs`, `POST /api/transporters/me/jobs/:orderId/claim` |
| Active delivery | TRANSPORTER | `GET /api/deliveries/:id`, `PATCH /api/deliveries/:id/status`, `PATCH /api/deliveries/:id/decline` |
| Earnings | TRANSPORTER | `GET /api/transporters/me/earnings`, `GET /api/transporters/me/deliveries` |
| Admin dashboard | ADMIN | `GET /api/admin/dashboard`, `GET /api/admin/analytics/platform` |
| Admin verification | ADMIN | `GET /api/admin/farmers`, `PATCH /api/admin/farmers/:id/verification`, `GET /api/admin/transporters`, `PATCH /api/admin/transporters/:id/verification` |
| Admin moderation | ADMIN | `GET /api/admin/products`, `PATCH /api/admin/products/:id/moderation`, `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id/visibility`, `GET /api/admin/product-reports`, `PATCH /api/admin/product-reports/:id/status` |
| Admin orders | ADMIN | `GET /api/admin/orders`, `PATCH /api/admin/orders/:id/assign-transporter`, `PATCH /api/admin/orders/:id/cancel`, `POST /api/admin/orders/:id/refund`, `GET /api/admin/deliveries` |
| Admin payments | ADMIN | `GET /api/admin/payments`, `POST /api/admin/payments/:id/release`, `POST /api/admin/payments/:id/reject-hold`, `POST /api/admin/payments/:id/mark-refunded` |
| Admin settings | ADMIN | `/api/admin/categories`, `/api/admin/fuel-prices`, `/api/admin/delivery-settings`, `/api/admin/subscription-plans` |
| Admin users | ADMIN | `GET /api/admin/users`, `PATCH /api/admin/users/:id/status` |
| Notifications (all) | any | `GET /api/notifications`, `GET /api/notifications/unread-count` |
| Account (all) | any | `GET /api/auth/me`, `PATCH /api/auth/password`, `POST /api/auth/logout` |

Per-page component lists and states: [04-ui-ux/](04-ui-ux/UI_UX_BRIEF.md).

## 26. TypeScript types

Taken from real responses ([05-backend/API_REQUEST_RESPONSE_EXAMPLES.md](05-backend/API_REQUEST_RESPONSE_EXAMPLES.md)).
For everything else generate types from `docs/openapi.json` (e.g. `openapi-typescript`).

```ts
export type Role = 'FARMER' | 'BUYER' | 'TRANSPORTER' | 'ADMIN';
export type Unit = 'KG' | 'MAUND' | 'DOZEN' | 'PIECE' | 'LITER';
export type OrderStatus = 'PAYMENT_PENDING' | 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'PREPARING'
  | 'READY_FOR_PICKUP' | 'IN_TRANSIT' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED';
export type OrderPaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
export type CheckoutPaymentStatus = 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
/** Send STRIPE for online payment. SSLCOMMERZ is only accepted when the backend runs with PAYMENT_PROVIDER=sslcommerz. */
export type PaymentMethod = 'CASH_ON_DELIVERY' | 'STRIPE' | 'SSLCOMMERZ';
export type DeliveryStatus = 'ASSIGNED' | 'PICKED_UP' | 'IN_TRANSIT' | 'DELIVERED' | 'FAILED';
export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'OUT_OF_STOCK' | 'ARCHIVED';
export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';
export type BuyerType = 'INDIVIDUAL' | 'RETAILER' | 'RESTAURANT' | 'WHOLESALER'; // describes a BUYER; not a role
export type VehicleType = 'PICKUP' | 'TRUCK' | 'COVERED_VAN';
export type ProductReportReason = 'INCORRECT_INFO' | 'MISLEADING_PRICE' | 'FAKE_OR_DUPLICATE' | 'SUSPICIOUS_SELLER'
  | 'INAPPROPRIATE_CONTENT' | 'QUALITY_CONCERN' | 'OTHER';

export interface PageMeta { page: number; limit: number; total: number; totalPages: number }
export interface ApiSuccess<T> { success: true; data: T; meta?: PageMeta }
export interface ApiErrorBody {
  success: false; statusCode: number; error: string; message: string; code?: string; upgradeUrl?: string;
  details: { field: string; errors: string[] }[] | null; path: string; requestId: string; timestamp: string;
}

export interface AuthUser { id: string; fullName: string; email: string; phone: string; role: Role; status: 'ACTIVE' | 'SUSPENDED' }
export interface LoginResponse { accessToken: string; user: AuthUser }

export interface ProductSummary {
  id: string; name: string; description: string | null; unit: Unit; pricePerUnit: number;
  availableQuantity: number; minOrderQuantity: number; harvestDate: string | null; availableFrom: string | null;
  status: ProductStatus; ratingAvg: number; ratingCount: number; primaryImageUrl: string | null;
  category: { id: string; name: string; slug: string };
  farmer: { id: string; farmName: string; district: string; upazila: string; verified: boolean };
  createdAt: string;
}
export interface ProductDetails extends ProductSummary {
  images: { id: string; url: string; thumbnailUrl: string; width: number | null; height: number | null; isPrimary: boolean; sortOrder: number }[];
  priceComparison: { averagePrice: number; listingCount: number } | null;
}

export interface CartItem {
  id: string; productId: string; name: string; unit: Unit; pricePerUnit: number; quantity: number; lineTotal: number;
  minOrderQuantity: number; availableQuantity: number; isAvailable: boolean; unavailableReason: string | null;
}
export interface CartGroup {
  farmerId: string; farmName: string; farmerDistrict: string; items: CartItem[]; subtotal: number;
  deliveryFee: number | null; deliveryDistanceKm: number | null; deliveryMessage: string | null; deliveryErrorCode: string | null;
}
export interface Cart {
  id: string; addressId: string | null; deliveryDistrict: string | null; groups: CartGroup[];
  itemsTotal: number; deliveryTotal: number | null; grandTotal: number | null; unavailableCount: number;
  feeIsEstimate: boolean; message: string | null;
}

export interface CheckoutGroup {
  id: string; groupNumber: string; paymentMethod: PaymentMethod; paymentStatus: CheckoutPaymentStatus;
  itemsTotal: number; deliveryTotal: number; grandTotal: number; currency: 'BDT';
  expiresAt: string | null; paidAt: string | null; createdAt: string;
}
export interface Order {
  id: string; orderNumber: string; checkoutGroupId: string; status: OrderStatus; farmerId: string; farmName: string;
  subtotal: number; deliveryFee: number; deliveryDistanceKm: number; totalAmount: number;
  paymentMethod: PaymentMethod; paymentStatus: OrderPaymentStatus; paidAt: string | null; refundedAt: string | null;
  pickupDistrict: string;
  shipping: { recipientName: string; phone: string; division: string; district: string; upazila: string; addressLine: string };
  note: string | null; rejectionReason: string | null; cancellationReason: string | null;
  deliveredAt: string | null; completedAt: string | null;
  items: { id: string; productId: string; productName: string; unit: Unit; unitPrice: number; quantity: number; lineTotal: number }[];
  delivery: {
    id: string; status: DeliveryStatus; transporterName: string; vehicleType: VehicleType;
    assignedAt: string; pickedUpAt: string | null; deliveredAt: string | null; failureReason: string | null;
  } | null;
  createdAt: string; updatedAt: string;
}
export interface CheckoutResult {
  checkoutGroup: CheckoutGroup; orders: Order[];
  payment: { tranId: string; status: string; gatewayUrl: string | null; failureReason: string | null; reused: boolean; expiresAt: string } | null;
}

export interface DeliveryJob {
  orderId: string; orderNumber: string; pickup: { district: string; upazila: string }; drop: { district: string; upazila: string };
  distanceKm: number; fare: number; itemSummary: string; itemCount: number; readySince: string;
}
export interface SubscriptionStatus { tier: 'FREE' | 'PREMIUM'; current: unknown | null; upcoming: unknown[] }
export interface UnreadCount { unread: number }
```

`unknown` fields: see the example file or generate from OpenAPI.

## 27. Folder structure and build order

Suggested (Vite + React + TypeScript, any router):

```
src/
  app/            router, providers (auth, query client), layout per role
  lib/            api.ts (client), auth.ts, format.ts (money/date), errors.ts
  types/          api.ts (item 26) or generated openapi types
  components/     ui/ (button, input, table, badge, money, skeleton, empty, error), product-card, order-timeline, uploader
  features/
    auth/ catalog/ cart/ checkout/ orders/ reviews/ wishlist/
    farmer/ (products, orders, analytics, subscription, reports)
    transporter/ (jobs, delivery, earnings)
    admin/ (dashboard, verification, moderation, orders, payments, settings, users, reports)
    notifications/ chat/
  i18n/           en.json (bn.json later)
```

Build order (each step usable on its own):
1. API client, auth (login/register/me/logout), layouts and route guards by role.
2. Public catalog: marketplace, product details, farmer page, compare.
3. Buyer: addresses, cart with fee quote, checkout (COD first), orders + timeline.
4. Farmer: profile, products, images, stock, incoming orders.
5. Admin essentials: verification, fuel price, delivery settings, categories — needed to make steps 3–4 work end to end.
6. Transporter: profile, availability, jobs, active delivery, earnings.
7. Online payment + payment result page; subscriptions.
8. Reviews, wishlist, product reports, notifications.
9. Analytics (FREE then PREMIUM) and reports/CSV.
10. Remaining admin: moderation, payments, refunds, users, plans, reports. Then chat.

## 28. Limitations and not-yet-verified parts

- Cloudinary, Groq, Gemini and SSLCommerz have **not** been tested with real credentials; only fakes/mocks.
- Stripe test mode was checked once on a local backend (2026-12-18), not on the deployed one.
- No refresh tokens, email verification, password reset by email, SMS or push.
- Refunds are recorded manually by admin (money is refunded in the Stripe test dashboard).
- Delivery fees follow the approved dedicated-trip formula and can be large for small, long-distance orders (e.g. 203 km → ৳6,505.63 in the recorded example).
Full list: [06-project-plan/KNOWN_LIMITATIONS.md](06-project-plan/KNOWN_LIMITATIONS.md).

## 29. Checklist before you start

- [ ] Backend runs locally and `GET /api/health` returns `{ "status": "ok" }` in `data`.
- [ ] `FRONTEND_URL` in backend `.env` equals your dev origin.
- [ ] Admin login works; a diesel price is set; at least one verified farmer with an ACTIVE product exists.
- [ ] Swagger UI opens at `/api/docs`.
- [ ] You read items 8–11 (envelope, errors, pagination) and 16–17 (payments).
