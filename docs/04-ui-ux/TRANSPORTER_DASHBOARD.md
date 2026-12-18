# Transporter dashboard

Mobile first. Shared states: [UI_UX_BRIEF.md](UI_UX_BRIEF.md).

### Profile and availability

- **Route:** `/transporter` · **Who:** TRANSPORTER
- **Purpose:** Be ready for jobs
- **API:**
  - `GET /api/transporters/me`
  - `PATCH /api/transporters/me`
  - `PATCH /api/transporters/me/availability`
- **Components:** vehicle form, service districts multi-select, big AVAILABLE/UNAVAILABLE switch
- **Notes:** Show "Waiting for verification" until VERIFIED; jobs are hidden until then.
### Available jobs

- **Route:** `/transporter/jobs` · **Who:** TRANSPORTER
- **Purpose:** Pick work
- **API:**
  - `GET /api/transporters/me/available-jobs`
  - `POST /api/transporters/me/jobs/:orderId/claim`
- **Components:** job cards: pickup district → drop district, km, fare, weight/items, claim button
- **Notes:** 409 `JOB_ALREADY_TAKEN` → toast and refresh list.
### Active delivery

- **Route:** `/transporter/deliveries/:id` · **Who:** TRANSPORTER
- **Purpose:** Do the delivery
- **API:**
  - `GET /api/deliveries/:id`
  - `PATCH /api/deliveries/:id/status`
  - `PATCH /api/deliveries/:id/decline`
- **Components:** contact cards (tap to call), addresses, one large next-step button, Failed dialog with reason
- **Notes:** Decline only before pickup. FAILED requires a reason.
### History and earnings

- **Route:** `/transporter/earnings` · **Who:** TRANSPORTER
- **Purpose:** Income
- **API:**
  - `GET /api/transporters/me/deliveries`
  - `GET /api/transporters/me/earnings`
  - `GET /api/reports/me/deliveries`
- **Components:** earnings tiles, delivery list, period picker

