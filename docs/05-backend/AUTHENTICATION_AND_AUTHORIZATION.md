# Authentication and authorization

Flow diagram: [../03-application-flow/AUTHENTICATION_FLOW.md](../03-application-flow/AUTHENTICATION_FLOW.md).
Role matrix: [../01-product/USER_ROLES_AND_PERMISSIONS.md](../01-product/USER_ROLES_AND_PERMISSIONS.md).
Security detail: [../02-technical/SECURITY_ARCHITECTURE.md](../02-technical/SECURITY_ARCHITECTURE.md).

## Token

```
Authorization: Bearer <accessToken>
payload: { sub: <userId>, email, role, tv: <tokenVersion>, iat, exp }
```

- HS256, secret `JWT_SECRET`, lifetime `JWT_EXPIRES_IN` seconds (default 3600).
- The frontend must not trust `role` from the token for security; use `GET /api/auth/me`. (The server never trusts it either.)

## Guards

| Decorator / guard | Effect | Failure |
|---|---|---|
| none | public route | — |
| `JwtGuard` | valid signature, not expired, user exists, ACTIVE, `tv` matches | 401 (403 when suspended) |
| `@Roles(...)` + `RolesGuard` | role in list | 403 |
| `@RequiresPremium()` + `PremiumGuard` | farmer has an active PREMIUM period (date-based) | 403 `PREMIUM_REQUIRED` + `upgradeUrl` |
| Service ownership | record belongs to the user | 404 |

## Session endings

| Event | Result |
|---|---|
| `POST /api/auth/logout` | `token_version + 1` → every token of that user → 401 |
| `PATCH /api/auth/password` | `token_version + 1`, response contains a new `accessToken` for the current device |
| Admin suspends user | next request → 403 |
| Token expires | 401 → log in again (no refresh tokens) |

## First admin

Created at startup only when no ADMIN exists, from `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PHONE`, `ADMIN_PASSWORD`.
More transporters can be created by an admin (`POST /api/admin/transporters`). Admins cannot be registered through the API.
