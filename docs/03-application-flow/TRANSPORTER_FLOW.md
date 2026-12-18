# Transporter flow

```mermaid
flowchart TD
  R[Register TRANSPORTER] --> P["PATCH /api/transporters/me<br/>vehicle, licence, baseDistrict, serviceDistricts"]
  P --> V{Admin verifies}
  V --> AV["PATCH /api/transporters/me/availability AVAILABLE"]
  AV --> J["GET /api/transporters/me/available-jobs<br/>READY_FOR_PICKUP orders, pickup in service districts"]
  J --> C["POST /api/transporters/me/jobs/:orderId/claim"]
  C -->|someone was faster| E[409 JOB_ALREADY_TAKEN]
  C --> D["Delivery ASSIGNED: contact details visible"]
  D -->|before pickup| DC["PATCH /api/deliveries/:id/decline → job reopens"]
  D --> PU["PATCH /api/deliveries/:id/status PICKED_UP → order IN_TRANSIT"]
  PU --> IT[IN_TRANSIT]
  IT --> DL[DELIVERED → order DELIVERED, COD marked paid]
  PU --> F[FAILED + reason → order back to READY_FOR_PICKUP, admin notified]
  IT --> F
  DL --> EA["GET /api/transporters/me/earnings, GET /api/transporters/me/deliveries"]
```

Key rules
- Jobs list shows pickup/drop districts, distance and fare, never buyer contact details.
- One active delivery per order (database-enforced). A failed delivery keeps its history and the order can be claimed again.
- Fare = the delivery fee the buyer paid; FarmerBD takes nothing.
- Admin can also assign a transporter (`PATCH /api/admin/orders/:id/assign-transporter`) or cancel an ASSIGNED delivery.
