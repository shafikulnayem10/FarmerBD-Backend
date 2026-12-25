# Testing strategy

Results of the latest run: [../testing/AUTOMATED_TEST_REPORT.md](../testing/AUTOMATED_TEST_REPORT.md).
Requirement coverage: [../testing/REQUIREMENT_TEST_MATRIX.md](../testing/REQUIREMENT_TEST_MATRIX.md).

## Principles

1. Test business rules where they live: pure rule modules get unit tests; flows that cross modules get HTTP tests against a real PostgreSQL database.
2. Never test against a real or production database. `test/support/app.ts` refuses any database that is not on localhost, whose name does not contain `test`, or whose name equals the database configured in `.env`.
3. External services are replaced by fakes (`FakePaymentGateway`, `FakeStorage`, `FakeLlmProvider`) or mocked `fetch`. A passing fake **does not** verify the real service.
4. No skipped tests, no retries to hide flakiness, no test written only to raise coverage.

## Test projects (Vitest)

| Project | Files | What it proves | Needs DB |
|---|---|---|---|
| unit | `src/**/*.spec.ts` | Pure rules: transitions, fee math, analytics rules, entitlement, guards, DTO validation, payment rules, gateway/LLM clients (mocked HTTP), chatbot safety, utils | no |
| integration | `test/integration/*.int-spec.ts` | Migrations (order, drift, revert, seed), DB constraints, transactional rollback, locks, scheduled jobs, LLM fallback | yes |
| e2e | `test/*.e2e-spec.ts` (except below) | Complete user workflows over HTTP for all four roles, and concurrent product changes (`test/product-concurrency.e2e-spec.ts`) | yes |
| security | `test/security.e2e-spec.ts`, `test/rate-limit.e2e-spec.ts` | Auth, sessions, role matrix, IDOR, privacy, mass assignment, injection, leaks, rate limits | yes |
| contract | `test/contract.e2e-spec.ts` | OpenAPI completeness, docs in sync, envelopes, pagination, status codes, error format, CORS/headers | yes |

The database projects run one file at a time (`fileParallelism: false`); each file resets the schema with migrations first.

## Commands

| Command | Runs |
|---|---|
| `npm test` / `npm run test:unit` | unit only (no database) |
| `npm run test:int` | integration |
| `npm run test:e2e` | e2e |
| `npm run test:security` | security |
| `npm run test:contract` | contract |
| `npm run test:db` | all database projects |
| `npm run test:cov` | everything with coverage |
| `npm run test:all` | everything + coverage + JSON/JUnit reports (safe-guarded, see below) |

`test:all` refuses to start unless `TEST_DATABASE_URL` points to a local database whose name contains `test`.
Outputs: `docs/testing/results/results.json`, `docs/testing/results/junit.xml`, `docs/testing/coverage/` (HTML report
`index.html`, `lcov.info`, `coverage-summary.json` — only the summary is committed).

## Setting up the test database (once)

```bash
# PowerShell / Git Bash, with local PostgreSQL running
createdb -U postgres farmerbd_test
# then, every time:
TEST_DATABASE_URL=postgres://postgres:<password>@localhost:5432/farmerbd_test npm run test:all
```

(PowerShell: `$env:TEST_DATABASE_URL="postgres://..."; npm run test:all`.)
The test database is wiped and rebuilt by the tests; never use your development database.

## What is deliberately not automated

| Item | Why | How to check |
|---|---|---|
| Real Stripe test-mode payment | Needs a `sk_test_` key and webhook secret | Manual steps in [../05-backend/STRIPE_PAYMENT_INTEGRATION.md](../05-backend/STRIPE_PAYMENT_INTEGRATION.md) |
| Real Cloudinary upload | Needs credentials | Same guide |
| Real Groq/Gemini answers | Needs keys; non-deterministic | Same guide |
| Hosted Neon database | Must not run tests against hosted DB | `npm run db:whoami`, `npm run db:verify` (read-only) |
| Load/performance | Out of scope for the course deliverable | Future work |
| Unreachable payment gateway end to end, `PAYMENT_STARTING`, `DELIVERY_CHANGED` | No test written yet | Future work (only the gateway lookup error has a unit test, for SSLCommerz) |

## Adding tests

- Reuse `buildWorld(t)` (`test/support/world.ts`) for a ready marketplace (admin, 2 farmers, 2 buyers, 2 transporters, products, addresses, orders).
- Assert the database state when the API response alone could hide a bug (stock, statuses, audit logs).
- Put new rule logic in a pure module and unit-test it.
