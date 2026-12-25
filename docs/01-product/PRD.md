# FarmerBD — Product Requirements Document (PRD)

Status: backend implemented, tested and deployed (Render + Neon). Front end: not part of this repository.
Sources: *FarmerBD Stage 2 — Final Architecture Design* (decisions D1–D8) and the current source code.
Each requirement ID below is traced to automated tests in [../testing/REQUIREMENT_TEST_MATRIX.md](../testing/REQUIREMENT_TEST_MATRIX.md).

## 1. Overview

FarmerBD is a **direct agricultural marketplace for Bangladesh**. Farmers list produce, buyers order directly from them,
independent transporters deliver, and an admin keeps the platform safe. Farmers can subscribe to **Premium Farmer
Business Intelligence**: deterministic analytics computed from their own FarmerBD sales.

## 2. Problem statement

- Farmers sell through chains of intermediaries and receive a small share of the final price.
- Buyers (households, restaurants, shops, wholesalers) cannot see who grew the food or buy from them directly.
- Farmers have no simple view of their own sales, demand and prices to plan what to grow and when to sell.

## 3. Goals

| Goal | Measure in the product |
|---|---|
| Direct farmer → buyer trade | Orders always link exactly one farmer and one buyer; no reseller role exists |
| Fair, transparent delivery cost | One published formula; fee and its inputs are stored on every order |
| Safe payments | Server-side verification with Stripe (test mode); COD available |
| Useful farmer intelligence | Rule-based analytics from real platform data, privacy thresholds |
| Trust | Farmer verification, product moderation, verified-purchase reviews, audit log |

## 4. Target users

| Role | Who | Main need |
|---|---|---|
| FARMER | Smallholders and farm businesses | Sell directly, manage stock and orders, understand sales |
| BUYER | Individuals, retailers, restaurants, wholesalers (a *buyer type*, not a role) | Find fresh produce, order, track delivery |
| TRANSPORTER | Pickup/truck owners | Find delivery jobs, earn the full delivery fare |
| ADMIN | FarmerBD staff | Verify, moderate, resolve problems, see platform health |

Exactly four roles exist. WHOLESALER and RETAILER are never roles (see [BUSINESS_MODEL.md](BUSINESS_MODEL.md)).

## 5. Business model (summary)

Marketplace use is free. Revenue comes only from farmer Premium subscriptions (৳299/30 days, ৳2,999/365 days, editable
by admin). The delivery fee paid by the buyer goes in full to the transporter. Details: [BUSINESS_MODEL.md](BUSINESS_MODEL.md).

## 6. Functional requirements

| ID | Requirement |
|---|---|
| FR-AUTH-1 | Register as FARMER, BUYER or TRANSPORTER (never ADMIN) with email, Bangladeshi mobile, strong password |
| FR-AUTH-2 | Log in with email + password; receive a JWT access token |
| FR-AUTH-3 | Log out (ends all sessions of the user); change password (ends other sessions) |
| FR-AUTH-4 | Suspended accounts cannot log in or use existing tokens |
| FR-PROF-1 | Farmers, buyers and transporters manage their own profile; buyers manage delivery addresses |
| FR-VER-1 | Admin verifies farmers and transporters; only verified farmers' products are public, only verified transporters get jobs |
| FR-PROD-1 | Farmer creates products (DRAFT), publishes, edits, archives, deletes (soft) |
| FR-PROD-2 | Farmer manages stock; every change is logged as a stock adjustment |
| FR-PROD-3 | Farmer uploads up to 5 images per product (JPEG/PNG/WebP, ≤2 MB, checked by file content) |
| FR-CAT-1 | Public catalog: search, filter (category, district, price, in stock), sort, paginate |
| FR-CAT-2 | Product details, related products, comparison, public farmer profile — never farmer contact data |
| FR-CAT-3 | All public product queries apply one visibility rule (active, visible, not deleted, verified + active farmer) |
| FR-WISH-1 | Buyers keep a wishlist |
| FR-CART-1 | Buyers keep one cart; items grouped by farmer with the delivery fee quoted per farmer |
| FR-CHK-1 | Checkout creates one order per farmer, reserves stock atomically and snapshots prices and fees |
| FR-CHK-2 | Pay by Cash on Delivery or online (Stripe; SSLCommerz switchable); one checkout = one payment |
| FR-ORD-1 | Farmer accepts/rejects, then PREPARING → READY_FOR_PICKUP |
| FR-ORD-2 | Buyer cancels while PENDING; admin can cancel until pickup |
| FR-ORD-3 | Every status change is recorded in an order timeline; invalid transitions are refused |
| FR-ORD-4 | DELIVERED orders complete automatically after 72 h (or when the buyer confirms) |
| FR-DEL-1 | Admin assigns a transporter, or an available verified transporter claims a job in their service districts |
| FR-DEL-2 | Transporter: PICKED_UP → IN_TRANSIT → DELIVERED, or FAILED with a reason; may decline before pickup |
| FR-DEL-3 | Transporter sees earnings; delivery fare = the buyer's delivery fee |
| FR-PAY-1 | Online payments are verified server-side (Stripe Checkout Session lookup, or the SSLCommerz Validation API), checking transaction id, amount and currency |
| FR-PAY-2 | Callbacks and IPN are idempotent; unpaid checkouts expire after 30 min and release stock |
| FR-PAY-3 | Paid orders that are cancelled become REFUND_PENDING; admin records the refund made in the merchant panel |
| FR-SUB-1 | Farmers buy Premium (monthly/yearly); periods stack; admin can grant and revoke |
| FR-SUB-2 | Premium-only features answer 403 `PREMIUM_REQUIRED` with an upgrade link for FREE farmers |
| FR-SUB-3 | Farmers are reminded 3 days before Premium ends; expired rows are swept hourly |
| FR-ANA-1 | FREE analytics: overview, inventory, reviews |
| FR-ANA-2 | PREMIUM analytics: sales, product performance, demand, price trends, seasonality, recommendations |
| FR-ANA-3 | Admin platform analytics; platform revenue = subscriptions only |
| FR-REP-1 | Role-specific reports (JSON and CSV) with Bangladesh-time periods and presets |
| FR-REV-1 | Verified-purchase reviews, one per order item, editable; admin can hide |
| FR-RPT-1 | Buyers report products; admin reviews reports |
| FR-NOT-1 | In-app notifications with unread count and read/read-all |
| FR-CHAT-1 | Role-aware assistant: rule answers without AI; LLM with read-only tools for the user's own data |
| FR-ADM-1 | Admin manages users, categories, fuel prices, delivery settings, orders, deliveries, payments, plans; every action is audit-logged |

## 7. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-SEC-1 | Passwords hashed with bcrypt; JWT signed with a ≥32-character secret; role and ownership checks on every private route |
| NFR-SEC-2 | Input validation rejects unknown fields (no mass assignment); errors never expose SQL or stack traces |
| NFR-SEC-3 | Rate limits on login, registration, payments, chat, reports |
| NFR-PRIV-1 | One farmer's sales/customers are never visible to another; benchmarks need ≥3 farmers / ≥5 orders |
| NFR-DATA-1 | Schema changes only by migrations; integrity enforced by constraints |
| NFR-REL-1 | Correctness does not depend on timers (Render free tier sleeps): expiry and premium are date-based and checked lazily |
| NFR-PERF-1 | Paginated lists (max 50), indexed queries, report statement timeout 10 s, short caches for categories and analytics |
| NFR-OPS-1 | Health and readiness endpoints; request ids on every response |
| NFR-DOC-1 | OpenAPI spec and Swagger UI reflect the running code |

## 8. User stories and acceptance criteria

See [USER_STORIES.md](USER_STORIES.md).

## 9. Business rules

1. Workflow is always Farmer → Buyer. Transporters only deliver.
2. Prices, totals, delivery fees and payment status are computed on the server; client values are rejected.
3. A product is public only if ACTIVE, VISIBLE, not deleted, and its farmer is VERIFIED and ACTIVE.
4. Stock is reserved at checkout and returned on cancel, reject or payment expiry.
5. Delivery fee = max(minimum fare, base fare + road km ÷ mileage × diesel price × operating factor), road km = straight-line km × road factor. No fee is quoted until an admin enters the real diesel price.
6. The platform takes no share of goods or delivery.
7. Analytics never use machine learning or language models, and never claim to represent all of Bangladesh.
8. Refunds are never executed automatically.

## 10. Scope and limitations

In scope: everything above, backend only. Out of scope now: frontend, SMS/email, automatic refunds, road routing,
multi-language content, mobile apps. Full list: [../06-project-plan/KNOWN_LIMITATIONS.md](../06-project-plan/KNOWN_LIMITATIONS.md).

## 11. Future enhancements

SMS notifications (order and delivery events), Bangla UI, road-distance pricing or shared-load delivery pricing,
in-app refunds via the gateway refund API (with admin approval), farmer payout reporting, mobile app.
