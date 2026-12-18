# Frontend implementation plan

**Status: not started.** This is a plan only. Contract: [../FRONTEND_HANDOFF.md](../FRONTEND_HANDOFF.md);
pages and states: [../04-ui-ux/](../04-ui-ux/UI_UX_BRIEF.md).

## Recommended stack

React 19 + Vite + TypeScript, React Router, TanStack Query (server state, polling), React Hook Form + Zod
(forms; mirror server rules), a small component library or Tailwind CSS, Recharts for charts, `openapi-typescript`
to generate types from `docs/openapi.json`. Any equivalent stack works; the API does not depend on it.

## Milestones

| # | Milestone | Pages | Done when |
|---|---|---|---|
| M1 | Foundation | API client, auth, layouts, route guards, design tokens, error/empty/loading components | Login/logout for all roles; 401/403 handled |
| M2 | Public catalog | Marketplace, product, farmer page, compare | Filters, sort, pagination work against the API |
| M3 | Buyer purchase (COD) | Addresses, cart, checkout, orders, timeline | A COD order goes PENDING → COMPLETED with other roles acting via M4/M6 |
| M4 | Farmer operations | Profile, products, images, stock, orders | Farmer can list, publish and fulfil |
| M5 | Admin essentials | Verification, fuel price, delivery settings, categories | A fresh database can be made usable from the UI |
| M6 | Transporter | Profile, availability, jobs, active delivery, earnings | Claim and deliver from a phone-sized screen |
| M7 | Online payments + Premium | Payment result page, subscription page | Sandbox payment and Premium purchase reach a final state (after credentials exist) |
| M8 | Engagement | Reviews, wishlist, product reports, notifications | |
| M9 | Insights | Farmer analytics (FREE/PREMIUM), reports + CSV, admin analytics | Upgrade card shown for FREE farmers |
| M10 | Admin complete + chat | Moderation, payments, refunds, users, plans, reports, assistant | |

## Quality gates per milestone

- Type check and lint clean; component tests for forms and status logic; one Playwright happy path per milestone.
- Mobile 360 px check for buyer/farmer/transporter pages; keyboard navigation; WCAG AA contrast.
- No price or fee is calculated in the browser.
