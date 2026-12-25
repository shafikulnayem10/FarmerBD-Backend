# Development roadmap

Live status and percentages: [../PROJECT_PROGRESS.md](../PROJECT_PROGRESS.md).

| Phase | Scope | State |
|---|---|---|
| Stage 1 | Requirements, functional spec | Done (course documents in `docs/Project_Requirements`, `docs/Project_Report`) |
| Stage 2 | Architecture design (decisions D1–D8) | Done (PDF) |
| Stage 3 | Backend implementation of the Stage 2 design | Done — [../STAGE3_IMPLEMENTATION_REPORT.md](../STAGE3_IMPLEMENTATION_REPORT.md) |
| Stage 3b | Documentation set, automated test suite, OpenAPI, frontend readiness (this work) | Done with documented limitations |
| Stage 3c | ACID audit fixes (locking, transactions, migration 5) | Done |
| Stage 4 | External verification: Stripe test mode, Cloudinary, Groq/Gemini, Neon, Render | Partly done: Neon and Render in use, Stripe test mode checked once locally; Cloudinary and Groq/Gemini open |
| Stage 5 | Frontend (React/Vite suggested) | No code in this repository — [FRONTEND_IMPLEMENTATION_PLAN.md](FRONTEND_IMPLEMENTATION_PLAN.md) |
| Stage 6 | End-to-end demo, bug fixing, presentation | Not started |

## Next backend items (optional, owner decision)

1. Delivery pricing review (shared trips or weight-based) — business decision.
2. Refresh tokens and per-device sessions.
3. Email (password reset, verification) and SMS notifications.
4. Stripe refund API with admin approval (test mode first).
5. Load testing on Neon free tier.
6. Answer lock timeouts and deadlocks with a retryable status instead of 500.
7. Automated tests for the unreachable-gateway and `DELIVERY_CHANGED` paths.
8. Update `es-toolkit` (through `@nestjs/config`) to clear the production `npm audit` finding.
