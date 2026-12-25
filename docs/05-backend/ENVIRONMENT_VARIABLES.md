# Environment variables

Validated at startup by `src/config/env.validation.ts` (the app refuses to start on invalid values).
Template: [`.env.example`](../../.env.example) — copy to `.env` (git-ignored). Never commit real values.
How to obtain external credentials: [../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md](../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md).

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | no | development | development / production / test |
| `PORT` | no | 3000 | |
| `FRONTEND_URL` | **yes** | — | CORS origin, payment result redirect, upgrade link |
| `BACKEND_PUBLIC_URL` | prod | — | Public API URL; builds the Stripe return/cancel URLs (and SSLCommerz callbacks) |
| `DATABASE_URL` | one of | — | `postgresql://…` (Neon pooled, `sslmode=require`) |
| `DATABASE_HOST`, `DATABASE_PORT`, `DATABASE_USERNAME`, `DATABASE_PASSWORD`, `DATABASE_NAME` | one of | port 5432 | Used when `DATABASE_URL` is empty |
| `DATABASE_MIGRATION_URL` | no | — | Direct (non-pooled) URL for migrations |
| `DATABASE_SSL` | no | false | For field-based connection |
| `DATABASE_POOL_MAX` | no | 10 | 1–100 |
| `DATABASE_QUERY_TIMEOUT_MS` | no | 15000 | ≥1000. Client query timeout; inside a transaction the server also gets `statement_timeout` (90%) and `lock_timeout` (two thirds) |
| `JWT_SECRET` | **yes** | — | ≥32 random characters |
| `JWT_EXPIRES_IN` | no | 3600 | seconds |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD` | first run | — | First admin, created only if none exists |
| `PAYMENT_PROVIDER` | no | stripe | `stripe` (test mode) or `sslcommerz` |
| `STRIPE_SECRET_KEY` | for online pay | — | Stripe **test** secret key `sk_test_...`; live keys are rejected at startup |
| `STRIPE_WEBHOOK_SECRET` | for webhooks | — | Signing secret `whsec_...` from `stripe listen` or the Dashboard webhook |
| `SSLCOMMERZ_STORE_ID`, `SSLCOMMERZ_STORE_PASSWORD` | prod, only if provider is sslcommerz | — | Sandbox credentials for testing |
| `SSLCOMMERZ_IS_LIVE` | no | false | `true` only with live merchant credentials |
| `SSLCOMMERZ_SUCCESS_URL`, `_FAIL_URL`, `_CANCEL_URL`, `_IPN_URL` | prod | derived | Derived from `BACKEND_PUBLIC_URL` when empty (dev) |
| `PAYMENT_EXPIRY_MINUTES` | no | 30 | 5–240 |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | prod | — | Image upload; without them uploads answer 503 |
| `CHAT_ENABLED` | no | false | Enables the assistant |
| `AI_PROVIDER` | no | groq | groq / gemini |
| `AI_FALLBACK_PROVIDER` | no | gemini | groq / gemini / none |
| `GROQ_API_KEY`, `GROQ_MODEL` | no | model `llama-3.3-70b-versatile` | |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | no | — | Gemini is used only when a model name is set |
| `CHAT_DAILY_LIMIT` | no | 50 | messages per user per day |
| `ANALYTICS_MIN_FARMERS_PER_BUCKET` | no | 3 | ≥3 (privacy floor) |
| `ANALYTICS_MIN_ORDERS_PER_BUCKET` | no | 5 | |
| `ANALYTICS_DEFAULT_WINDOW_DAYS` | no | 30 | 7–365 |
| `JOBS_ENABLED` | no | true | Scheduled jobs |
| `THROTTLE_DISABLED` | no | false | Only for tests |
| `ORDER_AUTO_COMPLETE_HOURS` | no | 72 | |
| `SWAGGER_ENABLED` | no | (on outside production) | `true`/`false` to force |
| `TEST_DATABASE_URL` | tests | — | Local throwaway DB whose name contains `test`; never your app DB |

"prod" = required when `NODE_ENV=production`.
