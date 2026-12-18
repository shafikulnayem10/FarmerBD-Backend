# API endpoint inventory

Generated from `docs/openapi.json` by `npm run docs:api` - do not edit by hand.
165 operations. Base URL `http://localhost:3000` locally. **Bold** body fields are required.
Live, interactive version: `/api/docs` (Swagger UI) when the server runs.

| Group | Operations |
|---|---|
| admin: analytics | 1 |
| admin: categories | 4 |
| admin: dashboard | 1 |
| admin: deliveries | 2 |
| admin: delivery-settings | 2 |
| admin: farmers | 2 |
| admin: fuel-prices | 2 |
| admin: orders | 5 |
| admin: payments | 5 |
| admin: product-reports | 3 |
| admin: products | 3 |
| admin: reports | 9 |
| admin: reviews | 2 |
| admin: subscription-plans | 3 |
| admin: subscriptions | 3 |
| admin: transporters | 3 |
| admin: users | 2 |
| analytics | 9 |
| auth | 5 |
| buyers | 11 |
| cart | 5 |
| categories | 1 |
| chat | 5 |
| checkout-groups | 2 |
| deliveries | 4 |
| farmers | 8 |
| fuel-prices | 1 |
| health | 2 |
| notifications | 4 |
| orders | 9 |
| payments (gateway callbacks) | 7 |
| products | 16 |
| reports | 5 |
| reviews | 3 |
| root | 1 |
| subscriptions | 4 |
| transporters | 7 |
| wishlist | 4 |

## admin: analytics

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/analytics/platform` | ADMIN |  | from, to |

## admin: categories

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/categories` | ADMIN |  |  |
| POST | `/api/admin/categories` | ADMIN | **name** |  |
| DELETE | `/api/admin/categories/:id` | ADMIN |  |  |
| PATCH | `/api/admin/categories/:id` | ADMIN | name, isActive |  |

## admin: dashboard

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/dashboard` | ADMIN |  |  |

## admin: deliveries

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/deliveries` | ADMIN |  | page, limit, transporterId, orderId, status |
| PATCH | `/api/admin/deliveries/:id/cancel` | ADMIN | **reason** |  |

## admin: delivery-settings

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/delivery-settings` | ADMIN |  |  |
| PATCH | `/api/admin/delivery-settings` | ADMIN | mileageKmPerLiter, operatingFactor, baseFare, minFare, roadDistanceFactor |  |

## admin: farmers

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/farmers` | ADMIN |  | page, limit, verificationStatus, district |
| PATCH | `/api/admin/farmers/:id/verification` | ADMIN | **status**, reason |  |

## admin: fuel-prices

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/fuel-prices` | ADMIN |  | page, limit, fuelType |
| POST | `/api/admin/fuel-prices` | ADMIN | **fuelType**, **pricePerLiter**, **effectiveFrom** |  |

## admin: orders

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/orders` | ADMIN |  | page, limit, status, from, to, farmerId, buyerId, district, paymentStatus |
| GET | `/api/admin/orders/:id` | ADMIN |  |  |
| PATCH | `/api/admin/orders/:id/assign-transporter` | ADMIN | **transporterId** |  |
| PATCH | `/api/admin/orders/:id/cancel` | ADMIN | **reason** |  |
| POST | `/api/admin/orders/:id/refund` | ADMIN | **refundRef** |  |

## admin: payments

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/payments` | ADMIN |  | status, purpose, attention, page, limit |
| GET | `/api/admin/payments/:id` | ADMIN |  |  |
| POST | `/api/admin/payments/:id/mark-refunded` | ADMIN | **refundRef** |  |
| POST | `/api/admin/payments/:id/reject-hold` | ADMIN | **reason** |  |
| POST | `/api/admin/payments/:id/release` | ADMIN | note |  |

## admin: product-reports

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/product-reports` | ADMIN |  | page, limit, status, reason, productId |
| GET | `/api/admin/product-reports/:id` | ADMIN |  |  |
| PATCH | `/api/admin/product-reports/:id/status` | ADMIN | **status**, **adminNote**, action |  |

## admin: products

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/products` | ADMIN |  | page, limit, moderationStatus, status, farmerId, search |
| PATCH | `/api/admin/products/:id/moderation` | ADMIN | **moderationStatus**, **reason** |  |
| GET | `/api/admin/products/:id/stock-logs` | ADMIN |  | page, limit |

## admin: reports

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/reports/deliveries` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/district-supply` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/inventory` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/orders` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/payments` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/platform-revenue` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/sales` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/stock-adjustments` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |
| GET | `/api/admin/reports/subscriptions` | ADMIN |  | from, to, groupBy, preset, format, farmerId, buyerId, transporterId |

## admin: reviews

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/reviews` | ADMIN |  | page, limit, status, productId |
| PATCH | `/api/admin/reviews/:id/visibility` | ADMIN | **status**, **reason** |  |

## admin: subscription-plans

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/subscription-plans` | ADMIN |  |  |
| POST | `/api/admin/subscription-plans` | ADMIN | **code**, **name**, **tier**, **priceBdt**, durationDays, features |  |
| PATCH | `/api/admin/subscription-plans/:id` | ADMIN | name, priceBdt, durationDays, features, isActive |  |

## admin: subscriptions

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/subscriptions` | ADMIN |  | page, limit, status, farmerId |
| PATCH | `/api/admin/subscriptions/:id/revoke` | ADMIN | **reason** |  |
| POST | `/api/admin/subscriptions/grant` | ADMIN | **farmerId**, **days**, **reason** |  |

## admin: transporters

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/transporters` | ADMIN |  | page, limit, verificationStatus, district, availability |
| POST | `/api/admin/transporters` | ADMIN | **fullName**, **email**, **phone**, **password**, **vehicleType**, **vehicleNumber**, **capacityKg**, **licenseNumber**, **baseDistrict**, **serviceDistricts** |  |
| PATCH | `/api/admin/transporters/:id/verification` | ADMIN | **status**, reason |  |

## admin: users

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/admin/users` | ADMIN |  | page, limit, role, status, search |
| PATCH | `/api/admin/users/:id/status` | ADMIN | **status**, reason |  |

## analytics

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/analytics/me/demand` | FARMER (PREMIUM) |  | window |
| GET | `/api/analytics/me/inventory` | FARMER |  |  |
| GET | `/api/analytics/me/overview` | FARMER |  |  |
| GET | `/api/analytics/me/price-trends` | FARMER (PREMIUM) |  | categoryId, unit |
| GET | `/api/analytics/me/products` | FARMER (PREMIUM) |  | sort |
| GET | `/api/analytics/me/recommendations` | FARMER (PREMIUM) |  |  |
| GET | `/api/analytics/me/reviews` | FARMER |  |  |
| GET | `/api/analytics/me/sales` | FARMER (PREMIUM) |  | groupBy, from, to |
| GET | `/api/analytics/me/seasonality` | FARMER (PREMIUM) |  | categoryId |

## auth

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| POST | `/api/auth/login` | public (no token needed) | **email**, **password** |  |
| POST | `/api/auth/logout` | any logged-in user |  |  |
| GET | `/api/auth/me` | any logged-in user |  |  |
| PATCH | `/api/auth/password` | any logged-in user | **currentPassword**, **newPassword** |  |
| POST | `/api/auth/register` | public (no token needed) | **fullName**, **email**, **phone**, **password**, **role** |  |

## buyers

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/buyers/me` | BUYER |  |  |
| PATCH | `/api/buyers/me` | BUYER | buyerType, businessName, phone |  |
| GET | `/api/buyers/me/addresses` | BUYER |  |  |
| POST | `/api/buyers/me/addresses` | BUYER | **label**, **recipientName**, **phone**, **division**, **district**, **upazila**, **addressLine**, isDefault |  |
| DELETE | `/api/buyers/me/addresses/:id` | BUYER |  |  |
| PATCH | `/api/buyers/me/addresses/:id` | BUYER | label, recipientName, phone, division, district, upazila, addressLine, isDefault |  |
| GET | `/api/buyers/me/checkout-groups` | BUYER |  | page, limit |
| GET | `/api/buyers/me/orders` | BUYER |  | status, from, to, page, limit |
| GET | `/api/buyers/me/product-reports` | BUYER |  | page, limit |
| GET | `/api/buyers/me/reviewable-items` | BUYER |  | page, limit |
| GET | `/api/buyers/me/reviews` | BUYER |  | page, limit |

## cart

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| DELETE | `/api/cart` | BUYER |  |  |
| GET | `/api/cart` | BUYER |  |  |
| POST | `/api/cart/items` | BUYER | **productId**, **quantity** |  |
| DELETE | `/api/cart/items/:itemId` | BUYER |  |  |
| PATCH | `/api/cart/items/:itemId` | BUYER | **quantity** |  |

## categories

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/categories` | public (no token needed) |  |  |

## chat

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/chat/conversations` | any logged-in user |  | page, limit |
| POST | `/api/chat/conversations` | any logged-in user |  |  |
| DELETE | `/api/chat/conversations/:id` | any logged-in user |  |  |
| GET | `/api/chat/conversations/:id/messages` | any logged-in user |  | page, limit |
| POST | `/api/chat/conversations/:id/messages` | any logged-in user |  |  |

## checkout-groups

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/checkout-groups/:id` | BUYER |  |  |
| POST | `/api/checkout-groups/:id/pay` | BUYER |  |  |

## deliveries

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/deliveries/:id` | TRANSPORTER, ADMIN |  |  |
| PATCH | `/api/deliveries/:id/decline` | TRANSPORTER | reason |  |
| PATCH | `/api/deliveries/:id/status` | TRANSPORTER | **status**, reason |  |
| GET | `/api/deliveries/fare-estimate` | any logged-in user |  | from, to |

## farmers

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/farmers/:farmerId/products` | public (no token needed) |  | sort, page, limit |
| GET | `/api/farmers/:farmerId/public-profile` | public (no token needed) |  |  |
| GET | `/api/farmers/me` | FARMER |  |  |
| PATCH | `/api/farmers/me` | FARMER | farmName, division, district, upazila, addressLine, farmSizeAcres, primaryCrops, bio |  |
| GET | `/api/farmers/me/orders` | FARMER |  | status, from, to, page, limit |
| GET | `/api/farmers/me/products` | FARMER |  | status, search, page, limit |
| GET | `/api/farmers/me/products/:id` | FARMER |  |  |
| POST | `/api/farmers/me/profile-image` | FARMER |  |  |

## fuel-prices

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/fuel-prices/current` | public (no token needed) |  |  |

## health

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/health` | public (no token needed) |  |  |
| GET | `/api/health/ready` | public (no token needed) |  |  |

## notifications

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/notifications` | any logged-in user |  | page, limit |
| PATCH | `/api/notifications/:id/read` | any logged-in user |  |  |
| PATCH | `/api/notifications/read-all` | any logged-in user |  |  |
| GET | `/api/notifications/unread-count` | any logged-in user |  |  |

## orders

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/orders/:id` | any logged-in user |  |  |
| PATCH | `/api/orders/:id/accept` | FARMER |  |  |
| PATCH | `/api/orders/:id/cancel` | BUYER | **reason** |  |
| PATCH | `/api/orders/:id/confirm-delivery` | BUYER |  |  |
| PATCH | `/api/orders/:id/reject` | FARMER | **reason** |  |
| PATCH | `/api/orders/:id/status` | FARMER | **status** |  |
| GET | `/api/orders/:id/timeline` | any logged-in user |  |  |
| POST | `/api/orders/buy-now` | BUYER | **addressId**, paymentMethod, note, **productId**, **quantity** |  |
| POST | `/api/orders/checkout` | BUYER | **addressId**, paymentMethod, note |  |

## payments (gateway callbacks)

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| POST | `/api/payments/sslcommerz/cancel` | public (no token needed) |  |  |
| POST | `/api/payments/sslcommerz/fail` | public (no token needed) |  |  |
| POST | `/api/payments/sslcommerz/ipn` | public (no token needed) |  |  |
| POST | `/api/payments/sslcommerz/success` | public (no token needed) |  |  |
| GET | `/api/payments/stripe/cancel` | public (no token needed) |  |  |
| GET | `/api/payments/stripe/return` | public (no token needed) |  |  |
| POST | `/api/payments/stripe/webhook` | public (no token needed) |  |  |

## products

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/products` | public (no token needed) |  | search, categoryId, minPrice, maxPrice, district, inStock, sort, page, limit |
| POST | `/api/products` | FARMER | **name**, description, **categoryId**, **unit**, **pricePerUnit**, **availableQuantity**, minOrderQuantity, lowStockThreshold, harvestDate, availableFrom |  |
| DELETE | `/api/products/:id` | FARMER |  |  |
| GET | `/api/products/:id` | public (no token needed) |  |  |
| PATCH | `/api/products/:id` | FARMER | name, description, categoryId, unit, pricePerUnit, minOrderQuantity, lowStockThreshold, harvestDate, availableFrom |  |
| GET | `/api/products/:id/related` | public (no token needed) |  | limit |
| GET | `/api/products/:id/reviews` | public (no token needed) |  | page, limit, rating |
| GET | `/api/products/:id/reviews/summary` | public (no token needed) |  |  |
| PATCH | `/api/products/:id/stock` | FARMER | **availableQuantity** |  |
| GET | `/api/products/:productId/images` | FARMER |  |  |
| POST | `/api/products/:productId/images` | FARMER |  |  |
| DELETE | `/api/products/:productId/images/:imageId` | FARMER |  |  |
| PATCH | `/api/products/:productId/images/:imageId/primary` | FARMER |  |  |
| POST | `/api/products/:productId/reports` | BUYER | **reason**, description |  |
| PATCH | `/api/products/:productID/status` | FARMER | **status** |  |
| GET | `/api/products/compare` | public (no token needed) |  | ids |

## reports

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/reports/me/deliveries` | TRANSPORTER |  | from, to, groupBy, preset, format |
| GET | `/api/reports/me/inventory` | FARMER |  | from, to, groupBy, preset, format |
| GET | `/api/reports/me/purchases` | BUYER |  | from, to, groupBy, preset, format |
| GET | `/api/reports/me/sales` | FARMER |  | from, to, groupBy, preset, format |
| GET | `/api/reports/me/stock-adjustments` | FARMER |  | from, to, groupBy, preset, format |

## reviews

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| POST | `/api/reviews` | BUYER | **orderItemId**, **rating**, comment |  |
| DELETE | `/api/reviews/:id` | BUYER |  |  |
| PATCH | `/api/reviews/:id` | BUYER | rating, comment |  |

## root

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api` | public (no token needed) |  |  |

## subscriptions

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| POST | `/api/subscriptions` | FARMER | **planId** |  |
| GET | `/api/subscriptions/me` | FARMER |  |  |
| GET | `/api/subscriptions/me/history` | FARMER |  | page, limit |
| GET | `/api/subscriptions/plans` | public (no token needed) |  |  |

## transporters

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/transporters/me` | TRANSPORTER |  |  |
| PATCH | `/api/transporters/me` | TRANSPORTER | vehicleType, vehicleNumber, capacityKg, licenseNumber, baseDistrict, serviceDistricts |  |
| PATCH | `/api/transporters/me/availability` | TRANSPORTER | **availability** |  |
| GET | `/api/transporters/me/available-jobs` | TRANSPORTER |  | page, limit |
| GET | `/api/transporters/me/deliveries` | TRANSPORTER |  | page, limit, status |
| GET | `/api/transporters/me/earnings` | TRANSPORTER |  | from, to |
| POST | `/api/transporters/me/jobs/:orderId/claim` | TRANSPORTER |  |  |

## wishlist

| Method | Path | Access | Body fields | Query parameters |
|---|---|---|---|---|
| GET | `/api/wishlist` | BUYER |  | page, limit |
| DELETE | `/api/wishlist/:productId` | BUYER |  |  |
| POST | `/api/wishlist/:productId` | BUYER |  |  |
| GET | `/api/wishlist/:productId/status` | BUYER |  |  |
