# Security architecture

All controls below are implemented in code and checked by `test/security.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts`,
`src/auth/auth-guards.spec.ts` and `src/common/dto-validation.spec.ts` unless marked otherwise.

## Authentication

| Control | Detail |
|---|---|
| Passwords | bcrypt cost 10; 8–72 characters with at least one letter and one digit; never returned by any endpoint; login compares against a dummy hash for unknown emails (equal timing) |
| Tokens | JWT HS256, secret `JWT_SECRET` (≥32 chars, enforced at startup), lifetime `JWT_EXPIRES_IN` |
| Algorithm pinning | `none` algorithm, other keys, tampered payloads and expired tokens → 401 |
| Session revocation | `users.token_version` is embedded as `tv`; logout and password change increment it → old tokens 401. A password change saves the new hash and the new version in one transaction |
| Role source | Role, status and version are read from the database on every request; a role written into a forged token is ignored |
| Suspension | Suspended users get 403 at login and on every request with an old token |
| Login enumeration | Unknown email and wrong password return the same 401 message |
| First admin | Created at boot from `ADMIN_*` env vars; `ADMIN` cannot be chosen at registration |

## Authorization

- `JwtGuard` → `RolesGuard` (`@Roles`) → `PremiumGuard` (`@RequiresPremium`) per route. The generated inventory lists them.
- Ownership in services: queries always include the current user's id; foreign ids → 404.
- Transporters see buyer/farmer contact details only for their own active job.
- Public endpoints expose only public farmer fields (farm name, district, verification); never phone, email, address.

## Input handling

| Control | Detail |
|---|---|
| Validation | Global `ValidationPipe` with `whitelist` + `forbidNonWhitelisted` + `transform` → unknown fields 400 (no mass assignment) |
| Server-side money | Prices, totals, fees, payment status always computed by the server |
| SQL | Parameterised queries only; search terms are escaped for `ILIKE` |
| Uploads | Memory storage, 2 MB limit, type detected from file bytes (JPEG/PNG/WebP), max 5 per product |
| CSV | Cells beginning with `= + - @` tab or CR are prefixed to stop spreadsheet formula injection |
| Payment callbacks | Only whitelisted fields stored (no card data); non-scalar values discarded |

## Payments

- Callbacks are never trusted: the server retrieves the Stripe Checkout Session (or calls the SSLCommerz Validation API when that provider is active), then checks transaction id, amount and currency (BDT). Stripe webhooks must carry a valid `Stripe-Signature` (HMAC-SHA256, 5-minute tolerance), and only Stripe test keys are accepted.
- Amount mismatch, high risk or unknown transaction → payment held (`onHold`) for admin review, never auto-accepted.
- Row locks + status checks make redirect, webhook and IPN idempotent.
- When the gateway cannot be reached to verify a callback, nothing is marked paid and the webhook/IPN answers 503 `PAYMENT_VERIFICATION_UNAVAILABLE`, so it is not reported as handled.
- Refunds are recorded by admin after doing them in the merchant panel; no automatic money movement.

## Transport and headers

- Helmet defaults (incl. `X-Content-Type-Options: nosniff`, frameguard, HSTS on HTTPS).
- CORS allows only `FRONTEND_URL` (with credentials); other origins receive no CORS headers.
- `trust proxy` for correct client IPs behind Render.

## Rate limiting

| Scope | Limit |
|---|---|
| Default (per user id, else IP) | 100 / minute |
| Login, password change | 5 / minute |
| Register | 10 / minute |
| Checkout, buy now, payment start, subscription purchase | 10 / minute |
| Chat | 10 / minute and `CHAT_DAILY_LIMIT` / day |
| Payment callbacks | 60 / minute |
| Product reports | 5 / hour |
| Reports | 30 / hour (CSV 5 / hour) |

## Privacy

- Analytics only use the requesting farmer's data; market benchmarks require ≥`ANALYTICS_MIN_FARMERS_PER_BUCKET` (3) farmers and ≥`ANALYTICS_MIN_ORDERS_PER_BUCKET` (5) orders, otherwise they are hidden.
- The chatbot's tools are read-only, scoped to the caller, and premium tools are refused for FREE farmers. When the primary LLM fails, the fallback only receives public-data turns.
- Errors never include stack traces, SQL or internal messages (5xx answer with a generic message).

## Secrets

- Only in environment variables; `.env` is git-ignored; `.env.example` has placeholders.
- Test helpers refuse to run against a database that is named in `.env` or is not local with "test" in its name.
- Logs never print passwords, tokens or connection strings (`db:whoami` masks the password).

## Known gaps (documented, not hidden)

- No refresh tokens / no per-device logout (logout ends all sessions).
- No account lock-out after many failed logins beyond rate limiting.
- No email/phone verification (no messaging provider).
- `npm audit` findings, including one in a production dependency (`es-toolkit` via `@nestjs/config`, seen 2026-12-25), are listed in [../testing/AUTOMATED_TEST_REPORT.md](../testing/AUTOMATED_TEST_REPORT.md).
