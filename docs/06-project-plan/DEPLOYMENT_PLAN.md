# Deployment plan

Step-by-step commands live in [../DEPLOYMENT.md](../DEPLOYMENT.md) (local setup, first admin steps, Neon reset safety,
Render settings). This plan says **what** to deploy, **in which order**, and **how to know it worked**.
**Status:** the backend is live at `https://farmerbd-backend.onrender.com/api` (Render free + Neon), deployed from branch
`feature/farmerbd-complete-backend`. Commit `9905b83` was shown as Live with migration 5 applied (owner's Render screens).
The checklist below has not all been ticked: only the health and readiness check is recorded.

## Target

| Part | Service | Plan |
|---|---|---|
| API | Render web service (Node) | Free or Starter |
| Database | Neon PostgreSQL | Free (limits in [../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md](../EXTERNAL_CREDENTIAL_SETUP_GUIDE.md)) |
| Images | Cloudinary | Free |
| Payments | Stripe **test mode** (SSLCommerz sandbox switchable) | — |
| Frontend | Not built yet (Vercel/Netlify/Render static later) | — |

## Order of steps

1. **Neon:** create project; copy pooled and direct URLs. Use a dev branch for the demo if data may be reset.
2. **Render:** create web service from the repository branch; build `npm ci --include=dev && npm run build`; start
   `npm run migration:run:prod && npm run start:prod`; health check `/api/health`.
3. **Environment variables:** all from [../05-backend/ENVIRONMENT_VARIABLES.md](../05-backend/ENVIRONMENT_VARIABLES.md);
   `NODE_ENV=production`; `FRONTEND_URL` = frontend origin; `BACKEND_PUBLIC_URL` = Render URL; `STRIPE_SECRET_KEY` (test) and `STRIPE_WEBHOOK_SECRET`.
4. **Deploy** → watch logs for "migrations applied" and the first-admin message.
5. **Admin setup:** log in, add the real diesel price, review delivery settings and plan prices, create categories if needed.
6. **Stripe test mode:** add the webhook endpoint `<BACKEND_PUBLIC_URL>/api/payments/stripe/webhook` in the Dashboard; run the manual payment test.
7. **Swagger:** off in production unless `SWAGGER_ENABLED=true` (recommended only for the demo period).

## Verification checklist after deploy

- [ ] `GET /api/health` → `data.status: "ok"`; `GET /api/health/ready` → 200.
- [ ] `npm run db:verify` (run locally with the Neon URL in `.env`) → pending none, drift 0.
- [ ] Migration 5 is applied (`npm run migration:show`).
- [ ] Admin login works; `GET /api/admin/dashboard` → 200.
- [ ] Register buyer + farmer + transporter; verify farmer/transporter; publish a product; COD order to COMPLETED.
- [ ] Sandbox payment reaches `PAID` (IPN received — check `GET /api/admin/payments`).
- [ ] Image upload returns a Cloudinary URL.
- [ ] CORS: the frontend origin can call the API; another origin cannot.

## Rollback

- Code: redeploy the previous Render deploy (Render keeps history).
- Database: migrations 3 to 5 add a column, an enum value and integrity rules. `npm run migration:revert` undoes the last
  migration, but **never run it on a database with real data without a backup**; Neon supports branches/point-in-time
  restore depending on plan — create a branch before risky changes.

## Operations

- Logs: Render dashboard. Each error line includes the request id returned to the client.
- Free Render instances sleep; the first request after idle is slow. Correctness does not depend on timers.
- Rotate `JWT_SECRET` to force everyone to log in again (all tokens become invalid).
