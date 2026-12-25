# Known limitations

Honest list of what is not done, not verified, or intentionally simplified. Nothing here is hidden elsewhere.

## Not verified with real services

| Item | Current evidence | What is needed |
|---|---|---|
| Stripe test mode on the deployed service | One manual test-mode payment on a local backend (2026-12-18), fake gateway in e2e | Test keys and webhook on Render, then the manual test in `STRIPE_PAYMENT_INTEGRATION.md` |
| Stripe minimum amount (BDT works: verified 2026-12-18) | Not confirmed from Stripe docs | Check in the Stripe test Dashboard; our ৳10 minimum (`MIN_ONLINE_AMOUNT`) is unchanged and may be below Stripe's minimum |
| SSLCommerz sandbox payments (optional provider) | Fake gateway in e2e; mocked HTTP unit tests | Sandbox credentials + public callback URL, then the manual test |
| Cloudinary uploads | Fake storage | Credentials, then a manual upload |
| Groq / Gemini answers | Fake LLM; mocked HTTP | API keys |
| Neon schema drift | Migrations applied by the deployed service; `db:verify` not run against it | `npm run db:verify` with the Neon URL (read-only) |
| Deployed API workflows | Only health and readiness recorded | The checklist in [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md) |

## Product / business

- **Delivery fee size.** The approved formula prices a dedicated trip per order. Small long-distance orders get large fees
  (recorded example: Bogura → Dhaka 203 km, 5 kg → ৳6,505.63). Admin can tune factors; changing the formula itself
  (e.g. shared loads, weight-based pricing) is a business decision for the owner.
- **Settlement.** Online payments land in one merchant account; paying farmers and transporters out of it is manual and
  outside the software. COD money is collected by the transporter.
- **Refunds** are recorded by admin after a manual refund in the Stripe test dashboard (or SSLCommerz panel) — no automatic refund API calls.
- **No auto-renewal** of Premium (no stored cards).
- **District-level distance.** Distances use district centre coordinates × road factor, not real road routing or upazila precision.
- **Notifications** are in-app only (no SMS, email or push).
- **Language:** API messages are English only.

## Technical

- No refresh tokens; logout ends all sessions (no per-device logout); token lifetime default 1 h.
- No email verification or password reset by email.
- No account lock-out beyond rate limits.
- Caches are in-memory per instance (categories, analytics); with several instances a change can take up to the TTL to show elsewhere (categories are invalidated locally on change).
- Rate limits are in-memory per instance.
- Report queries are limited to 10 s; very large date ranges may need narrower periods.
- No load or performance testing has been done.
- Coverage is 83.8 % of statements overall (2026-12-25); lowest areas are listed in [../testing/AUTOMATED_TEST_REPORT.md](../testing/AUTOMATED_TEST_REPORT.md).
- `npm audit` on 2026-12-25 reports 9 findings (4 high, 1 moderate, 4 low). Two of the high ones are in production dependencies: `es-toolkit` 1.52.0 through `@nestjs/config`. npm reports that a fix is available; it has not been applied.
- Lint: 0 errors, 8 warnings (6 are Joi's `.when({ then })` API flagged by `no-thenable`, 2 are object spreads flagged by `no-misused-spread`).
- A database lock wait longer than the lock timeout (10 s by default), or a deadlock, is answered as 500, not as a retryable status.
- Each running scheduled job keeps one extra pool connection open for its advisory lock.
- The unreachable-gateway, `PAYMENT_STARTING` and `DELIVERY_CHANGED` paths have no end-to-end test.

## Not started

- Frontend code in this repository (plan: [FRONTEND_IMPLEMENTATION_PLAN.md](FRONTEND_IMPLEMENTATION_PLAN.md)).
- Mobile apps.
