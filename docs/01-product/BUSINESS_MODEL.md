# Business model

## Who pays whom

```mermaid
flowchart LR
  Buyer -- "goods price" --> Farmer
  Buyer -- "delivery fee (100%)" --> Transporter
  Farmer -- "optional Premium subscription" --> FarmerBD
```

| Money flow | Amount | FarmerBD share |
|---|---|---|
| Goods | price × quantity set by the farmer | 0 |
| Delivery | delivery fee quoted by the formula | 0 (stored as the transporter's `fare_amount`) |
| Premium | plan price | 100% — the only platform revenue |

The admin report `GET /api/admin/reports/platform-revenue` and `GET /api/admin/analytics/platform` report revenue with
`source: "SUBSCRIPTIONS_ONLY"`. No commission, listing fee or delivery margin exists anywhere in the code.

## How money is collected

- **Cash on Delivery:** the buyer pays on delivery; the order's payment status becomes PAID when the delivery is
  marked DELIVERED.
- **Online (Stripe card payment, test mode; SSLCommerz switchable):** the buyer pays the whole checkout (all farmers' goods + all delivery fees) in one payment
  into the FarmerBD merchant account. Settling farmers and transporters from that account is an operational process
  outside this software (see [../06-project-plan/KNOWN_LIMITATIONS.md](../06-project-plan/KNOWN_LIMITATIONS.md)).

## Subscription plans (seeded by migration, editable by admin)

| Code | Price | Duration |
|---|---|---|
| FREE | ৳0 | unlimited |
| PREMIUM_MONTHLY | ৳299 | 30 days |
| PREMIUM_YEARLY | ৳2,999 | 365 days |

- No auto-renewal and no stored cards: a farmer buys a period; a new purchase starts when the current one ends
  (stacking, at most 365 prepaid days ahead).
- "Cancellation" therefore means simply not renewing. Admin can revoke a period (e.g. after a refund).

## What Premium includes

| Feature | FREE | PREMIUM |
|---|---|---|
| Marketplace, orders, stock, reviews | ✓ | ✓ |
| Analytics overview, inventory, reviews summary | ✓ | ✓ |
| Sales performance, product performance | | ✓ |
| Demand, price trends (with privacy-safe benchmarks), seasonality | | ✓ |
| Rule-based recommendations | | ✓ |
| CSV export of farmer reports | | ✓ |
| Premium chatbot tools (performance, demand, price trend, recommendations) | | ✓ |

## Roles and the "buyer type"

Exactly four roles: FARMER, BUYER, TRANSPORTER, ADMIN. A buyer profile has a `buyerType`
(INDIVIDUAL, RETAILER, RESTAURANT, WHOLESALER) that only describes the buyer. It gives no extra permissions and does not
create an intermediary: a wholesaler buyer still buys directly from the farmer.

## Delivery fee — important business note

The approved Stage 2 formula prices a dedicated pickup trip per order:
`fee = max(minFare, baseFare + (km × roadFactor ÷ mileage) × dieselPrice × operatingFactor)` with seeded values
mileage 8 km/l, operating factor 2.5, base ৳150, minimum ৳300, road factor 1.3.

Example recorded from the real API (diesel ৳100/l): Gazipur → Dhaka, 27.5 road km → **৳1,009.38** for a ৳400 order.
This is correct per the approved formula but may feel high for small orders. Admins can tune all factors with
`PATCH /api/admin/delivery-settings`; the formula itself was not changed because it is an approved decision.
