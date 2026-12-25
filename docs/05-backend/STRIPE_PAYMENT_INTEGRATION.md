# Stripe payment integration (test mode)

Stripe Checkout replaced SSLCommerz as the default online payment method on 2026-12-18. The reason was that
the SSLCommerz servers were not reachable. The integration is for **development only**: it accepts Stripe
**test-mode** keys and nothing else, and no real money moves.

SSLCommerz code is still in the project behind a switch (`PAYMENT_PROVIDER=sslcommerz`) in case it is needed again.

## What changed

| Area | Before | Now |
|---|---|---|
| Online payment method sent by the frontend | `SSLCOMMERZ` | `STRIPE` (`SSLCOMMERZ` is refused with 400 `PAYMENT_METHOD_UNAVAILABLE` while Stripe is the provider) |
| Gateway | `src/payments/gateway/sslcommerz.gateway.ts` | `src/payments/gateway/stripe.gateway.ts` (picked in `src/payments/payments.module.ts`) |
| Callbacks | `POST /api/payments/sslcommerz/{success,fail,cancel,ipn}` | `GET /api/payments/stripe/return`, `GET /api/payments/stripe/cancel`, `POST /api/payments/stripe/webhook` |
| Database | enum `SSLCOMMERZ` | migration `1765900000004-AddStripePaymentMethod` adds `STRIPE` to both payment-method enums (additive, no row changes) |
| Env | `SSLCOMMERZ_*` | `PAYMENT_PROVIDER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |

The following are **not changed**: order lifecycle, stock reservation, the 30-minute payment window, retry with
`POST /api/checkout-groups/:id/pay`, the subscription flow, the refund recording, and the amounts (still BDT).

## Flow

```mermaid
sequenceDiagram
  participant B as Buyer browser
  participant API as FarmerBD API
  participant S as Stripe
  B->>API: POST /api/orders/checkout {paymentMethod: STRIPE}
  API->>API: reserve stock, orders PAYMENT_PENDING, transaction INITIATED
  API->>S: POST /v1/checkout/sessions (BDT in poisha, client_reference_id = tran_id)
  S-->>API: session id + hosted page url
  API-->>B: payment.gatewayUrl
  B->>S: pays on the Stripe page
  S->>B: redirect to /api/payments/stripe/return?tran_id=..&session_id=..
  B->>API: GET /api/payments/stripe/return
  API->>S: GET /v1/checkout/sessions/:id (server-side check)
  API->>API: paid + same tran_id + same amount + BDT -> mark PAID, orders PENDING
  API-->>B: 303 to FRONTEND_URL/payment/result?group=...
  S->>API: POST /api/payments/stripe/webhook (signed checkout.session.completed)
  API->>API: verify signature, same server-side check, idempotent
```

### Trust rules

- **Nothing is marked paid from the browser's word or from the webhook body alone.** Both paths retrieve the
  Checkout Session from Stripe with the secret key. They then require all of the following:
  - `payment_status = paid`;
  - `client_reference_id` equal to our `tran_id`;
  - `amount_total` equal to the expected amount;
  - currency `BDT`.
- **A different amount** is flagged `AMOUNT_MISMATCH`, needs a refund, and is never applied.
- **Webhooks need a valid `Stripe-Signature` header.** It is verified against `STRIPE_WEBHOOK_SECRET` with
  HMAC-SHA256 over `timestamp.rawBody`, with a 5-minute tolerance. Otherwise the webhook gets 400 `INVALID_SIGNATURE`.
  The app keeps the raw request body for this (`rawBody: true` in `src/main.ts`).
- **Cancel URL:** when the buyer leaves the Stripe page, nothing is cancelled. The Stripe session stays payable
  until it expires, and `POST /api/checkout-groups/:id/pay` returns the same session (`reused: true`) within
  15 minutes.
- **Session expiry:** `checkout.session.expired` and `checkout.session.async_payment_failed` mark only that attempt
  `FAILED`. The checkout stays `PENDING` until our own 30-minute expiry, which cancels the orders and releases stock.
- **Session lifetime:** Stripe sessions are created with `expires_at` = our expiry + 1 minute, kept within Stripe's
  allowed 30 minutes to 24 hours. A payment that still lands after our expiry is flagged "refund needed" for the
  admin, as before.

### When Stripe cannot be asked

A timeout, a rate limit (429) or a Stripe server error means "not known yet", never "not paid".

- **Return URL:** nothing is marked paid; the result page keeps polling.
- **Webhook:** the API answers 503 `PAYMENT_VERIFICATION_UNAVAILABLE`, so Stripe sends the event again later.
- **Expiry:** the checkout or subscription stays pending and is checked again on a later run.
- **Paying again after the deadline:** 503 with the same code, so a second payment is not started.
- **Two "Pay" requests at once:** one creates the session; the other gets the same attempt, or 409 `PAYMENT_STARTING`.

No end-to-end test simulates an unreachable Stripe server.

### Webhook events used

- `checkout.session.completed`, when `payment_status` is `paid`;
- `checkout.session.async_payment_succeeded`;
- `checkout.session.async_payment_failed`;
- `checkout.session.expired`.

Every other event is acknowledged with 200 `{handled: false}` and ignored.

## Setup (test mode only)

1. Create a free Stripe account and stay in **Test mode** (the toggle in the Dashboard).
2. Dashboard → Developers → API keys. Copy the **Secret key** (`sk_test_...`) into `.env` as `STRIPE_SECRET_KEY`.
   Never commit it. A live key (`sk_live_...`) is refused at startup by design.
3. **Webhook for local development:**
   1. Install the Stripe CLI and run `stripe login`.
   2. Run `stripe listen --forward-to localhost:3000/api/payments/stripe/webhook`.
   3. The CLI prints a signing secret `whsec_...`. Put it in `.env` as `STRIPE_WEBHOOK_SECRET`.
4. **Webhook for a deployed backend:** Dashboard → Developers → Webhooks → add endpoint
   `<BACKEND_PUBLIC_URL>/api/payments/stripe/webhook`. Select the four events above and copy its signing secret.
5. Set `BACKEND_PUBLIC_URL`, because Stripe redirects the browser to it, and `FRONTEND_URL`.
6. Restart the API and run the [manual test](#manual-test).

`.env` example (placeholders, not real values):

```env
PAYMENT_PROVIDER=stripe
STRIPE_SECRET_KEY=sk_test_xxxxxxxxxxxxxxxx
STRIPE_WEBHOOK_SECRET=whsec_xxxxxxxxxxxxxxxx
BACKEND_PUBLIC_URL=http://localhost:3000
FRONTEND_URL=http://localhost:5173
```

## Manual test

1. As a buyer: add a product to the cart, then call `POST /api/orders/checkout {addressId, paymentMethod: "STRIPE"}`.
2. Open `data.payment.gatewayUrl`. Pay with the Stripe test card `4242 4242 4242 4242`, any future date and any
   3-digit CVC (listed on docs.stripe.com/testing).
3. You land on `FRONTEND_URL/payment/result?group=...`. `GET /api/checkout-groups/:id` should show `PAID`, and
   the farmer should now see the order as `PENDING`.
4. The `stripe listen` window should show `checkout.session.completed` answered with `200`.

## Real test-mode verification (2026-12-18)

This was run against Stripe's servers with the owner's `sk_test_` key, through a local API on a throwaway database:
- **Session:** buy-now with `STRIPE` created a real Checkout Session on `checkout.stripe.com` (sandbox) for
  **BDT 1,209.38**, so Stripe accepted BDT for this account.
- **Payment:** paid with test card 4242 4242 4242 4242. Stripe redirected to `/api/payments/stripe/return`, and the
  server retrieved the session. Results:
  - the transaction became `SUCCESS`, with `validated_amount` 1209.38 BDT and a `pi_...` payment intent;
  - the group became `PAID`, and the order became `PENDING` with payment `PAID`;
  - the buyer was notified.
- **Webhook:** a signed `checkout.session.completed` was delivered by `stripe listen` and answered `200`. The replay
  was recorded as `DUPLICATE_ALREADY_SUCCESS`, and the payment was counted once.
- **Note:** `stripe listen` must use the same account as `STRIPE_SECRET_KEY`. Here the CLI login was a different
  account, so the CLI was started with that key: set `STRIPE_API_KEY` in the shell, or pass `--api-key`.

## Things to check in your Stripe account

- **BDT support:** confirmed in the test run above (BDT 1,209.38 accepted). The Stripe docs page itself did not list it.
- **Minimum amount.** Stripe documents a minimum charge (about USD 0.50 equivalent). Our own minimum is still
  ৳10 (`MIN_ONLINE_AMOUNT`, unchanged). A very small checkout may therefore be rejected by Stripe with a clear
  failure reason. Raising our minimum is a business decision and was not changed.
- **Live mode:** never tested and not allowed (live keys are refused).

## Tests

- **`src/payments/stripe-gateway.spec.ts`** covers:
  - the session request fields, poisha conversion, `expires_at` limits, and the error and timeout paths;
  - the server-side lookup mapping;
  - signature verification: valid, rolled secrets, wrong secret, tampered, stale and malformed signatures;
  - event mapping, and the env rules (live key refused).
- **`test/marketplace.e2e-spec.ts`** covers:
  - pay via the return URL, webhook replay idempotency, and amount mismatch;
  - the cancel URL keeping the session and reusing it;
  - the expired webhook, SSLCOMMERZ being refused, and the subscription payment.
- **`test/security.e2e-spec.ts`** covers forged return URLs, unsigned, wrong-secret, stale and tampered
  webhooks, and a signed "paid" event for an unpaid session.
