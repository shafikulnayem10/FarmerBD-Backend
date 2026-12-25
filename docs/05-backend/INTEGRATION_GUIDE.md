# Integration guide (external services)

Credential setup steps: [../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md](../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md).

| Service | Code | Without credentials | Verified against the real service? |
|---|---|---|---|
| PostgreSQL (local) | TypeORM | app does not start | **Yes** — local PostgreSQL 18 and 16 |
| Neon PostgreSQL | same | — | **Yes** — used by the deployed service (migration 5 applied, readiness reported the database up, per the owner's Render logs) |
| Stripe Checkout (test mode, default) | `src/payments/gateway/stripe.gateway.ts` | session fails with `PAYMENT_GATEWAY_NOT_CONFIGURED`, checkout stays payable; COD works | **Once, locally** — test-mode payment on 2026-12-18; not checked on the deployed service. See [STRIPE_PAYMENT_INTEGRATION.md](STRIPE_PAYMENT_INTEGRATION.md) |
| SSLCommerz sandbox (only with `PAYMENT_PROVIDER=sslcommerz`) | `src/payments/gateway/sslcommerz.gateway.ts` | checkout online → 503 `PAYMENT_GATEWAY_NOT_CONFIGURED`; COD works | **No** — tested with a fake gateway and mocked HTTP only |
| Cloudinary | `src/media/cloudinary-storage.provider.ts` | uploads → 503 `STORAGE_NOT_CONFIGURED` | **No** — fake storage only |
| Groq | `src/chatbot/llm/groq.provider.ts` | rule answers only | **No** — mocked HTTP only |
| Gemini | `src/chatbot/llm/gemini.provider.ts` | not used | **No** — mocked HTTP only |

## SSLCommerz

- Session: `POST https://sandbox.sslcommerz.com/gwprocess/v4/api.php` (live: `securepay.sslcommerz.com`).
- Validation: `GET …/validator/api/validationserverAPI.php?val_id=…` — the only source of truth for success.
- Query by transaction: `GET …/validator/api/merchantTransIDvalidationAPI.php?tran_id=…` (reconciles a "fail" that was actually paid).
- Callback URLs must be reachable from the internet: run behind Render or a tunnel when testing locally.
- Register the IPN URL `<BACKEND_PUBLIC_URL>/api/payments/sslcommerz/ipn` in the merchant panel.

Manual sandbox test (after adding sandbox credentials):
1. Start the API with `BACKEND_PUBLIC_URL` set to a public URL (Render or tunnel).
2. As a buyer (with `PAYMENT_PROVIDER=sslcommerz`): add to cart → `POST /api/orders/checkout {paymentMethod: "SSLCOMMERZ"}` → open `payment.gatewayUrl`.
3. Pay with a sandbox test card shown on the SSLCommerz sandbox page.
4. Expect redirect to `FRONTEND_URL/payment/result?group=…`, order `paymentStatus: PAID`, `GET /api/admin/payments` shows SUCCESS.

## Cloudinary

Upload goes to folder `farmerbd/…`, images up to 2 MB; the API returns secure URLs and builds thumbnail URLs.
Manual test: `POST /api/products/:productId/images` with a small JPEG as a farmer → URL opens in the browser.

## Groq / Gemini

Only used when `CHAT_ENABLED=true`. The LLM may call read-only tools that run with the caller's permissions.
Manual test: `POST /api/chat/conversations` then `POST /api/chat/conversations/:id/messages {"message":"What are my orders?"}`.
