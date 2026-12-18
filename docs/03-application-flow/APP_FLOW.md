# Application flow

End-to-end view of how the four roles work together. Mermaid source: `docs/diagrams/APPLICATION_FLOW.mmd`.

```mermaid
flowchart TD
  V[Visitor] -->|browse| CAT["Catalog / product / farmer page"]
  V -->|register| ROLE{Role}
  ROLE -->|FARMER| F1[Complete farm profile] --> F2[Admin verifies] --> F3[Create + publish products]
  ROLE -->|BUYER| B1[Add address] --> B2["Cart: fee quoted per farmer"] --> B3{Pay}
  ROLE -->|TRANSPORTER| T1[Vehicle profile] --> T2[Admin verifies] --> T3[Set AVAILABLE]
  B3 -->|COD| O1[Orders PENDING]
  B3 -->|Stripe| P1[Gateway] -->|validated| O1
  O1 --> FA[Farmer accepts → preparing → ready]
  FA --> J[Job visible to transporters in district]
  T3 --> J
  J --> CL[Transporter claims or admin assigns] --> D1[Picked up → in transit → delivered]
  D1 --> C[Buyer confirms or 72 h] --> R[Buyer reviews]
  F3 --> AN[Farmer analytics; Premium unlocks more]
  AN -->|upgrade| SUB[Subscription payment via Stripe]
```

## Flow documents

| Flow | Document |
|---|---|
| Register, login, logout, password, suspension | [AUTHENTICATION_FLOW.md](AUTHENTICATION_FLOW.md) |
| Browse, cart, checkout, track, review | [BUYER_FLOW.md](BUYER_FLOW.md) |
| Profile, products, orders, analytics, Premium | [FARMER_FLOW.md](FARMER_FLOW.md) |
| Jobs, claim, delivery, earnings | [TRANSPORTER_FLOW.md](TRANSPORTER_FLOW.md) |
| Verification, moderation, settings, refunds | [ADMIN_FLOW.md](ADMIN_FLOW.md) |
| Order + delivery state machines | [ORDER_AND_DELIVERY_FLOW.md](ORDER_AND_DELIVERY_FLOW.md) |
| Stripe checkout and subscription payments | [PAYMENT_AND_SUBSCRIPTION_FLOW.md](PAYMENT_AND_SUBSCRIPTION_FLOW.md) |

Access rules for every request: `docs/diagrams/ROLE_PERMISSION_FLOW.mmd`

```mermaid
flowchart LR
  REQ[Request] --> PUB{Public route?}
  PUB -- yes --> H[Handler]
  PUB -- no --> JWT{Valid JWT?<br/>signature, expiry}
  JWT -- no --> E401[401]
  JWT -- yes --> U{User exists, ACTIVE,<br/>token version matches?}
  U -- "no (version)" --> E401
  U -- "suspended" --> E403[403]
  U -- yes --> RG{Role allowed?<br/>@Roles}
  RG -- no --> E403
  RG -- yes --> PG{Premium route?}
  PG -- "yes, FREE farmer" --> E403P["403 PREMIUM_REQUIRED + upgradeUrl"]
  PG -- "no / premium" --> OWN{"Owns the resource?<br/>checked in the service query"}
  OWN -- no --> E404[404]
  OWN -- yes --> H
```
