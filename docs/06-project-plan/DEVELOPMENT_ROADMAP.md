# Development roadmap

Live status and percentages: [../PROJECT_PROGRESS.md](../PROJECT_PROGRESS.md).

| Phase | Scope | State |
|---|---|---|
| Stage 1 | Requirements, functional spec | Done (course documents in `docs/Project_Requirements`, `docs/Project_Report`) |
| Stage 2 | Architecture design (decisions D1–D8) | Done (PDF) |
| Stage 3 | Backend implementation of the Stage 2 design | Done — [../STAGE3_IMPLEMENTATION_REPORT.md](../STAGE3_IMPLEMENTATION_REPORT.md) |
| Stage 3b | Documentation set, automated test suite, OpenAPI, frontend readiness (this work) | Done with documented limitations |
| Stage 4 | External verification: Stripe test mode, Cloudinary, Groq/Gemini, Neon, Render | Waiting for owner credentials |
| Stage 5 | Frontend (React/Vite suggested) | Not started — [FRONTEND_IMPLEMENTATION_PLAN.md](FRONTEND_IMPLEMENTATION_PLAN.md) |
| Stage 6 | End-to-end demo, bug fixing, presentation | Not started |

## Next backend items (optional, owner decision)

1. Delivery pricing review (shared trips or weight-based) — business decision.
2. Refresh tokens and per-device sessions.
3. Email (password reset, verification) and SMS notifications.
4. Stripe refund API with admin approval (test mode first).
5. Load testing on Neon free tier.
