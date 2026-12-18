# User roles and permissions

Exactly four roles. Role checks run on the server for every request (`JwtGuard` + `RolesGuard`, plus `PremiumGuard`
for premium features). Ownership is checked inside services: a user can only see and change their own records; other
users' ids answer **404** (not 403) so ids cannot be probed.
The complete, generated access list per endpoint is in [../05-backend/API_ENDPOINT_INVENTORY.md](../05-backend/API_ENDPOINT_INVENTORY.md).
Automated proof: `test/security.e2e-spec.ts` calls every role-restricted route with every other role (>300 checks).

## Capability matrix

| Capability | Public | BUYER | FARMER | TRANSPORTER | ADMIN |
|---|---|---|---|---|---|
| Register | ✓ (not ADMIN) | | | | first admin is created from env at boot |
| Browse catalog, product, farmer public profile, reviews | ✓ | ✓ | ✓ | ✓ | ✓ |
| Cart, checkout, buy now, pay | | ✓ | | | |
| Wishlist, product reports, reviews | | ✓ | | | |
| Own orders: view, cancel (PENDING), confirm delivery | | ✓ | | | |
| Own products, images, stock | | | ✓ | | |
| Own incoming orders: accept, reject, preparing, ready | | | ✓ | | |
| Analytics (FREE part) | | | ✓ | | |
| Analytics (PREMIUM part), farmer CSV reports | | | ✓ Premium | | |
| Subscription purchase and history | | | ✓ | | |
| Delivery jobs: view available, claim, update, decline, earnings | | | | ✓ (verified + AVAILABLE) | |
| Order details | | own | own | assigned | all |
| Verify farmers/transporters, suspend users | | | | | ✓ |
| Moderate products and reviews, handle product reports | | | | | ✓ |
| Categories, fuel prices, delivery settings, plans | | | | | ✓ |
| Assign transporters, cancel orders/deliveries, record refunds | | | | | ✓ |
| Payments monitoring, release / reject on-hold payments | | | | | ✓ |
| Platform analytics and all reports | | | | | ✓ |
| Chat assistant | | ✓ | ✓ | ✓ | ✓ |
| Notifications | | own | own | own | own |

## Account states

| State | Effect |
|---|---|
| ACTIVE | Normal |
| SUSPENDED (admin, reason required) | Login → 403; existing tokens → 403 immediately; a suspended farmer's products disappear from the catalog |
| Farmer PENDING / REJECTED verification | Can manage products, but nothing is public until VERIFIED |
| Transporter not VERIFIED or UNAVAILABLE | Cannot see or claim jobs |

## Sessions

- JWT access token (`Authorization: Bearer`), lifetime `JWT_EXPIRES_IN` (default 3600 s). No refresh token: log in again.
- `POST /api/auth/logout` ends **all** sessions of the user. A password change ends all other sessions and returns a new token.
- The role is always read from the database, never trusted from the token.
