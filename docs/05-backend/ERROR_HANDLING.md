# Error handling

All errors use one envelope (implemented in `src/common/filters/global-exception.filter.ts`):

```json
{
  "success": false,
  "statusCode": 409,
  "error": "Conflict",
  "message": "Cannot move order from PENDING to READY_FOR_PICKUP",
  "code": "INVALID_ORDER_TRANSITION",
  "details": null,
  "path": "/api/orders/5d1.../status",
  "requestId": "0b6f0b9e-...",
  "timestamp": "2026-12-18T10:15:00.000Z"
}
```

Validation errors (400) have `message: "Validation failed"` and
`details: [{ "field": "email", "errors": ["email must be an email"] }]`.
Premium errors (403) add `upgradeUrl`.

## Status codes

| Status | Meaning | Frontend action |
|---|---|---|
| 400 | Invalid input / unknown field / business precondition | Show field errors or message |
| 401 | Missing, invalid, expired or ended token | Log in again |
| 403 | Wrong role, suspended, premium required | Hide/disable; upgrade card for `PREMIUM_REQUIRED` |
| 404 | Not found or not yours | Not-found view |
| 409 | Conflict with current state (stock, transition, duplicate, taken) | Show message, refetch |
| 413 | Upload too large | "Max 2 MB" |
| 429 | Rate limit | Wait and retry |
| 500 | Unexpected | Generic message + requestId |
| 502/503 | External service unavailable (gateway, storage, chat provider) or query timeout | Retry later |

## `code` values

| Code | Typical status | When |
|---|---|---|
| `PREMIUM_REQUIRED` | 403 | FREE farmer on a premium feature |
| `INVALID_ORDER_TRANSITION`, `INVALID_DELIVERY_TRANSITION` | 409 | Step not allowed from current status / for this role |
| `INSUFFICIENT_STOCK`, `OUT_OF_STOCK`, `PRODUCT_UNAVAILABLE`, `BELOW_MIN_ORDER` | 409/400 | Cart and checkout |
| `FUEL_PRICE_UNAVAILABLE`, `PICKUP_DISTRICT_MISSING`, `DISTRICT_LOCATION_MISSING`, `OUTSIDE_SERVICE_AREA` | 409/400 | Delivery fee cannot be computed / job outside area |
| `JOB_ALREADY_TAKEN`, `JOB_NOT_AVAILABLE` | 409 | Claiming a job |
| `TRANSPORTER_NOT_VERIFIED`, `TRANSPORTER_UNAVAILABLE`, `TRANSPORTER_PROFILE_MISSING` | 403/409 | Transporter state |
| `CHECKOUT_NOT_PAYABLE`, `AMOUNT_OUT_OF_RANGE`, `PAYMENT_ON_HOLD`, `PAYMENT_GATEWAY_NOT_CONFIGURED` | 409/400/503 | Payments |
| `PREPAID_LIMIT` | 409 | More than 365 prepaid Premium days |
| `REVIEW_EXISTS`, `REVIEW_NOT_ELIGIBLE`, `REVIEW_HIDDEN`, `REVIEW_WINDOW_CLOSED`, `EDIT_WINDOW_CLOSED` | 409/403 | Reviews |
| `REPORT_EXISTS` | 409 | Product already reported and still open |
| `UNSUPPORTED_IMAGE_TYPE`, `STORAGE_NOT_CONFIGURED` | 400/503 | Uploads |
| `CHAT_DISABLED`, `CHAT_PROVIDER_UNAVAILABLE`, `CHAT_DAILY_LIMIT` | 503/429 | Assistant |
| `DUPLICATE` (DB 23505), `REFERENCE_CONFLICT` (23503), `CHECK_VIOLATION` (23514), `INVALID_INPUT` (22P02) | 409/400 | Database constraint safety net |
| `QUERY_TIMEOUT` (57014) | 503 | Report query too slow |

Unexpected errors are logged with stack server-side and answered as 500 "Something went wrong" — never with SQL,
stack traces or secrets (checked by `test/security.e2e-spec.ts`).
