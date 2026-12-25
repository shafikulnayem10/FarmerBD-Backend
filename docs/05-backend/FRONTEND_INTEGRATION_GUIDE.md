# Frontend integration guide

Start with [../FRONTEND_HANDOFF.md](../FRONTEND_HANDOFF.md) (page → API map, TypeScript types, build order).

## Client setup

```ts
// src/lib/api.ts
const BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api';

export class ApiError extends Error {
  constructor(public status: number, public body: ApiErrorBody) { super(body.message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<ApiSuccess<T>> {
  const token = sessionStorage.getItem('token');
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const res = await fetch(BASE + path, { ...init, headers });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) sessionStorage.removeItem('token');
    throw new ApiError(res.status, body);
  }
  return body;
}
```

- `FRONTEND_URL` on the server must equal the frontend origin (e.g. `http://localhost:5173`), otherwise CORS blocks requests.
- Image upload: `FormData` with field `image`; do not set `Content-Type` yourself.
- CSV reports: request with `?format=csv` and download the blob (`Content-Disposition` gives the file name).
- Money values are numbers in BDT with 2 decimals; format with `Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' })`.
- Dates are ISO strings in UTC; display in Asia/Dhaka.

## Payment redirects

The backend redirects the browser to:
- `FRONTEND_URL/payment/result?group=<groupNumber>` — checkout payment;
- `FRONTEND_URL/payment/result?subscription=<subscriptionId>` — Premium purchase;
- `FRONTEND_URL/payment/result?status=processing|unknown` — still being validated.

The page must poll the API (not trust the URL) until the status is final.

## Retry cases

| `code` | Status | What the page should do |
|---|---|---|
| `PAYMENT_STARTING` | 409 | Disable the Pay button, wait a few seconds, try once more |
| `PAYMENT_VERIFICATION_UNAVAILABLE` | 503 | Say the earlier payment is still being checked; do not start a new one; try later |
| `DELIVERY_CHANGED` | 409 | Admin screen: reload the order, then cancel again |

## Lists

All lists accept `page` and `limit` (≤50) and return `meta: { page, limit, total, totalPages }`.

## Errors

Use `code` for logic and `message` for display. Field errors are in `details[]` for 400 validation errors.
See [ERROR_HANDLING.md](ERROR_HANDLING.md).
