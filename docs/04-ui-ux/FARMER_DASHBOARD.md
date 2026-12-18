# Farmer dashboard

Shared states: [UI_UX_BRIEF.md](UI_UX_BRIEF.md). Premium pages must handle 403 `PREMIUM_REQUIRED` with the upgrade card.

### Overview

- **Route:** `/farmer` · **Who:** FARMER
- **Purpose:** Today at a glance
- **API:**
  - `GET /api/analytics/me/overview`
  - `GET /api/farmers/me/orders?status=PENDING`
  - `GET /api/subscriptions/me`
  - `GET /api/notifications/unread-count`
- **Components:** stat tiles, pending orders list, verification banner, plan badge
- **Notes:** Show "Waiting for admin verification — your products are not public yet" until VERIFIED.
### Profile

- **Route:** `/farmer/profile` · **Who:** FARMER
- **Purpose:** Farm details
- **API:**
  - `GET /api/farmers/me`
  - `PATCH /api/farmers/me`
  - `POST /api/farmers/me/profile-image`
- **Components:** form, image uploader

### Products

- **Route:** `/farmer/products` · **Who:** FARMER
- **Purpose:** Manage listings
- **API:**
  - `GET /api/farmers/me/products?status=&search=`
  - `POST /api/products`
  - `PATCH /api/products/:id`
  - `PATCH /api/products/:productID/status`
  - `DELETE /api/products/:id`
  - `GET /api/categories`
- **Components:** table/cards with status, create/edit form (unit, price, quantity, minimum order, harvest date)
- **Notes:** New products start as DRAFT; publish with status ACTIVE. Products blocked by admin show the moderation reason.
### Product images

- **Route:** `/farmer/products/:id/images` · **Who:** FARMER
- **Purpose:** Photos
- **API:**
  - `GET /api/products/:productId/images`
  - `POST /api/products/:productId/images (multipart field image)`
  - `PATCH /api/products/:productId/images/:imageId/primary`
  - `DELETE /api/products/:productId/images/:imageId`
- **Components:** uploader (max 5, ≤2 MB), primary star
- **Notes:** 503 `STORAGE_NOT_CONFIGURED` → "Image upload is not available right now".
### Stock

- **Route:** `/farmer/products/:id/stock` · **Who:** FARMER
- **Purpose:** Adjust stock
- **API:**
  - `PATCH /api/products/:id/stock`
  - `GET /api/reports/me/stock-adjustments`
- **Components:** adjust form (reason), history table

### Orders

- **Route:** `/farmer/orders` · **Who:** FARMER
- **Purpose:** Fulfil orders
- **API:**
  - `GET /api/farmers/me/orders`
  - `GET /api/orders/:id`
  - `PATCH /api/orders/:id/accept`
  - `PATCH /api/orders/:id/reject`
  - `PATCH /api/orders/:id/status`
- **Components:** tabs by status, order card, action buttons for the next allowed step only
- **Notes:** Reject needs a reason. Buyer contact is shown in order details for the farmer.
### Analytics (FREE)

- **Route:** `/farmer/analytics` · **Who:** FARMER
- **Purpose:** Basic insight
- **API:**
  - `GET /api/analytics/me/overview`
  - `GET /api/analytics/me/inventory`
  - `GET /api/analytics/me/reviews`
- **Components:** tiles, low-stock list, rating summary

### Analytics (PREMIUM)

- **Route:** `/farmer/analytics/premium` · **Who:** FARMER (Premium)
- **Purpose:** Business intelligence
- **API:**
  - `GET /api/analytics/me/sales`
  - `GET /api/analytics/me/products`
  - `GET /api/analytics/me/demand`
  - `GET /api/analytics/me/price-trends`
  - `GET /api/analytics/me/seasonality`
  - `GET /api/analytics/me/recommendations`
- **Components:** line/bar charts, ranked tables, recommendation cards with the rule that triggered them
- **Notes:** Label every chart "Based on your FarmerBD sales"; hide benchmark sections when the API says data is insufficient.
### Subscription

- **Route:** `/farmer/subscription` · **Who:** FARMER
- **Purpose:** Upgrade
- **API:**
  - `GET /api/subscriptions/plans`
  - `GET /api/subscriptions/me`
  - `GET /api/subscriptions/me/history`
  - `POST /api/subscriptions`
- **Components:** plan cards, current plan, history
- **Notes:** After POST redirect to `payment.gatewayUrl`.
### Reports

- **Route:** `/farmer/reports` · **Who:** FARMER
- **Purpose:** Exports
- **API:**
  - `GET /api/reports/me/sales`
  - `GET /api/reports/me/inventory`
  - `GET /api/reports/me/stock-adjustments`
- **Components:** period picker (presets), table, CSV button
- **Notes:** CSV (`format=csv`) is Premium-only; 30 reports/hour, 5 CSV/hour.
