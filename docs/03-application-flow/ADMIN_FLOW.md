# Admin flow

```mermaid
flowchart LR
  D["GET /api/admin/dashboard"] --> VER["Verify farmers / transporters"]
  D --> MOD[Moderate products, reviews, product reports]
  D --> OPS["Orders: assign transporter, cancel, record refund"]
  D --> PAY["Payments: list, attention, release / reject hold, mark refunded"]
  D --> CFG[Categories, fuel prices, delivery settings, subscription plans]
  D --> USR["Users: suspend / reactivate"]
  D --> RPT[Platform analytics and reports, CSV]
  VER & MOD & OPS & PAY & CFG & USR --> LOG["(admin_action_logs)"]
```

| Task | Endpoints |
|---|---|
| Verification | `PATCH /api/admin/farmers/:id/verification`, `PATCH /api/admin/transporters/:id/verification` |
| Products | `GET /api/admin/products`, `PATCH /api/admin/products/:id/moderation` (block survives re-publish) |
| Reviews | `GET /api/admin/reviews`, `PATCH /api/admin/reviews/:id/visibility` (reason required) |
| Product reports | `GET /api/admin/product-reports`, `GET /api/admin/product-reports/:id`, `PATCH /api/admin/product-reports/:id/status` |
| Orders | `GET /api/admin/orders`, `PATCH /:id/assign-transporter`, `PATCH /:id/cancel`, `POST /:id/refund` |
| Deliveries | `GET /api/admin/deliveries`, `PATCH /api/admin/deliveries/:id/cancel` |
| Payments | `GET /api/admin/payments?attention=true`, `POST /:id/release`, `POST /:id/reject-hold`, `POST /:id/mark-refunded` |
| Pricing | `POST/GET /api/admin/fuel-prices`, `GET/PATCH /api/admin/delivery-settings` |
| Plans and subscriptions | `/api/admin/subscription-plans`, `/api/admin/subscriptions`, `/grant`, `/:id/revoke` |
| Users | `GET /api/admin/users`, `PATCH /api/admin/users/:id/status` |

Exact paths and bodies: [../05-backend/API_ENDPOINT_INVENTORY.md](../05-backend/API_ENDPOINT_INVENTORY.md).

Refund procedure (no automatic money movement):
1. A paid order is cancelled (buyer while PENDING, or admin) → order `paymentStatus: REFUND_PENDING`; buyer notified.
2. Admin refunds in the Stripe test dashboard (or the SSLCommerz merchant panel when that provider is active).
3. Admin records it: `POST /api/admin/orders/:id/refund {refundRef}` → REFUNDED; buyer notified. Recording twice → 409.
4. Whole-payment problems (unusable payment, on-hold) use `POST /api/admin/payments/:id/mark-refunded`.
