# Requirement → test matrix

Requirement IDs come from [../01-product/PRD.md](../01-product/PRD.md). Test references are `file › test name` and exist
in the repository. **Status rules:** PASS = an automated test for it passed in the run recorded in
[AUTOMATED_TEST_REPORT.md](AUTOMATED_TEST_REPORT.md); NOT TESTED = no automated test (reason given);
BLOCKED = cannot be tested without something the owner must provide; FAIL / NOT IMPLEMENTED = none at present.

Abbreviations: `mkt` = test/marketplace.e2e-spec.ts, `wf` = test/workflows.e2e-spec.ts, `cov` = test/coverage.e2e-spec.ts,
`ops` = test/admin-ops.e2e-spec.ts, `life` = test/lifecycle.e2e-spec.ts, `sec` = test/security.e2e-spec.ts,
`rate` = test/rate-limit.e2e-spec.ts, `con` = test/contract.e2e-spec.ts, `db` = test/integration/database.int-spec.ts,
`jobs` = test/integration/jobs-providers.int-spec.ts, `ex` = test/api-examples.e2e-spec.ts.

## Functional requirements

| ID | Requirement | Tests | Type | Status |
|---|---|---|---|---|
| FR-AUTH-1 | Register FARMER/BUYER/TRANSPORTER only, strong password, BD phone | mkt › rejects weak passwords…; mkt › does not allow self-registering as ADMIN…; src/common/dto-validation.spec.ts › rejects ADMIN and roles that do not exist (no WHOLESALER/RETAILER) | e2e, unit | PASS |
| FR-AUTH-2 | Login with JWT | ex › records the main flows; sec › login does not reveal whether an email exists | e2e, security | PASS |
| FR-AUTH-3 | Logout ends sessions; password change ends other sessions | sec › logout ends every session…; sec › changing the password ends other sessions…; src/auth/auth-guards.spec.ts › rejects tokens issued before logout or password change | security, unit | PASS |
| FR-AUTH-4 | Suspended users locked out | sec › a suspended user is locked out immediately, including existing tokens | security | PASS |
| FR-PROF-1 | Profiles and addresses | mkt › farmer completes profile and lists a product; mkt › buyer adds an address and item…; sec › server-owned fields are rejected on every self-service update | e2e, security | PASS |
| FR-VER-1 | Verification gates visibility and jobs | mkt › hides products of unverified farmers (D2); mkt › admin verifies the farmer…; mkt › verified transporters see the job… | e2e | PASS |
| FR-PROD-1 | Product create, publish, edit, archive, delete (soft) | mkt › farmer completes profile and lists a product; life › archiving hides a product from buyers; deleting is soft… | e2e | PASS |
| FR-PROD-2 | Stock changes logged | cov › every report runs (JSON and CSV) for its roles (stock-adjustments); db › CHECK: stock, price and money totals cannot become invalid | e2e, integration | PASS |
| FR-PROD-1/2 (concurrency) | Product edits do not undo a sale or an admin block, and cannot publish a product whose last stock is being taken | test/product-concurrency.e2e-spec.ts › keeps the stock that was sold during an edit; keeps an admin block made during an edit; does not publish a product whose last stock is being taken | e2e | PASS |
| FR-PROD-3 | Up to 5 images, content-checked | ops › uploads real images, rejects disguised files, sets primary, deletes, max 5; src/common/utils/utils.spec.ts › detects real types and rejects disguised files | e2e, unit | PASS |
| FR-CAT-1 | Search, filter, sort, paginate | wf › searches by name (case-insensitive) and filters…; wf › sorts by price both ways; con › paginated lists carry numeric meta… | e2e, contract | PASS |
| FR-CAT-2 | Details, related, compare, public farmer page without contacts | wf › compares products side by side and suggests related ones; wf › shows a public farmer profile…; sec › public product and farmer pages never show farmer phone, email or street address | e2e, security | PASS |
| FR-CAT-3 | One visibility rule everywhere | mkt › blocking a product hides it from the public catalog; sec › a product blocked by admin stays hidden even if the farmer republishes it | e2e, security | PASS |
| FR-WISH-1 | Wishlist | wf › adds, reports status, lists and removes; adding twice is harmless | e2e | PASS |
| FR-CART-1 | Cart grouped by farmer, fee per farmer | wf › updates quantities, enforces the minimum order and removes items; mkt › admin sets a diesel price; cart quotes the same fee that checkout stores | e2e | PASS |
| FR-CHK-1 | One order per farmer, atomic stock reservation, snapshots | cov › never oversells under concurrent checkouts; db › a failed multi-farmer checkout rolls back completely…; ops › fuel price history and settings changes flow into new quotes only (old orders keep their snapshot) | e2e, integration | PASS |
| FR-CHK-2 | COD or Stripe (default; SSLCommerz switchable), one payment per checkout | mkt › buy-now with STRIPE creates a PAYMENT_PENDING order…; mkt › SSLCOMMERZ is refused while Stripe is the provider; mkt › a validated payment marks the group PAID… | e2e (fake gateway) | PASS |
| FR-ORD-1 | Farmer accept/reject, preparing, ready | mkt › farmer moves the order to READY_FOR_PICKUP and cannot jump states; life › farmer rejects a PENDING order: reason required, stock returned… | e2e | PASS |
| FR-ORD-2 | Buyer cancels while PENDING; admin cancels until pickup | life › buyer cancels a PENDING cash-on-delivery order…; ops › paid order cancelled by admin -> REFUND_PENDING… | e2e | PASS |
| FR-ORD-3 | Timeline; invalid transitions refused | src/orders/order-transitions.spec.ts (6 tests); con › business errors carry a machine-readable code; wf › buyer can track the order and its delivery | unit, contract, e2e | PASS |
| FR-ORD-4 | Auto-complete after 72 h | cov › auto-completes orders delivered more than 72 hours ago; jobs › does not complete orders delivered less than 72 hours ago | e2e, integration | PASS |
| FR-DEL-1 | Admin assign / transporter claim, one winner | mkt › only one transporter can claim a job; life › admin assigns a transporter, re-assigns while ASSIGNED, and cancels an ASSIGNED delivery | e2e | PASS |
| FR-DEL-2 | Pickup → transit → delivered, FAILED with reason, decline before pickup | mkt › delivery updates drive the order…; life › transporter declines before pickup: the job reopens…; src/common/dto-validation.spec.ts › a FAILED delivery needs a reason | e2e, unit | PASS |
| FR-DEL-3 | Earnings = delivery fees | mkt › delivery updates drive the order; fare equals the buyer delivery fee; wf › transporter earnings equal the sum of delivered fares | e2e | PASS |
| FR-PAY-1 | Server-side validation of tran_id, amount, currency | src/payments/payments-rules.spec.ts › accepts VALID/VALIDATED with exact tran_id, amount and currency; mkt › a forged return URL with a session Stripe did not confirm changes nothing; src/payments/stripe-gateway.spec.ts › validate() retrieves the session server-side and maps paid -> VALID; mkt › an amount mismatch is flagged for refund and not applied | unit, e2e | PASS (fake gateway) |
| FR-PAY-2 | Stripe webhooks are signature-verified; cancel keeps the session; expiry fails only the attempt | src/payments/stripe-gateway.spec.ts › rejects missing, malformed, wrong-secret, tampered and stale signatures; sec › Stripe webhooks need a valid signature…; sec › a signed webhook for a session Stripe says is unpaid does not mark anything paid; mkt › leaving the Stripe page cancels nothing…; mkt › a signed checkout.session.expired webhook fails only that attempt… | unit, security, e2e | PASS (fake gateway) |
| FR-PAY-1 (real) | Same against real Stripe test mode | Manual run 2026-12-18: real Checkout Session (BDT 1,209.38), test card paid, order PAID, signed webhook 200 and idempotent (see 05-backend/STRIPE_PAYMENT_INTEGRATION.md) | manual (real Stripe test mode) | PASS (manual) |
| FR-PAY-2 | Idempotent callbacks; expiry releases stock | sec › callbacks for unknown transactions change nothing…; mkt › the expiry job cancels overdue unpaid checkouts and restores stock | security, e2e | PASS |
| FR-PAY-3 | Refund recorded by admin, never automatic | mkt › cancelling a paid order marks it REFUND_PENDING (no automatic refund claimed); ops › paid order cancelled by admin -> REFUND_PENDING -> admin records the merchant-panel refund once | e2e | PASS |
| FR-SUB-1 | Buy, stack, grant, revoke | mkt › subscribing needs a validated payment, then unlocks premium; cov › admin grant stacks premium days…; mkt › admin revoke ends premium immediately; src/payments/payments-rules.spec.ts › starts now, or when current coverage ends | e2e, unit | PASS |
| FR-SUB-2 | PREMIUM_REQUIRED with upgrade link | mkt › free farmers get limited analytics and 403 PREMIUM_REQUIRED with upgradeUrl; src/auth/auth-guards.spec.ts › answers 403 PREMIUM_REQUIRED… | e2e, unit | PASS |
| FR-SUB-3 | Reminder 3 days before; date-based expiry | jobs › reminds a farmer once, 3 days before premium ends; jobs › a queued renewal suppresses the reminder; jobs › premium ends on time even before the hourly sweep runs | integration | PASS |
| FR-ANA-1 | FREE analytics | mkt › free farmers get limited analytics…; src/analytics/analytics-rules.spec.ts (19 tests) | e2e, unit | PASS |
| FR-ANA-2 | PREMIUM analytics, deterministic | cov › every premium analytics endpoint answers with the data-scope envelope; src/analytics/analytics-rules.spec.ts › fires nothing for a healthy product and is deterministic | e2e, unit | PASS |
| FR-ANA-3 | Platform revenue = subscriptions only | mkt › admin sees subscription revenue as the only platform revenue | e2e | PASS |
| FR-REP-1 | Role reports, JSON and CSV, Dhaka periods | cov › every report runs (JSON and CSV) for its roles; src/common/utils/utils.spec.ts › starts days at Dhaka midnight / resolves presets with ISO weeks | e2e, unit | PASS |
| FR-REV-1 | Verified reviews, once, editable, admin hide | mkt › buyer confirms delivery -> COMPLETED, then can review once; ops › only after delivery; buyer can edit and delete their own review; ops › admin hides a review… | e2e | PASS |
| FR-RPT-1 | Product reports and moderation | wf › a buyer reports a product once; admin reviews it with an audit trail | e2e | PASS |
| FR-NOT-1 | Notifications | wf › counts unread, marks one and all as read; wf › the farmer was notified about the new order…; cov › notifications are created and scoped to their owner | e2e | PASS |
| FR-CHAT-1 | Rule answers; read-only tools scoped to caller | mkt › answers greetings from rules without calling the LLM; mkt › runs an allowed read-only tool…; mkt › blocks identity injection and other-role tools; cov › every chatbot tool runs for its role…; cov › a buyer cannot read another buyer's order through the chatbot tool; src/chatbot/chatbot-safety.spec.ts (9) | e2e, unit | PASS (fake LLM) |
| FR-CHAT-1 (real) | Real Groq / Gemini answers | src/chatbot/llm-providers.spec.ts (mocked HTTP only) | manual | BLOCKED — needs API keys |
| FR-ADM-1 | Admin operations, audit-logged | ops › admin creates, renames and deletes an unused category…; ops › a category that products use cannot be deleted; ops › dashboard and lists answer for admin; wf › lists deliveries with filters…; life › admin assigns a transporter… (audit log count) | e2e | PASS |

## Non-functional requirements

| ID | Requirement | Tests | Type | Status |
|---|---|---|---|---|
| NFR-SEC-1 | Hashing, JWT checks, role + ownership on every private route | sec › every protected route answers 401 without a token…; sec › rejects malformed, forged, tampered and expired tokens; sec › a role claim in the token cannot grant admin access; sec › every role-restricted route answers 403 to every other role; sec › (IDOR tests for buyer, farmer, transporter); sec › auth responses never contain password hashes or token versions | security | PASS |
| NFR-SEC-2 | Whitelist validation, no SQL/stack in errors | sec › server-owned fields are rejected…; sec › errors carry no stack traces or SQL; sec › search input is treated as text, never as SQL; src/common/dto-validation.spec.ts (12) | security, unit | PASS |
| NFR-SEC-3 | Rate limits | rate › login is limited to 5 attempts per minute per client; rate › a throttled response uses the standard error format | security | PASS (login limit; other named limits share the same mechanism but are not each tested) |
| NFR-PRIV-1 | Farmer data isolation; aggregate thresholds | sec › farmer analytics and reports only ever show the caller's own data; mkt › analytics never accept a farmerId…; cov › price benchmarks hide weeks with fewer than 3 farmers; src/analytics/analytics-rules.spec.ts › hides buckets with fewer than 3 farmers or 5 orders | security, e2e, unit | PASS |
| NFR-DATA-1 | Migrations only; constraints | db › applies every migration in order…; db › the schema matches the entities exactly (no drift); db › reverts every migration cleanly and re-applies them; db › CHECK / UNIQUE / FOREIGN KEY tests | integration | PASS |
| NFR-REL-1 | Correct without timers | jobs › premium ends on time even before the hourly sweep runs; src/subscriptions/entitlement.spec.ts › a cached coverage that has passed counts as expired…; db › advisory locks let only one instance run a job at a time | integration, unit | PASS |
| NFR-PERF-1 | Pagination caps, timeouts | con › rejects out-of-range pagination and unknown query parameters with 400; src/payments/payments-rules.spec.ts › maps PostgreSQL errors without leaking SQL (57014 → QUERY_TIMEOUT) | contract, unit | PASS (no load test — NOT TESTED for performance under load) |
| NFR-OPS-1 | Health, readiness, request ids | ops › health and readiness report the database state; con › every response has an X-Request-Id header that matches the error body | e2e, contract | PASS |
| NFR-DOC-1 | OpenAPI and docs match code | con › is served at /api/docs-json and lists every controller route exactly once; con › the committed docs/openapi.json and docs/API.md match the running API; con › every /api path written anywhere in docs/ exists | contract | PASS |
| NFR-CORS | Only the frontend origin; security headers | con › allows the configured frontend origin with credentials and sets security headers; con › does not allow other origins | contract | PASS |

## External integrations

| Integration | Automated evidence | Real service verified? | Status |
|---|---|---|---|
| Local PostgreSQL | All database tests (throwaway local cluster) | Yes (local) | PASS |
| Neon PostgreSQL | none (tests must not use hosted DBs) | Used by the deployed service; no automated test | NOT TESTED — owner runs `npm run db:verify` with the Neon URL |
| Stripe (test mode, default) | src/payments/stripe-gateway.spec.ts (mocked HTTP, signatures), fake gateway in e2e, plus one manual real test-mode payment | Yes (test mode, manual) | PASS (manual) |
| SSLCommerz (optional provider) | src/payments/sslcommerz-gateway.spec.ts (mocked HTTP, incl. an unreachable lookup) | No | NOT TESTED — not the active provider; servers unreachable |
| Cloudinary | FakeStorage in ops; storage-not-configured path | No | BLOCKED — needs credentials |
| Groq / Gemini | src/chatbot/llm-providers.spec.ts (mocked HTTP), jobs › fallback tests | No | BLOCKED — needs API keys |

## Summary

Counted from the tables above (one row may combine several tests).

| Table | Rows by status |
|---|---|
| Functional requirements | BLOCKED 1 · PASS 41 |
| Non-functional requirements | PASS 10 |
| External integrations | BLOCKED 2 · NOT TESTED 2 · PASS 2 |
| **All** | BLOCKED 3 · NOT TESTED 2 · PASS 53 |

No row is FAIL or NOT IMPLEMENTED. Every PASS row is backed by tests that passed in the run recorded in
[AUTOMATED_TEST_REPORT.md](AUTOMATED_TEST_REPORT.md). PASS rows marked "(fake gateway)" / "(fake LLM)" prove FarmerBD's
own logic only; the real services are the BLOCKED rows.

Behaviour added by the ACID audit that has **no automated test of its own**: 503 `PAYMENT_VERIFICATION_UNAVAILABLE` from
the Stripe webhook and from paying after the deadline, postponed Stripe expiry, 409 `PAYMENT_STARTING`, 409
`DELIVERY_CHANGED`, and the database checks added by migration 5.
