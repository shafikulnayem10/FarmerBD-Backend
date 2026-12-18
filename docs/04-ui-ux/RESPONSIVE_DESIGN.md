# Responsive design

| Breakpoint | Width | Layout |
|---|---|---|
| xs | < 480 px | 1 column; bottom navigation (max 5 items); filters in a full-screen drawer; tables become cards |
| sm | 480–767 px | 2-column product grid; same navigation as xs |
| md | 768–1023 px | 3-column grid; side navigation collapsible; tables with horizontal scroll for wide ones |
| lg | 1024–1439 px | 4-column grid; persistent side navigation for dashboards |
| xl | ≥ 1440 px | Content max width 1280 px, centred |

Role priorities:
- **Buyer, farmer, transporter:** design at 360 px first, then scale up.
- **Admin:** design at 1280 px first; must remain usable (read + act) at 768 px.

Rules:
- Touch targets ≥ 44 px; primary action reachable by thumb (bottom of screen) on mobile.
- Images: use API thumbnail URLs on lists, `loading="lazy"`, fixed aspect ratio boxes to avoid layout shift.
- Forms: one column on mobile; correct input types (`tel` for phone, `decimal` keyboard for prices/quantities).
- Charts: simplify on xs (fewer ticks, horizontal scroll or table view).
- Test on: Chrome Android 360×800, iPhone SE 375×667, iPad 768×1024, desktop 1366×768 and 1920×1080.
- Performance budget (mobile, 4G): first contentful paint < 2.5 s; JS < 250 KB gzipped for the marketplace route.
