# Admin console

Desktop first, dense tables. All lists are paginated (max 50) and filterable. Every action asks for confirmation and, where the API needs it, a reason.

### Dashboard

- **Route:** `/admin` · **Who:** ADMIN
- **Purpose:** Platform health
- **API:**
  - `GET /api/admin/dashboard`
  - `GET /api/admin/analytics/platform`
  - `GET /api/admin/payments?attention=true`
- **Components:** stat tiles, attention queue (on-hold payments, refunds, reports, failed deliveries)
- **Notes:** Revenue tile must say "Subscriptions only".
### Users

- **Route:** `/admin/users` · **Who:** ADMIN
- **Purpose:** Manage accounts
- **API:**
  - `GET /api/admin/users?role=&status=`
  - `PATCH /api/admin/users/:id/status`
- **Components:** table, suspend/reactivate with reason

### Verification

- **Route:** `/admin/verification` · **Who:** ADMIN
- **Purpose:** Approve sellers and drivers
- **API:**
  - `GET /api/admin/farmers`
  - `PATCH /api/admin/farmers/:id/verification`
  - `GET /api/admin/transporters`
  - `POST /api/admin/transporters`
  - `PATCH /api/admin/transporters/:id/verification`
- **Components:** two tabs, detail drawer, approve/reject with note

### Products and moderation

- **Route:** `/admin/products` · **Who:** ADMIN
- **Purpose:** Keep listings safe
- **API:**
  - `GET /api/admin/products`
  - `PATCH /api/admin/products/:id/moderation`
  - `GET /api/admin/products/:id/stock-logs`
  - `GET /api/admin/product-reports`
  - `GET /api/admin/product-reports/:id`
  - `PATCH /api/admin/product-reports/:id/status`
- **Components:** products table, reports queue, moderation dialog

### Reviews

- **Route:** `/admin/reviews` · **Who:** ADMIN
- **Purpose:** Moderate reviews
- **API:**
  - `GET /api/admin/reviews`
  - `PATCH /api/admin/reviews/:id/visibility`
- **Components:** table, hide/show with reason

### Orders and deliveries

- **Route:** `/admin/orders` · **Who:** ADMIN
- **Purpose:** Resolve problems
- **API:**
  - `GET /api/admin/orders`
  - `GET /api/admin/orders/:id`
  - `PATCH /api/admin/orders/:id/assign-transporter`
  - `PATCH /api/admin/orders/:id/cancel`
  - `POST /api/admin/orders/:id/refund`
  - `GET /api/admin/deliveries`
  - `PATCH /api/admin/deliveries/:id/cancel`
- **Components:** filters (status, payment status, district, dates), detail with timeline, assign dialog (transporter search), refund record form
- **Notes:** Refund record needs the gateway refund reference (Stripe `re_...`).
### Payments

- **Route:** `/admin/payments` · **Who:** ADMIN
- **Purpose:** Monitor money
- **API:**
  - `GET /api/admin/payments`
  - `GET /api/admin/payments/:id`
  - `POST /api/admin/payments/:id/release`
  - `POST /api/admin/payments/:id/reject-hold`
  - `POST /api/admin/payments/:id/mark-refunded`
- **Components:** table with attention filter, detail with gateway fields

### Settings

- **Route:** `/admin/settings` · **Who:** ADMIN
- **Purpose:** Configure
- **API:**
  - `GET /api/admin/categories`
  - `POST /api/admin/categories`
  - `PATCH /api/admin/categories/:id`
  - `DELETE /api/admin/categories/:id`
  - `GET /api/admin/fuel-prices`
  - `POST /api/admin/fuel-prices`
  - `GET /api/admin/delivery-settings`
  - `PATCH /api/admin/delivery-settings`
  - `GET /api/admin/subscription-plans`
  - `POST /api/admin/subscription-plans`
  - `PATCH /api/admin/subscription-plans/:id`
- **Components:** tabs: categories, fuel price history, delivery formula (with preview of an example fee), plans
- **Notes:** Delivery fees stay null until a diesel price exists — highlight this on first setup.
### Subscriptions

- **Route:** `/admin/subscriptions` · **Who:** ADMIN
- **Purpose:** Manage premium
- **API:**
  - `GET /api/admin/subscriptions`
  - `POST /api/admin/subscriptions/grant`
  - `PATCH /api/admin/subscriptions/:id/revoke`
- **Components:** table, grant dialog

### Reports

- **Route:** `/admin/reports` · **Who:** ADMIN
- **Purpose:** Exports
- **API:**
  - `GET /api/admin/reports/sales`
  - `GET /api/admin/reports/orders`
  - `GET /api/admin/reports/inventory`
  - `GET /api/admin/reports/stock-adjustments`
  - `GET /api/admin/reports/deliveries`
  - `GET /api/admin/reports/district-supply`
  - `GET /api/admin/reports/platform-revenue`
  - `GET /api/admin/reports/subscriptions`
  - `GET /api/admin/reports/payments`
- **Components:** report selector, period presets, table, CSV

