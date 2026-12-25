# Order and delivery flow

Single source of truth: `src/orders/order-transitions.ts` (orders) and `src/deliveries/deliveries.service.ts` (deliveries).
Any other move → 409 `INVALID_ORDER_TRANSITION` / `INVALID_DELIVERY_TRANSITION`.

## Order states

```mermaid
stateDiagram-v2
  [*] --> PAYMENT_PENDING: checkout (online)
  [*] --> PENDING: checkout (COD)
  PAYMENT_PENDING --> PENDING: payment validated (SYSTEM)
  PAYMENT_PENDING --> CANCELLED: checkout expired unpaid (SYSTEM)
  PENDING --> ACCEPTED: FARMER
  PENDING --> REJECTED: FARMER
  PENDING --> CANCELLED: BUYER or ADMIN
  ACCEPTED --> PREPARING: FARMER
  PREPARING --> READY_FOR_PICKUP: FARMER
  ACCEPTED --> CANCELLED: ADMIN
  PREPARING --> CANCELLED: ADMIN
  READY_FOR_PICKUP --> CANCELLED: ADMIN
  READY_FOR_PICKUP --> IN_TRANSIT: delivery PICKED_UP (TRANSPORTER)
  IN_TRANSIT --> DELIVERED: delivery DELIVERED (TRANSPORTER)
  IN_TRANSIT --> READY_FOR_PICKUP: delivery FAILED (TRANSPORTER)
  DELIVERED --> COMPLETED: BUYER confirms or 72 h (SYSTEM)
  COMPLETED --> [*]
  CANCELLED --> [*]
  REJECTED --> [*]
```

| Status | Stock reserved | Who acts next |
|---|---|---|
| PAYMENT_PENDING | yes | buyer pays (or it expires) |
| PENDING | yes | farmer accepts/rejects; buyer may cancel |
| ACCEPTED, PREPARING | yes | farmer |
| READY_FOR_PICKUP | yes | transporter claims / admin assigns |
| IN_TRANSIT | no (sold) | transporter |
| DELIVERED | no | buyer confirms (else auto after 72 h) |
| COMPLETED, CANCELLED, REJECTED | — | final |

## Delivery states

```mermaid
stateDiagram-v2
  [*] --> ASSIGNED: claim / admin assign
  ASSIGNED --> PICKED_UP: transporter (order → IN_TRANSIT)
  ASSIGNED --> FAILED: decline (transporter) or cancel (admin)
  PICKED_UP --> IN_TRANSIT
  PICKED_UP --> DELIVERED: (order → DELIVERED)
  PICKED_UP --> FAILED: reason required (order → READY_FOR_PICKUP)
  IN_TRANSIT --> DELIVERED: (order → DELIVERED)
  IN_TRANSIT --> FAILED: reason required (order → READY_FOR_PICKUP)
```

Every order change writes `order_status_history` (shown at `GET /api/orders/:id/timeline`) and notifies the
affected users. Cash-on-delivery orders become `paymentStatus: PAID` when delivered.

If a transporter claims or is assigned to an order at the same moment an admin cancels it, the cancel answers 409
`DELIVERY_CHANGED`; sending it again cancels the order.
