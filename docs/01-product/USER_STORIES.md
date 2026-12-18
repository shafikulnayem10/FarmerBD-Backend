# User stories and acceptance criteria

Each story lists acceptance criteria that are checked by automated tests (file in brackets).

## Buyer

**B1 — Find produce.** As a buyer I search and filter products so I can find what I need.
- Search is case-insensitive by name; filters: category, district, min/max price, in stock; sort: newest, price asc/desc, rating. [workflows]
- Only products of verified, active farmers appear; farmer phone, email and street address never appear. [marketplace, security]

**B2 — Compare and save.** I compare products and keep a wishlist.
- Compare returns the public products and lists hidden ones as `unavailable`. [workflows, security]
- Wishlist add/status/list/remove; another buyer's wishlist is separate. [workflows]

**B3 — Order.** I add items to my cart, see the delivery fee per farmer and check out.
- Fee is quoted by the same service that stores it on the order. [marketplace]
- Without a diesel price the fee is `null` with `deliveryErrorCode: FUEL_PRICE_UNAVAILABLE` and checkout answers 409. [marketplace]
- Stock is reserved; concurrent checkouts never oversell; a failing multi-farmer checkout creates nothing. [coverage, integration]

**B4 — Pay online.** I pay by card on the Stripe page and see the result.
- The server validates every payment; forged callbacks change nothing; duplicate IPNs are ignored. [marketplace, security]
- Unpaid checkouts expire after 30 minutes and stock is released. [marketplace]

**B5 — Track and finish.** I see my order timeline, confirm delivery and review.
- Timeline shows every status; review only for delivered items, once, rating 1–5, editable. [marketplace, admin-ops]

**B6 — Cancel.** I can cancel while the order is PENDING; a paid order becomes REFUND_PENDING. [marketplace]

## Farmer

**F1 — Get verified and sell.** I complete my profile; after admin verification my published products are public. [marketplace]
**F2 — Manage products.** Create (DRAFT), publish, edit, stock with history, up to 5 images, archive/delete. [marketplace, admin-ops]
**F3 — Handle orders.** Accept or reject PENDING orders, then PREPARING → READY_FOR_PICKUP; skipping steps is refused (409 `INVALID_ORDER_TRANSITION`). [marketplace, contract]
**F4 — Understand my business.** FREE: overview, inventory, reviews. PREMIUM: sales, products, demand, price trends, seasonality, recommendations.
- Data is only mine; any `farmerId` parameter is ignored. [marketplace, security]
- Benchmarks hidden below 3 farmers / 5 orders. [coverage]
**F5 — Subscribe.** Buy monthly/yearly Premium; periods stack; reminder 3 days before the end; FREE users get `PREMIUM_REQUIRED` + upgrade link. [marketplace, coverage, integration]
**F6 — Reports.** Sales, inventory, stock adjustments as JSON; CSV for Premium. [coverage]

## Transporter

**T1 — Get jobs.** When verified and AVAILABLE I see READY_FOR_PICKUP orders in my service districts, without buyer contact details. [marketplace]
**T2 — Claim safely.** Only one transporter can claim a job (409 for the second). [marketplace]
**T3 — Deliver.** PICKED_UP → IN_TRANSIT → DELIVERED or FAILED with a reason; I see contact details only while the job is active. [marketplace]
**T4 — Earn.** My earnings equal the delivery fees of my delivered jobs. [marketplace, workflows]

## Admin

**A1 — Verify** farmers and transporters. [marketplace]
**A2 — Moderate** products (block survives farmer re-publishing), reviews (hidden reviews leave ratings) and product reports. [security, admin-ops, workflows]
**A3 — Operate deliveries**: assign, cancel, list all deliveries. [workflows]
**A4 — Payments**: monitor, release or reject on-hold payments, record refunds once. [admin-ops]
**A5 — Configure** categories, fuel price, delivery settings, plans. [admin-ops]
**A6 — Users**: suspend (immediate lock-out) and reactivate. [security]
**A7 — Oversee**: dashboard, platform analytics (revenue = subscriptions only), all reports, audit log. [coverage, admin-ops]

## Everyone

**E1 — Notifications** with unread count and read/read-all, only my own. [workflows, coverage]
**E2 — Assistant** answers simple questions without AI and uses only read-only tools for my own data. [marketplace, integration]
**E3 — Sessions**: logout ends all my sessions; password change ends the others. [security]
