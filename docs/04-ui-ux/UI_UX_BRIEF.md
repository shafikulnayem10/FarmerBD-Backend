# UI/UX brief

Status: **design brief for the frontend team. No frontend code exists yet.**
Backend contract: [../FRONTEND_HANDOFF.md](../FRONTEND_HANDOFF.md).

## Audience and context

| Role | Typical device | Needs |
|---|---|---|
| Buyer | Mobile first (Android, 360–414 px), slow 3G/4G | Fast browse, clear prices incl. delivery, trust signals |
| Farmer | Low-to-mid Android phone, low data | Big buttons, simple forms, order alerts, numbers that are easy to read |
| Transporter | Phone, used outdoors while driving/at pickup | One-tap status updates, call/navigate details, large touch targets |
| Admin | Laptop/desktop | Dense tables, filters, bulk review, audit clarity |

## Principles

1. **Clarity of money.** Always show goods subtotal, delivery fee and total separately, in ৳ with 2 decimals. Never compute prices in the browser — show what the API returns.
2. **Trust.** Show "Verified farmer" badges, verified-purchase reviews, farm district.
3. **Mobile first, light pages.** Use Cloudinary thumbnail URLs returned by the API; lazy-load images.
4. **Honest states.** If the fee cannot be quoted (`deliveryErrorCode`), say why and block checkout instead of guessing.
5. **Bilingual-ready.** Text in a translation file from day one (English now, Bangla later); numbers and dates formatted with `Intl` (`en-BD`/`bn-BD`), time zone Asia/Dhaka.
6. **Accessible.** WCAG 2.1 AA contrast, labels on all inputs, keyboard navigation, focus states, no colour-only status.

## Information architecture

```mermaid
flowchart TD
  Home["Home / Marketplace"] --> Product["Product details"]
  Home --> Farmer["Farmer public page"]
  Home --> Login["Login / Register"]
  Login --> BuyerArea["Buyer: cart, orders, wishlist, reviews, addresses"]
  Login --> FarmerArea["Farmer dashboard: products, orders, analytics, subscription, reports"]
  Login --> TransArea["Transporter dashboard: jobs, active delivery, history, earnings"]
  Login --> AdminArea["Admin console: verification, moderation, orders, payments, settings, reports"]
  BuyerArea & FarmerArea & TransArea & AdminArea --> Common["Notifications, assistant chat, profile, password"]
```

## Page lists

- Buyer and public pages: [BUYER_INTERFACE.md](BUYER_INTERFACE.md)
- Farmer: [FARMER_DASHBOARD.md](FARMER_DASHBOARD.md)
- Transporter: [TRANSPORTER_DASHBOARD.md](TRANSPORTER_DASHBOARD.md)
- Admin: [ADMIN_DASHBOARD.md](ADMIN_DASHBOARD.md)
- Visual system: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) · Breakpoints: [RESPONSIVE_DESIGN.md](RESPONSIVE_DESIGN.md)

## Shared states

Every data page handles four states:

| State | What to show |
|---|---|
| Loading | Skeleton of the final layout (cards/rows), never a blank page; disable submit buttons while sending |
| Empty | Short message + the next action (e.g. "No products yet — Add your first product") |
| Error | The server `message`; for 400 show `details[].errors` next to each field; keep the user's input; offer Retry |
| Success | Toast for actions; updated data in place (refetch the list or the item) |

## Shared behaviour

- **401** → clear token, go to login with a "Session ended" note, return to the page after login.
- **403 `PREMIUM_REQUIRED`** → show the upgrade card linking to `upgradeUrl` (subscription page). Other 403 → "You don't have access".
- **404** → not-found page (also used for other users' records).
- **409** → show `message` (business rule, e.g. stock changed, job already taken) and refetch.
- **429** → "Too many attempts, try again in a minute".
- **5xx / network** → generic error with Retry and the `requestId` in small text for support.
