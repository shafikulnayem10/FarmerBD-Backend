# Farmer flow

```mermaid
flowchart TD
  R[Register FARMER] --> P["PATCH /api/farmers/me<br/>farmName, division, district, ..."]
  P --> V{Admin verification}
  V -->|VERIFIED| PUB[Products become public]
  P --> PR["POST /api/products → DRAFT"]
  PR --> IMG["POST /api/products/:id/images (≤5)"]
  PR --> PB["PATCH /api/products/:id/status {status: ACTIVE}"]
  PB --> ST["PATCH /api/products/:id/stock + GET stock-adjustments"]
  PUB --> O["GET /api/farmers/me/orders"]
  O --> A{PENDING}
  A -->|accept| AC["PATCH /api/orders/:id/accept"]
  A -->|reject| RJ["PATCH /api/orders/:id/reject {reason} → REJECTED, stock returned"]
  AC --> PRP["PATCH /api/orders/:id/status {status: PREPARING}"] --> RD[status READY_FOR_PICKUP → transporters can claim]
  O --> AN["Analytics GET /api/analytics/me/overview …"]
  AN -->|FREE| F[overview, inventory, reviews]
  AN -->|PREMIUM| PM[sales, products, demand, price-trends, seasonality, recommendations]
  F -->|upgrade| S["POST /api/subscriptions {planCode} → Stripe"]
```

Key rules
- Only status steps in [ORDER_AND_DELIVERY_FLOW.md](ORDER_AND_DELIVERY_FLOW.md) are allowed; others → 409 `INVALID_ORDER_TRANSITION`.
- Stock changes are logged with a reason; reserved stock comes back automatically on cancel/reject/expiry.
- Analytics and reports only include the farmer's own data. Market benchmarks appear only with ≥3 farmers and ≥5 orders.
- Premium periods stack; reminder 3 days before the end; on expiry the account falls back to FREE automatically.
- A suspended or unverified farmer's products are hidden from buyers.
