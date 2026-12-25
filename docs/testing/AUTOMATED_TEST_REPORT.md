# Automated test report

| Item | Value |
|---|---|
| Run | `npm run test:all` on 2026-12-25 (started 11:56:13 UTC), exit code 0 |
| Database | Throwaway local PostgreSQL 16.16 (`localhost:54329/farmerbd_test`), rebuilt by migrations in every DB test file. Not the app database, not Neon |
| External services | Replaced by fakes / mocked HTTP (see "External integration status") |
| Machine-readable results | [`results/results.json`](results/results.json), [`results/junit.xml`](results/junit.xml) |
| Coverage | [`coverage/coverage-summary.json`](coverage/coverage-summary.json) (committed); HTML report `coverage/index.html` and `lcov.info` are generated locally (git-ignored) |
| Reproduce | `TEST_DATABASE_URL=postgres://postgres:<pw>@localhost:5432/farmerbd_test npm run test:all` |

## Overall result

| Test files | Tests | Passed | Failed | Skipped | Duration |
|---|---|---|---|---|---|
| 23 | 250 | **250** | 0 | 0 | 56.9 s |

## By category

| Category | Vitest project | Files | Tests | Passed | Failed |
|---|---|---|---|---|---|
| Unit | unit | 11 | 119 | 119 | 0 |
| Integration (database, jobs, providers) | integration | 2 | 18 | 18 | 0 |
| End-to-end (HTTP workflows) | e2e | 7 | 74 | 74 | 0 |
| Security (incl. rate limiting) | security | 2 | 24 | 24 | 0 |
| API contract | contract | 1 | 15 | 15 | 0 |
| **Total** | | **23** | **250** | **250** | **0** |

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
| src/payments/sslcommerz-gateway.spec.ts | 10 |
| src/payments/stripe-gateway.spec.ts | 16 |
| src/subscriptions/entitlement.spec.ts | 5 |
| test/integration/database.int-spec.ts | 11 |
| test/integration/jobs-providers.int-spec.ts | 7 |
| test/marketplace.e2e-spec.ts | 35 |
| test/workflows.e2e-spec.ts | 12 |
| test/admin-ops.e2e-spec.ts | 9 |
| test/coverage.e2e-spec.ts | 9 |
| test/lifecycle.e2e-spec.ts | 5 |
| test/product-concurrency.e2e-spec.ts | 3 |
| test/api-examples.e2e-spec.ts | 1 (31 recorded API calls, each status-checked) |
| test/security.e2e-spec.ts | 22 (one test calls every protected route; another checks >300 role/route pairs) |
| test/rate-limit.e2e-spec.ts | 2 |
| test/contract.e2e-spec.ts | 15 |

## Coverage (V8, `src/**` excluding specs, migrations, `main.ts`, database scripts)

| Metric | Covered / total | % |
|---|---|---|
| Statements | 3329 / 3972 | **83.81** |
| Branches | 1725 / 2530 | **68.18** |
| Functions | 985 / 1111 | **88.65** |
| Lines | 3167 / 3689 | **85.84** |

Lines % / branches % per module (lowest first):

| Module | Lines | Branches | Note |
|---|---|---|---|
| media | 41.2 | 44.1 | Cloudinary provider only runs with real credentials (4.8 %) |
| farmers | 55.4 | 46.3 | Profile-image upload and some profile validation branches |
| jobs | 56.5 | 25.9 | Scheduler wrappers; job bodies are tested directly |
| transporters | 66.0 | 35.7 | Profile update branches |
| buyers | 69.6 | 41.3 | Address edit/delete error branches |
| users | 75.0 | 50.0 | |
| product-reports | 77.6 | 40.5 | |
| subscriptions | 79.0 | 65.1 | |
| pricing | 81.1 | 66.7 | |
| payments | 81.6 | 71.7 | Stripe gateway 94.8 % lines, webhook verifier 97.0 % |
| database, reviews, health, cart, admin, deliveries, products | 81.8–87.5 | 55.7–100 | |
| buyer-orders, common, farmer-orders, chatbot, categories, auth, wishlist, analytics, reports, orders | 90.6–97.9 | 56.0–100 | |
| config, notifications, root, app files | 100 | 66.7–100 | |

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

## Fixed by the later ACID audit

| Problem | Fix |
|---|---|
| Two checkouts of one cart, or a cart change during checkout, could give wrong orders | Cart row lock; only ordered items are removed |
| A product edit could undo a sale or an admin block made at the same time | Product row lock; only changed columns are written |
| Profile, address and delivery-settings edits could overwrite each other | Row lock before read |
| Password could be saved while old sessions stayed alive | Hash and session version saved in one transaction |
| "Gateway could not be asked" was treated like "not paid" | Expiry postponed; callbacks answer 503 |
| Payment callback and expiry locked rows in opposite order | One lock order |
| Session-level job lock is unreliable behind a connection pooler | Transaction-level advisory lock |
| Some rules existed only in code | Migration 5 adds them to the database |
| Server had no per-transaction time limits | `statement_timeout` and `lock_timeout` per transaction |

Only the three product-edit cases have their own new tests (`test/product-concurrency.e2e-spec.ts`), plus the changed
SSLCommerz lookup tests. The other fixes are not each proven by a dedicated test.

## External integration status

| Service | Real | Mock / fake | Not verified |
|---|---|---|---|
| PostgreSQL (local) | **Yes** — all DB tests and migrations ran on real PostgreSQL 16.16 (earlier runs: 18) | — | — |
| Neon PostgreSQL | Used by the deployed service (owner's Render logs) | — | Not covered by automated tests (they refuse hosted DBs) |
| Stripe (test mode, default) | One manual local payment on 2026-12-18 | FakePaymentGateway (e2e), mocked `fetch` (unit: session fields, poisha, expiry limits, lookup), real HMAC signature checks | Not repeated on 2026-12-25; not checked on the deployed service |
| SSLCommerz (optional provider) | — | mocked `fetch` (unit) | **Not verified**; servers unreachable |
| Cloudinary | — | FakeStorage (e2e) | **Not verified** |
| Groq | — | FakeLlmProvider (e2e), mocked `fetch` (unit) | **Not verified** |
| Gemini | — | mocked `fetch` (unit), fallback logic (integration) | **Not verified** |

A passing fake means FarmerBD's own logic is correct for the responses the fake returns. It does not show that the
real service accepts our requests.

## Other quality checks (2026-12-25 unless noted)

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `npm run build` (with Swagger plugin) | success |
| `npm run lint` (oxlint, type-aware) | 0 errors, 8 warnings (6 Joi `.when({then})` `no-thenable`, 2 `no-misused-spread`) |
| `npm audit --omit=dev` | **2 high** in production: `es-toolkit` 1.52.0 through `@nestjs/config`; npm reports a fix, not applied |
| `npm audit` (incl. dev) | 9 findings: 4 high, 1 moderate, 4 low |
| `npm run openapi:export` / `npm run docs:api` | 144 paths, 165 operations; `openapi.json` and the endpoint inventory unchanged |
| `npm run docs:check` | all documented `/api` paths exist |
| `db:verify` on an empty migrated database | no entity drift (4 known notices ignored) |
| Mermaid diagrams | 23 / 23 parse (Mermaid 11.17.2 parser) |
| `.env.example` against the Joi schema | checked 2026-12-18, not repeated |

## Requirement matrix summary

From [REQUIREMENT_TEST_MATRIX.md](REQUIREMENT_TEST_MATRIX.md): **53 PASS**, **3 BLOCKED** (Cloudinary, real AI answers), **2 NOT TESTED** (hosted Neon, SSLCommerz), 0 FAIL, 0 NOT IMPLEMENTED. Load/performance testing was not done.

## Verdict

**READY WITH DOCUMENTED LIMITATIONS** for frontend development.

The API is complete, documented and tested end to end on a real database for all four roles. Frontend work can start
now (COD flows, catalog, dashboards, admin). Online payment, image upload and AI chat will work in the UI only after the
owner adds credentials and runs the manual checks in [../05-backend/INTEGRATION_GUIDE.md](../05-backend/INTEGRATION_GUIDE.md);
limitations are listed in [../06-project-plan/KNOWN_LIMITATIONS.md](../06-project-plan/KNOWN_LIMITATIONS.md).
