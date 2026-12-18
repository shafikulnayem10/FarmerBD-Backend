# Authentication flow

```mermaid
sequenceDiagram
  participant U as User
  participant API
  participant DB
  U->>API: POST /api/auth/register {fullName, email, phone, password, role}
  API->>DB: unique email/phone, bcrypt hash, create user (+ empty role profile)
  API-->>U: 201 {accessToken, user}
  U->>API: POST /api/auth/login {email, password}
  API->>DB: load user (password hash, status, tokenVersion)
  alt wrong email or password
    API-->>U: 401 "Invalid email or password" (same for both)
  else suspended
    API-->>U: 403
  else ok
    API-->>U: 200 {accessToken (sub, role, tv), user}
  end
  U->>API: any private request + Authorization: Bearer
  API->>DB: user still ACTIVE and tv == token_version?
  API-->>U: 200 / 401 (ended session) / 403 (suspended or wrong role)
  U->>API: POST /api/auth/logout
  API->>DB: token_version + 1  (every existing token now 401)
  U->>API: PATCH /api/auth/password {currentPassword, newPassword}
  API->>DB: verify, hash, token_version + 1
  API-->>U: 200 {message, accessToken} (new token for this device)
```

| Step | Endpoint | Notes |
|---|---|---|
| Register | `POST /api/auth/register` | role FARMER, BUYER or TRANSPORTER; phone `01XXXXXXXXX` (or +880); 10/min |
| Login | `POST /api/auth/login` | 5/min |
| Current user | `GET /api/auth/me` | id, fullName, email, phone, role, status, createdAt, updatedAt |
| Logout | `POST /api/auth/logout` | ends all sessions |
| Change password | `PATCH /api/auth/password` | 5/min; returns a fresh token |

Frontend handling: store the token in memory (or sessionStorage); on any 401 clear it and go to login; on 403 with
`code: PREMIUM_REQUIRED` show the upgrade screen at `upgradeUrl`.
Not available: refresh tokens, email verification, password reset by email (no mail provider).
