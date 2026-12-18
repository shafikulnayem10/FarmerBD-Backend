# Automated test report

| Item | Value |
|---|---|
| Run | `npm run test:all` on 2026-12-18 (started 15:23:19 UTC, after the Stripe change), exit code 0 |
| Database | Throwaway local PostgreSQL 18 cluster (`localhost:54329/farmerbd_test`), rebuilt by migrations in every DB test file. Not the app database, not Neon |
| External services | Replaced by fakes / mocked HTTP (see "External integration status") |
| Machine-readable results | [`results/results.json`](results/results.json), [`results/junit.xml`](results/junit.xml) |
| Coverage | [`coverage/coverage-summary.json`](coverage/coverage-summary.json) (committed); HTML report `coverage/index.html` and `lcov.info` are generated locally (git-ignored) |
| Reproduce | `TEST_DATABASE_URL=postgres://postgres:<pw>@localhost:5432/farmerbd_test npm run test:all` |

## Overall result

| Test files | Tests | Passed | Failed | Skipped | Duration |
|---|---|---|---|---|---|
| 22 | 245 | **245** | 0 | 0 | 99.7 s |

## By category

| Category | Vitest project | Files | Tests | Passed | Failed |
|---|---|---|---|---|---|
| Unit | unit | 11 | 117 | 117 | 0 |
| Integration (database, jobs, providers) | integration | 2 | 18 | 18 | 0 |
| End-to-end (HTTP workflows) | e2e | 6 | 71 | 71 | 0 |
| Security (incl. rate limiting) | security | 2 | 24 | 24 | 0 |
| API contract | contract | 1 | 15 | 15 | 0 |
| **Total** | | **22** | **245** | **245** | **0** |

Per file:

| File | Tests |
|---|---|
| src/analytics/analytics-rules.spec.ts | 19 |
| src/auth/auth-guards.spec.ts | 11 |
| src/chatbot/chatbot-safety.spec.ts | 9 |
| src/chatbot/llm-providers.spec.ts | 7 |
| src/common/dto-validation.spec.ts | 12 |
| src/common/utils/utils.spec.ts | 16 |
| src/orders/order-transitions.spec.ts | 6 |
| src/payments/payments-rules.spec.ts | 8 |
| src/payments/sslcommerz-gateway.spec.ts | 8 |
| src/payments/stripe-gateway.spec.ts | 16 |
| src/subscriptions/entitlement.spec.ts | 5 |
| test/integration/database.int-spec.ts | 11 |
| test/integration/jobs-providers.int-spec.ts | 7 |
| test/marketplace.e2e-spec.ts | 35 |
| test/workflows.e2e-spec.ts | 12 |
| test/admin-ops.e2e-spec.ts | 9 |
| test/coverage.e2e-spec.ts | 9 |
| test/lifecycle.e2e-spec.ts | 5 |
| test/api-examples.e2e-spec.ts | 1 (31 recorded API calls, each status-checked) |
| test/security.e2e-spec.ts | 22 (one test calls every protected route; another checks >300 role/route pairs) |
| test/rate-limit.e2e-spec.ts | 2 |
| test/contract.e2e-spec.ts | 15 |

## Coverage (V8, `src/**` excluding specs, migrations, `main.ts`, database scripts)

| Metric | Covered / total | % |
|---|---|---|
| Statements | 3266 / 3887 | **84.02** |
| Branches | 1685 / 2473 | **68.13** |
| Functions | 958 / 1084 | **88.37** |
| Lines | 3106 / 3607 | **86.11** |

Lines % / branches % per module (lowest first):

| Module | Lines | Branches | Note |
|---|---|---|---|
| media | 41.2 | 44.1 | Cloudinary provider only runs with real credentials (4.8 %) |
| farmers | 52.9 | 46.2 | Profile-image upload and some profile validation branches |
| jobs | 56.5 | 25.9 | Scheduler wrappers/locks; job bodies are tested directly |
| buyers | 66.7 | 40.9 | Address edit/delete error branches |
| transporters | 71.8 | 37.5 | Profile update validation branches |
| payments | 82.0 | 71.2 | Stripe gateway 96.4 % lines, webhook verifier 97.0 %; remaining: SSLCommerz/reconcile error branches |
| users | 76.5 | 40.0 | |
| product-reports | 77.6 | 40.5 | |
| subscriptions | 80.1 | 64.8 | |
| pricing | 81.1 | 66.7 | |
| reviews | 82.9 | 62.5 | |
| cart, admin, deliveries, products, buyer-orders | 83.7–89.6 | 55.7–68.7 | |
| common, farmer-orders, chatbot, categories, auth, wishlist, analytics, reports, orders | 90.4–97.9 | 56.0–91.8 | |
| config, notifications, root, app files | 100 | 66.7–100 | |

Coverage was raised from 73.7 % → 83.2 % statements in this work (84.0 % after the Stripe tests) by testing real business paths (images, categories,
pricing settings, reviews moderation, refunds, reject/cancel/decline/failed delivery, re-assignment, soft delete,
LLM providers); no test was written only to touch lines.

## Failed tests

None. No test is skipped, marked `todo`, retried or excluded.

## Bugs found by the new tests (fixed)

| Found by | Problem | Fix |
|---|---|---|
| security tests | `GET /api/auth/me` returned the internal `tokenVersion` | Profile now returns explicit public fields only |
| security tests | Login query did not load `tokenVersion` → users would be locked out after logout | Added to the login select |
| security tests | Password change built the new token from a partial user | Reloads the full user first |
| contract tests | `docs/API.md` missed 4 routes (logout, admin deliveries, two upload routes) | Route table now generated from OpenAPI |
| doc path check | 9 wrong or stale `/api` paths in documents | Corrected; the check now runs in the contract suite |
| lint review | Untrusted gateway values could be stored as `"[object Object]"` | Scalar-only conversion + unit test |
| browser parse check | 5 of 21 Mermaid diagrams did not render | Fixed; all 22 parse with Mermaid 11.17.2 |

## External integration status

| Service | Real | Mock / fake | Not verified |
|---|---|---|---|
| PostgreSQL (local) | **Yes** — all DB tests and migrations ran on real PostgreSQL 18 | — | — |
| Neon PostgreSQL | — | — | **Not verified** (never contacted; tests refuse hosted DBs) |
| Stripe (test mode, default) | — | FakePaymentGateway (e2e), mocked `fetch` (unit: session fields, poisha, expiry limits, lookup), real HMAC signature checks | **Not verified** against Stripe servers (no key) |
| SSLCommerz (optional provider) | — | mocked `fetch` (unit) | **Not verified**; servers unreachable |
| Cloudinary | — | FakeStorage (e2e) | **Not verified** |
| Groq | — | FakeLlmProvider (e2e), mocked `fetch` (unit) | **Not verified** |
| Gemini | — | mocked `fetch` (unit), fallback logic (integration) | **Not verified** |

A passing fake means FarmerBD's own logic is correct for the responses the fake returns. It does not show that the
real service accepts our requests.

## Other quality checks (same day)

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `npm run build` (with Swagger plugin) | success |
| `npm run lint` (oxlint, type-aware) | 0 errors, 7 warnings (reviewed: 5 Joi `.when({then})` false positives, 2 harmless DTO spreads) |
| `npm audit --omit=dev` | **0 vulnerabilities** in production dependencies |
| `npm audit` (incl. dev) | 7 remaining in dev tooling (2 high: `tmp`, `undici` via `@nestjs/mau`; 1 moderate; 4 low). Critical `vite` and `minimatch` fixed with `npm audit fix` (non-breaking) |
| `npm run docs:check` | all documented `/api` paths and source paths exist |
| Mermaid diagrams | 22 / 22 parse (Mermaid 11.17.2, checked in a browser) |
| `.env.example` | passes the app's Joi schema (with JWT secret and DB URL filled) |

## Requirement matrix summary

From [REQUIREMENT_TEST_MATRIX.md](REQUIREMENT_TEST_MATRIX.md): **50 PASS**, **5 BLOCKED** (real Stripe, Cloudinary,
Groq/Gemini need credentials), **2 NOT TESTED** (Neon connectivity, SSLCommerz as optional provider), 0 FAIL, 0 NOT IMPLEMENTED. Load/performance testing
was not done.

## Verdict

**READY WITH DOCUMENTED LIMITATIONS** for frontend development.

The API is complete, documented and tested end to end on a real database for all four roles. Frontend work can start
now (COD flows, catalog, dashboards, admin). Online payment, image upload and AI chat will work in the UI only after the
owner adds credentials and runs the manual checks in [../05-backend/INTEGRATION_GUIDE.md](../05-backend/INTEGRATION_GUIDE.md);
limitations are listed in [../06-project-plan/KNOWN_LIMITATIONS.md](../06-project-plan/KNOWN_LIMITATIONS.md).
