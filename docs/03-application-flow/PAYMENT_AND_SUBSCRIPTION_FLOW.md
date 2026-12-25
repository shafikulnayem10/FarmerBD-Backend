# Payment and subscription flow

## Checkout payment (Stripe, test mode)

```mermaid
sequenceDiagram
  autonumber
  participant B as Buyer browser
  participant API as FarmerBD API
  participant DB as PostgreSQL
  participant S as Stripe (test mode)
  B->>API: POST /api/orders/checkout {paymentMethod: STRIPE}
  API->>DB: lock products, reserve stock, create checkout group + orders (PAYMENT_PENDING) + payment (INITIATED)
  API->>S: POST /v1/checkout/sessions (BDT in poisha, client_reference_id = tran_id)
  S-->>API: session id + hosted page url
  API-->>B: 201 {checkoutGroup, orders, payment.gatewayUrl}
  B->>S: pay on the Stripe page
  par browser redirect
    S->>B: redirect to API return URL
    B->>API: GET /api/payments/stripe/return?tran_id=..&session_id=..
  and server-to-server
    S->>API: POST /api/payments/stripe/webhook (signed, checkout.session.completed)
  end
  API->>S: GET /v1/checkout/sessions/:id (server-side check, never the posted claim)
  S-->>API: payment_status, amount_total, currency, client_reference_id
  alt paid, same tran_id, amount + BDT match
    API->>DB: payment SUCCESS, orders PENDING, paymentStatus PAID (once, row-locked)
  else amount mismatch
    API->>DB: attempt FAILED (AMOUNT_MISMATCH), refund flagged, admin notified
  else expired / async failed webhook
    API->>DB: this attempt FAILED, checkout group stays PENDING (buyer may retry: POST /api/checkout-groups/:id/pay)
  end
  API-->>B: 303 redirect to FRONTEND_URL/payment/result?group=<groupNumber>
  Note over API,DB: Unpaid after PAYMENT_EXPIRY_MINUTES (30) → payment EXPIRED, orders CANCELLED, stock released (job + lazy check, postponed while the gateway cannot be asked)
```

- One checkout (all farmers) = one payment. Amount = items + all delivery fees, BDT.
- A second "Pay" while the first is still being created → 409 `PAYMENT_STARTING`.
- If the gateway cannot be asked, nothing is marked paid or expired: webhook/IPN and paying after the deadline answer 503 `PAYMENT_VERIFICATION_UNAVAILABLE`, and expiry waits for a later run.
- The frontend result page reads `group` from the query and polls `GET /api/buyers/me/checkout-groups` (match `groupNumber`, then use its `id` with `GET /api/checkout-groups/:id`) until `paymentStatus` is final. The `group` value is the human-readable group number, not the UUID.
- Stripe runs in **test mode only** (live keys are refused). Leaving the Stripe page cancels nothing; the same session is reused by "pay". Details: [STRIPE_PAYMENT_INTEGRATION.md](../05-backend/STRIPE_PAYMENT_INTEGRATION.md).
- SSLCommerz is still available with `PAYMENT_PROVIDER=sslcommerz` (then `paymentMethod: SSLCOMMERZ` and the `/api/payments/sslcommerz/*` callbacks). Stripe test mode was checked once locally (2026-12-18); SSLCommerz has not been verified with real credentials.

## Subscription purchase

```mermaid
sequenceDiagram
  participant F as Farmer
  participant API
  participant S as Stripe (test mode)
  F->>API: GET /api/subscriptions/plans
  F->>API: POST /api/subscriptions {planCode: PREMIUM_MONTHLY}
  API->>API: one pending purchase per farmer, ≤365 prepaid days
  API->>S: Checkout Session (tran_id, plan price)
  API-->>F: 201 {subscription PENDING, payment.gatewayUrl}
  F->>S: pay
  S->>API: return URL redirect + signed webhook
  API->>S: retrieve session (server-side check)
  API->>API: activate: starts now, or when the current premium ends (stacking)
  API-->>F: redirect /payment/result?subscription=...
  Note over API: Hourly sweep marks ended periods EXPIRED,<br/>entitlement is computed from dates, so access ends on time even if the job did not run.
  Note over API: 10:00 Asia/Dhaka: reminder 3 days before the end (once, skipped if renewed)
```

| Action | Endpoint |
|---|---|
| Plans | `GET /api/subscriptions/plans` |
| Current entitlement | `GET /api/subscriptions/me` |
| History | `GET /api/subscriptions/me/history` |
| Buy | `POST /api/subscriptions` |
| Admin grant / revoke | `POST /api/admin/subscriptions/grant`, `PATCH /api/admin/subscriptions/:id/revoke` |
| Admin plan prices | `PATCH /api/admin/subscription-plans/:id` |
