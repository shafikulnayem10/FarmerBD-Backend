# Buyer flow

```mermaid
flowchart TD
  A["Browse /api/products"] --> B["Product page /api/products/:id<br/>related, reviews summary"]
  B --> W["Wishlist /api/wishlist"]
  B --> C["Add to cart POST /api/cart/items"]
  C --> Q["GET /api/cart?addressId= → groups per farmer with deliveryFee"]
  Q -->|fee null| X[Show deliveryErrorCode message, block checkout]
  Q --> K["POST /api/orders/checkout {addressId, paymentMethod}"]
  B --> BN["POST /api/orders/buy-now"]
  K -->|CASH_ON_DELIVERY| P[Orders PENDING]
  K -->|STRIPE| G[Redirect to payment.gatewayUrl] --> R["/payment/result?group=... → GET /api/checkout-groups/:id"]
  R -->|PAID| P
  R -->|failed, still PENDING| RP["Retry POST /api/checkout-groups/:id/pay"]
  P --> T["Track GET /api/orders/:id, /timeline, /api/deliveries/:id"]
  P -->|still PENDING| CX["Cancel PATCH /api/orders/:id/cancel"]
  T --> CF["Delivered → confirm PATCH /api/orders/:id/confirm-delivery"]
  CF --> RV["Review: GET /api/buyers/me/reviewable-items → POST /api/reviews"]
```

Key rules
- One cart per buyer; one order per farmer at checkout; all orders of one checkout share one payment (`checkoutGroup`).
- One cart cannot become two orders: a second checkout at the same moment waits, then finds the cart empty. Only the ordered items are removed.
- `PAYMENT_STARTING` (409) and `PAYMENT_VERIFICATION_UNAVAILABLE` (503) mean "try again shortly", not "payment failed".
- Fees are quoted with the chosen address and the same code charges them. Prices may change between quote and checkout; the server recomputes.
- `INSUFFICIENT_STOCK`, `OUT_OF_STOCK`, `PRODUCT_UNAVAILABLE`, `BELOW_MIN_ORDER`, `FUEL_PRICE_UNAVAILABLE` stop checkout with 409/400 and nothing is created.
- Cancel only while PENDING. Paid + cancelled → `paymentStatus: REFUND_PENDING` until the admin records the refund.
- Reviews: delivered items only, one per item, rating 1–5.
- Product report: `POST /api/products/:id/reports` (5/hour), one open report per product.
