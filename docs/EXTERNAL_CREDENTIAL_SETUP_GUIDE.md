# External credential setup guide

Step-by-step for the project owner. **Never paste keys into chat, source code, GitHub issues or commits.** Put them only
in your local `.env` (git-ignored) and in the Render dashboard's *Environment* tab.

Status (2026-12-25): Neon is used by the deployed service, and Stripe test mode was checked once on a local backend.
Cloudinary, Groq, Gemini and SSLCommerz have not been verified with real credentials.
The backend works without them (COD orders, no images, rule-based chat) and all automated tests use fakes.

Free-tier facts below were read from the official pricing pages on **2026-12-18**; they change, so re-check before relying on them.

| Service | Needed for | Variables | Without it |
|---|---|---|---|
| Neon PostgreSQL | Hosted database | `DATABASE_URL`, `DATABASE_MIGRATION_URL` | Use local PostgreSQL |
| Stripe (test mode, default) | Online payments, Premium purchase | `PAYMENT_PROVIDER=stripe`, `STRIPE_SECRET_KEY` (`sk_test_`), `STRIPE_WEBHOOK_SECRET` | Online session fails with `PAYMENT_GATEWAY_NOT_CONFIGURED`; COD works |
| SSLCommerz (sandbox, optional) | Same, only with `PAYMENT_PROVIDER=sslcommerz` | `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD`, `SSLCOMMERZ_IS_LIVE=false` | Not used while Stripe is the provider |
| Cloudinary | Product / profile images | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Uploads → 503 |
| Groq | AI assistant (primary) | `CHAT_ENABLED=true`, `AI_PROVIDER=groq`, `GROQ_API_KEY` | Rule-based answers only |
| Google Gemini | AI assistant (fallback) | `GEMINI_API_KEY`, `GEMINI_MODEL` | No fallback |

---

## 1. Neon PostgreSQL

- **Why:** the deployed API (Render) needs a hosted PostgreSQL database.
- **Official site:** https://neon.com (pricing: https://neon.com/pricing)
- **Free plan (verified 2026-12-18):** $0, no credit card; 100 projects; 100 CU-hours per month per project; 1 GB storage per project; 5 GB egress per project.
- **Steps:**
  1. Sign up at neon.com and create a project (region close to Bangladesh, e.g. Singapore, if offered).
  2. Create a database named e.g. `farmerbd`.
  3. Open *Connect* → copy the **pooled** connection string → this is `DATABASE_URL`.
  4. Turn pooling off in the same dialog → copy the **direct** string → this is `DATABASE_MIGRATION_URL`.
  5. Both must end with `?sslmode=require`.
- **Where:** Render *Environment* (production). For local work you can keep your local PostgreSQL instead; do not point tests at Neon.
- **Verify (read-only):** `npm run db:whoami` → shows the host label and database name (password masked). Then `npm run migration:run` and `npm run db:verify` (expect pending none, drift 0).
- **Sandbox vs production:** Neon has no sandbox; use a separate Neon branch or project for demos.

## 2. Stripe (test mode, default online payment)

- **Why:** SSLCommerz servers were not reachable, so online checkout and Premium now use Stripe Checkout by default.
  **Test mode only:** the API refuses a live key (`sk_live_...`) at startup, and no real money moves.
- **Official pages read on 2026-12-18:**
  - docs.stripe.com/api/checkout/sessions;
  - docs.stripe.com/api/events/types (event names);
  - docs.stripe.com/payments/checkout/custom-success-page (`{CHECKOUT_SESSION_ID}`);
  - docs.stripe.com/testing (card `4242 4242 4242 4242`).
- **Not confirmed from the docs:** whether **BDT** is offered for your account, and the exact minimum charge.
  Check both in your test Dashboard.
- **Cost:** a Stripe account and test mode are free to use. No live payments are made in this project.
- **Steps:**
  1. Create a Stripe account, keep the Dashboard in **Test mode**, and open Developers → API keys.
  2. Copy the **Secret key** `sk_test_...` into `.env` as `STRIPE_SECRET_KEY`.
  3. Local webhook: install the Stripe CLI, run `stripe login`, then
     `stripe listen --forward-to localhost:3000/api/payments/stripe/webhook`. Copy the printed `whsec_...` into
     `STRIPE_WEBHOOK_SECRET`.
  4. Deployed webhook: Dashboard → Developers → Webhooks → endpoint `<BACKEND_PUBLIC_URL>/api/payments/stripe/webhook`.
     Select the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed` and `checkout.session.expired`, then copy its signing secret.
  5. Set `BACKEND_PUBLIC_URL`. Stripe sends the buyer's browser there after paying, so `localhost` works on your own
     laptop.
- **Verify:** follow "Manual test" in [05-backend/STRIPE_PAYMENT_INTEGRATION.md](05-backend/STRIPE_PAYMENT_INTEGRATION.md).
  Success means the order shows `paymentStatus: PAID` and `GET /api/admin/payments` shows the transaction as `SUCCESS`
  with gateway `STRIPE`.

## 2b. SSLCommerz (optional, only with `PAYMENT_PROVIDER=sslcommerz`)

- **Why:** validates and collects online payments for checkout and Premium.
- **Official developer portal:** https://developer.sslcommerz.com (registration page `…/registration/`). *Could not be opened from this machine on 2026-12-18 (timed out); open it in your own browser, a VPN may be needed.*
- **Cost:** sandbox accounts are for testing; live merchant terms are agreed with SSLCommerz (not verified here).
- **Steps (sandbox):**
  1. Register a sandbox store on the developer portal; you receive a **Store ID** and **Store Password** by email.
  2. Put them in `SSLCOMMERZ_STORE_ID` and `SSLCOMMERZ_STORE_PASSWORD`; keep `SSLCOMMERZ_IS_LIVE=false`.
  3. Set `BACKEND_PUBLIC_URL` to the public URL of the API (Render URL; `localhost` is not reachable by SSLCommerz).
  4. In the sandbox merchant panel register the IPN URL `<BACKEND_PUBLIC_URL>/api/payments/sslcommerz/ipn`.
  5. In production also set `SSLCOMMERZ_SUCCESS_URL`, `SSLCOMMERZ_FAIL_URL`, `SSLCOMMERZ_CANCEL_URL`, `SSLCOMMERZ_IPN_URL` explicitly (required when `NODE_ENV=production`).
- **Verify:** follow "Manual sandbox test" in [05-backend/INTEGRATION_GUIDE.md](05-backend/INTEGRATION_GUIDE.md). Success = order `paymentStatus: PAID` and the transaction in `GET /api/admin/payments` with status SUCCESS.
- **Live:** only after SSLCommerz approves your business; then set `SSLCOMMERZ_IS_LIVE=true` with live credentials. **Do not do this for a student demo.**

## 3. Cloudinary

- **Why:** stores product and farmer profile images.
- **Official site:** https://cloudinary.com (pricing: https://cloudinary.com/pricing)
- **Free plan (verified 2026-12-18):** $0, no credit card; 3 users / 1 account; 25 monthly credits.
- **Steps:**
  1. Sign up, open the *Dashboard* (Programmable Media).
  2. Copy **Cloud name**, **API Key**, **API Secret** into the three `CLOUDINARY_*` variables.
- **Verify:** as a farmer, `POST /api/products/:productId/images` with a small JPEG (field `image`) → 201 with a `https://res.cloudinary.com/...` URL that opens in the browser.

## 4. Groq (optional AI assistant)

- **Why:** natural-language answers in the assistant; tools only read the user's own data.
- **Official site:** https://console.groq.com (keys: https://console.groq.com/keys, limits: https://console.groq.com/docs/rate-limits)
- **Limits:** set per organization and per model and shown on your console *Limits* page; numbers are not repeated here.
- **Steps:** sign in → *API Keys* → *Create API Key* → copy once into `GROQ_API_KEY`. Set `CHAT_ENABLED=true`, `AI_PROVIDER=groq`. Default model `GROQ_MODEL=llama-3.3-70b-versatile` — confirm it is still listed on the Groq *Models* page.
- **Verify:** `POST /api/chat/conversations`, then `POST /api/chat/conversations/:id/messages` with `{"message":"Show my recent orders"}` → an answer that mentions your real orders.

## 5. Google Gemini (optional fallback)

- **Why:** used when Groq fails with a retryable error.
- **Official site:** https://aistudio.google.com (keys: https://aistudio.google.com/apikey, limits: https://ai.google.dev/gemini-api/docs/rate-limits)
- **Limits:** per project and per model, shown in AI Studio; free tier has no spend-based limit per the official page (2026-12-18).
- **Steps:** create an API key → `GEMINI_API_KEY`; choose a current model name from the Gemini models page → `GEMINI_MODEL` (the fallback is off while this is empty); keep `AI_FALLBACK_PROVIDER=gemini`.
- **Verify:** on your own machine set `AI_PROVIDER=gemini` for a moment, restart, and send a chat message as above; then set it back to `groq`. The automatic fallback itself is covered by `src/chatbot/llm-providers.spec.ts` and `test/integration/jobs-providers.int-spec.ts` (with mocks).

---

## Where each value goes

| Environment | File / place |
|---|---|
| Your laptop | `.env` in the project root (copy from `.env.example`) |
| Render | Service → Environment → add each variable |
| Tests | Nothing: tests use fakes and refuse non-local databases |

After adding credentials, restart the API. Joi validation prints which variable is missing or invalid if the app refuses to start.
