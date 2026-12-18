# Design system

A proposal for the frontend team; adjust freely, but keep the tokens in one place.

## Colour tokens

| Token | Value | Use |
|---|---|---|
| `--color-primary` | `#2E7D32` (green 800) | Primary buttons, links, active nav |
| `--color-primary-soft` | `#E8F5E9` | Selected rows, badges |
| `--color-accent` | `#F9A825` (amber 800) | Premium, highlights |
| `--color-danger` | `#C62828` | Errors, destructive buttons |
| `--color-warning` | `#EF6C00` | Pending refunds, low stock |
| `--color-info` | `#1565C0` | In transit, info notes |
| `--color-text` | `#1B1F1D` | Body text |
| `--color-muted` | `#5F6B65` | Secondary text (≥4.5:1 on white) |
| `--color-border` | `#D7DED9` | Dividers, inputs |
| `--color-bg` | `#FAFBF9` | Page background |

## Status colours (never colour alone — always with text)

| Status | Colour |
|---|---|
| PAYMENT_PENDING, PENDING | warning |
| ACCEPTED, PREPARING, READY_FOR_PICKUP | info |
| IN_TRANSIT | info (with truck icon) |
| DELIVERED, COMPLETED, PAID, VERIFIED | primary |
| CANCELLED, REJECTED, FAILED, SUSPENDED | danger |
| REFUND_PENDING | warning; REFUNDED: muted |

## Typography

- Font: system stack or *Hind Siliguri* / *Noto Sans Bengali* (covers Bangla and Latin).
- Scale (rem): 0.75 caption · 0.875 small · 1 body · 1.125 lead · 1.25 h4 · 1.5 h3 · 2 h2 · 2.5 h1. Line height 1.5 body, 1.2 headings.
- Numbers in tables: `font-variant-numeric: tabular-nums`.

## Spacing, radius, elevation

- 4 px grid: 4, 8, 12, 16, 24, 32, 48.
- Radius: 8 px controls, 12 px cards; shadow only on overlays and floating cards.
- Touch targets ≥ 44×44 px.

## Components

| Component | Notes |
|---|---|
| Button (primary, secondary, ghost, danger) | Loading spinner state; disabled while request in flight |
| Input, Select, Textarea, Number with unit | Label always visible; error text from `details[].errors` |
| Money | `৳ 1,409.38`; always from API values |
| Status badge | Text + colour token above |
| Product card | Thumbnail, name, price/unit, farm + district, verified badge, rating, out-of-stock overlay |
| Data table | Sort, filters, pagination using `meta`; sticky header on desktop; becomes cards on mobile |
| Timeline | Order history from `/timeline` |
| Stat tile | Label, value, period note ("last 30 days, Asia/Dhaka") |
| Chart | Line (trends), bar (top products), with an accessible table toggle |
| Empty state, Error state, Skeleton | See shared states in [UI_UX_BRIEF.md](UI_UX_BRIEF.md) |
| Toast, Confirm dialog | Confirm for cancel, reject, delete, suspend, refund record |
| Upgrade card | For `PREMIUM_REQUIRED`, links to subscription page |
| Notification bell | Unread count from `/api/notifications/unread-count` |
| Image uploader | JPEG/PNG/WebP ≤ 2 MB, max 5; show server error `UNSUPPORTED_IMAGE_TYPE` |

## Icons and imagery

Use one outline icon set (e.g. Lucide). Product images come from Cloudinary; use the thumbnail URL on lists.
