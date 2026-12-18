# Buyer and public interface

Shared loading/empty/error/success rules: [UI_UX_BRIEF.md](UI_UX_BRIEF.md).

## Public pages

### Marketplace (home)

- **Route:** `/` · **Who:** everyone
- **Purpose:** Find products
- **API:**
  - `GET /api/products?search=&categoryId=&district=&minPrice=&maxPrice=&inStock=&sort=&page=&limit=`
  - `GET /api/categories`
- **Components:** search bar, filter drawer, sort select, product card grid, pagination
- **Notes:** sort = newest | price_asc | price_desc | rating. Empty: "No products match — clear filters".
### Product details

- **Route:** `/products/:id` · **Who:** everyone
- **Purpose:** Decide and add to cart
- **API:**
  - `GET /api/products/:id`
  - `GET /api/products/:id/related`
  - `GET /api/products/:id/reviews/summary`
  - `GET /api/products/:id/reviews`
  - `GET /api/wishlist/:productId/status (buyer)`
  - `GET /api/deliveries/fare-estimate?productId=&addressId= (buyer)`
- **Components:** image gallery, price/unit, stock + minimum order, farmer card, rating summary, review list, quantity stepper, add to cart, wishlist toggle, report link
- **Notes:** A hidden/removed product returns 404 → "This product is no longer available".
### Compare

- **Route:** `/compare?ids=` · **Who:** everyone
- **Purpose:** Compare 2–4 products
- **API:**
  - `GET /api/products/compare?ids=a,b,c`
- **Components:** comparison table
- **Notes:** Items listed in `unavailable` are shown as "No longer available".
### Farmer public page

- **Route:** `/farmers/:farmerId` · **Who:** everyone
- **Purpose:** Trust and more products
- **API:**
  - `GET /api/farmers/:farmerId/public-profile`
  - `GET /api/farmers/:farmerId/products`
- **Components:** farm header (name, district, verified, rating), product grid
- **Notes:** No phone/email/address is provided by the API by design.
### Login / Register

- **Route:** `/login, /register` · **Who:** visitors
- **Purpose:** Access
- **API:**
  - `POST /api/auth/login`
  - `POST /api/auth/register`
- **Components:** form with role selector (Buyer, Farmer, Transporter)
- **Notes:** Phone format 01XXXXXXXXX. Password ≥8 with a letter and a digit.

## Buyer pages

### Cart

- **Route:** `/cart` · **Who:** BUYER
- **Purpose:** Review items and delivery cost
- **API:**
  - `GET /api/cart?addressId=`
  - `PATCH /api/cart/items/:itemId`
  - `DELETE /api/cart/items/:itemId`
  - `DELETE /api/cart`
  - `GET /api/buyers/me/addresses`
- **Components:** address selector, groups per farmer (items, subtotal, delivery fee, distance), totals box, checkout button
- **Notes:** If a group has `deliveryFee: null`, show `deliveryMessage` and disable checkout. Unavailable items show `unavailableReason`.
### Checkout

- **Route:** `/checkout` · **Who:** BUYER
- **Purpose:** Place orders
- **API:**
  - `POST /api/orders/checkout`
  - `POST /api/orders/buy-now`
- **Components:** address summary, payment method (Cash on delivery / Online), confirm button
- **Notes:** Online: redirect the browser to `payment.gatewayUrl`. 409 codes (`INSUFFICIENT_STOCK`, `FUEL_PRICE_UNAVAILABLE`, ...) → show message, go back to cart.
### Payment result

- **Route:** `/payment/result?group= or ?subscription= or ?status=` · **Who:** BUYER / FARMER
- **Purpose:** Show payment outcome
- **API:**
  - `GET /api/buyers/me/checkout-groups (find by groupNumber)`
  - `GET /api/checkout-groups/:id`
  - `POST /api/checkout-groups/:id/pay (retry)`
  - `GET /api/subscriptions/me (subscription purchases)`
- **Components:** status panel with polling (every 3 s, max ~1 min)
- **Notes:** `status=processing` means the server is still validating: keep polling. This page is opened by the backend redirect.
### My orders

- **Route:** `/account/orders` · **Who:** BUYER
- **Purpose:** Track orders
- **API:**
  - `GET /api/buyers/me/orders`
  - `GET /api/orders/:id`
  - `GET /api/orders/:id/timeline`
  - `GET /api/deliveries/:id`
  - `PATCH /api/orders/:id/cancel`
  - `PATCH /api/orders/:id/confirm-delivery`
- **Components:** order list with status badges, detail with timeline, delivery card, cancel/confirm buttons
- **Notes:** Show Cancel only for PENDING; Confirm only for DELIVERED. Show "Refund pending" for REFUND_PENDING.
### Reviews

- **Route:** `/account/reviews` · **Who:** BUYER
- **Purpose:** Review delivered items
- **API:**
  - `GET /api/buyers/me/reviewable-items`
  - `GET /api/buyers/me/reviews`
  - `POST /api/reviews`
  - `PATCH /api/reviews/:id`
  - `DELETE /api/reviews/:id`
- **Components:** star input (1–5), comment, list

### Wishlist

- **Route:** `/account/wishlist` · **Who:** BUYER
- **Purpose:** Saved products
- **API:**
  - `GET /api/wishlist`
  - `POST /api/wishlist/:productId`
  - `DELETE /api/wishlist/:productId`
- **Components:** product cards with remove

### Profile and addresses

- **Route:** `/account/profile` · **Who:** BUYER
- **Purpose:** Manage details
- **API:**
  - `GET /api/buyers/me`
  - `PATCH /api/buyers/me`
  - `GET /api/buyers/me/addresses`
  - `POST /api/buyers/me/addresses`
  - `PATCH /api/buyers/me/addresses/:id`
  - `DELETE /api/buyers/me/addresses/:id`
  - `PATCH /api/auth/password`
- **Components:** profile form (buyer type), address list + form (division/district select)
- **Notes:** A district must belong to the selected division (server checks).
### My product reports

- **Route:** `/account/reports` · **Who:** BUYER
- **Purpose:** Follow reports
- **API:**
  - `POST /api/products/:productId/reports`
  - `GET /api/buyers/me/product-reports`
- **Components:** report dialog (reason select + text), list with status

### Purchases report

- **Route:** `/account/purchases` · **Who:** BUYER
- **Purpose:** Spending overview
- **API:**
  - `GET /api/reports/me/purchases`
- **Components:** period picker, table

