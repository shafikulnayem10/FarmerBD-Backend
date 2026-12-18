# API request and response examples

Recorded from the real API by `test/api-examples.e2e-spec.ts` (`WRITE_API_EXAMPLES=1 npm run test:e2e -- test/api-examples.e2e-spec.ts`).
Arrays are cut to the first item(s) and tokens are shortened; everything else is exactly what the server returned.

- [Register](#register)
- [Login](#login)
- [Current user](#current-user)
- [Categories](#categories)
- [Marketplace search](#marketplace-search)
- [Product details](#product-details)
- [Compare products](#compare-products)
- [Add to cart](#add-to-cart)
- [Cart with delivery quote](#cart-with-delivery-quote)
- [Checkout (cash on delivery)](#checkout-cash-on-delivery)
- [Buy now (online payment)](#buy-now-online-payment)
- [Payment result (checkout group)](#payment-result-checkout-group)
- [Order details](#order-details)
- [Order timeline](#order-timeline)
- [Farmer order list](#farmer-order-list)
- [Business rule error (invalid transition)](#business-rule-error-invalid-transition)
- [Farmer accepts an order](#farmer-accepts-an-order)
- [Farmer moves an order forward](#farmer-moves-an-order-forward)
- [Available delivery jobs](#available-delivery-jobs)
- [Delivery status update](#delivery-status-update)
- [Transporter earnings](#transporter-earnings)
- [Subscription plans](#subscription-plans)
- [My subscription](#my-subscription)
- [Analytics overview (FREE)](#analytics-overview-free)
- [Premium-only endpoint for a FREE farmer](#premium-only-endpoint-for-a-free-farmer)
- [Notifications unread count](#notifications-unread-count)
- [Admin dashboard](#admin-dashboard)
- [Validation error](#validation-error)
- [Missing token](#missing-token)
- [Wrong role](#wrong-role)
- [Logout (all devices)](#logout-all-devices)

## Register

`POST /api/auth/register` - no token -> **201**

Request body:

```json
{
  "fullName": "Rahima Begum",
  "email": "rahima@example.com",
  "phone": "01812345678",
  "password": "Str0ng!Pass",
  "role": "BUYER"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "a905b852-0fa6-4086-ab11-28a43dfd562c",
      "fullName": "Rahima Begum",
      "email": "rahima@example.com",
      "phone": "01812345678",
      "role": "BUYER",
      "status": "ACTIVE"
    }
  }
}
```

## Login

`POST /api/auth/login` - no token -> **200**

Request body:

```json
{
  "email": "rahima@example.com",
  "password": "Str0ng!Pass"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "user": {
      "id": "a905b852-0fa6-4086-ab11-28a43dfd562c",
      "fullName": "Rahima Begum",
      "email": "rahima@example.com",
      "phone": "01812345678",
      "role": "BUYER",
      "status": "ACTIVE"
    }
  }
}
```

## Current user

`GET /api/auth/me` - token: any role -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "id": "49f8fefa-c8bb-4486-802e-854666a45faa",
    "fullName": "World Buyer A",
    "email": "world.buyer.a.1797607380087925@example.com",
    "phone": "01710000003",
    "role": "BUYER",
    "status": "ACTIVE",
    "createdAt": "2026-12-18T15:23:00.151Z",
    "updatedAt": "2026-12-18T15:23:00.151Z"
  }
}
```

## Categories

`GET /api/categories` - no token -> **200**

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "00629e8a-63d8-4258-a2f3-6d9018074574",
      "name": "Fruits",
      "slug": "fruits"
    }
  ]
}
```

## Marketplace search

`GET /api/products?search=potato&sort=price_asc&limit=2` - no token -> **200**

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "0393a87e-505f-43ad-9cc8-cd3e8902691a",
      "name": "World Farm B Potato",
      "description": null,
      "unit": "KG",
      "pricePerUnit": 40,
      "availableQuantity": 995,
      "minOrderQuantity": 1,
      "harvestDate": null,
      "availableFrom": null,
      "status": "ACTIVE",
      "ratingAvg": 0,
      "ratingCount": 0,
      "primaryImageUrl": null,
      "category": {
        "id": "00629e8a-63d8-4258-a2f3-6d9018074574",
        "name": "Fruits",
        "slug": "fruits"
      },
      "farmer": {
        "id": "06911818-9fee-4023-9ccf-7dca808a0eb8",
        "farmName": "World Farm B",
        "district": "Bogura",
        "upazila": "Sadar",
        "verified": true
      },
      "createdAt": "2026-12-18T15:23:00.712Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 2,
    "total": 2,
    "totalPages": 1
  }
}
```

## Product details

`GET /api/products/669ce0f7-0a65-46df-91a4-1de69f010ac8` - no token -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "id": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
    "name": "World Farm A Potato",
    "description": null,
    "unit": "KG",
    "pricePerUnit": 40,
    "availableQuantity": 995,
    "minOrderQuantity": 1,
    "harvestDate": null,
    "availableFrom": null,
    "status": "ACTIVE",
    "ratingAvg": 0,
    "ratingCount": 0,
    "primaryImageUrl": null,
    "category": {
      "id": "00629e8a-63d8-4258-a2f3-6d9018074574",
      "name": "Fruits",
      "slug": "fruits"
    },
    "farmer": {
      "id": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
      "farmName": "World Farm A",
      "district": "Gazipur",
      "upazila": "Sadar",
      "verified": true
    },
    "createdAt": "2026-12-18T15:23:00.665Z",
    "images": [],
    "priceComparison": {
      "averagePrice": 40,
      "listingCount": 2
    }
  }
}
```

## Compare products

`GET /api/products/compare?ids=669ce0f7-0a65-46df-91a4-1de69f010ac8,0393a87e-505f-43ad-9cc8-cd3e8902691a` - no token -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "products": [
      {
        "id": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
        "name": "World Farm A Potato",
        "description": null,
        "unit": "KG",
        "pricePerUnit": 40,
        "availableQuantity": 995,
        "minOrderQuantity": 1,
        "harvestDate": null,
        "availableFrom": null,
        "status": "ACTIVE",
        "ratingAvg": 0,
        "ratingCount": 0,
        "primaryImageUrl": null,
        "category": {
          "id": "00629e8a-63d8-4258-a2f3-6d9018074574",
          "name": "Fruits",
          "slug": "fruits"
        },
        "farmer": {
          "id": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
          "farmName": "World Farm A",
          "district": "Gazipur",
          "upazila": "Sadar",
          "verified": true
        },
        "createdAt": "2026-12-18T15:23:00.665Z",
        "availability": "IN_STOCK"
      }
    ],
    "unavailable": []
  }
}
```

## Add to cart

`POST /api/cart/items` - token: BUYER -> **201**

Request body:

```json
{
  "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
  "quantity": 10
}
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "9ed6afa8-1b04-43f5-88c4-606485b590ba",
    "addressId": "7cb8156e-9a5a-4896-9dc9-ccf3b87a86b5",
    "deliveryDistrict": "Dhaka",
    "groups": [
      {
        "farmerId": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
        "farmName": "World Farm A",
        "farmerDistrict": "Gazipur",
        "items": [
          {
            "id": "1cbac93f-ea4d-4365-870e-5441e00c2569",
            "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
            "name": "World Farm A Potato",
            "unit": "KG",
            "pricePerUnit": 40,
            "quantity": 10,
            "lineTotal": 400,
            "minOrderQuantity": 1,
            "availableQuantity": 995,
            "isAvailable": true,
            "unavailableReason": null
          }
        ],
        "subtotal": 400,
        "deliveryFee": 1009.38,
        "deliveryDistanceKm": 27.5,
        "deliveryMessage": null,
        "deliveryErrorCode": null
      }
    ],
    "itemsTotal": 400,
    "deliveryTotal": 1009.38,
    "grandTotal": 1409.38,
    "unavailableCount": 0,
    "feeIsEstimate": true,
    "message": null
  }
}
```

## Cart with delivery quote

Pass `addressId` to get delivery fees. `deliveryFee` is null with `deliveryErrorCode` when it cannot be quoted.

`GET /api/cart?addressId=7cb8156e-9a5a-4896-9dc9-ccf3b87a86b5` - token: BUYER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "id": "9ed6afa8-1b04-43f5-88c4-606485b590ba",
    "addressId": "7cb8156e-9a5a-4896-9dc9-ccf3b87a86b5",
    "deliveryDistrict": "Dhaka",
    "groups": [
      {
        "farmerId": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
        "farmName": "World Farm A",
        "farmerDistrict": "Gazipur",
        "items": [
          {
            "id": "1cbac93f-ea4d-4365-870e-5441e00c2569",
            "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
            "name": "World Farm A Potato",
            "unit": "KG",
            "pricePerUnit": 40,
            "quantity": 10,
            "lineTotal": 400,
            "minOrderQuantity": 1,
            "availableQuantity": 995,
            "isAvailable": true,
            "unavailableReason": null
          }
        ],
        "subtotal": 400,
        "deliveryFee": 1009.38,
        "deliveryDistanceKm": 27.5,
        "deliveryMessage": null,
        "deliveryErrorCode": null
      }
    ],
    "itemsTotal": 400,
    "deliveryTotal": 1009.38,
    "grandTotal": 1409.38,
    "unavailableCount": 0,
    "feeIsEstimate": true,
    "message": null
  }
}
```

## Checkout (cash on delivery)

`POST /api/orders/checkout` - token: BUYER -> **201**

Request body:

```json
{
  "addressId": "7cb8156e-9a5a-4896-9dc9-ccf3b87a86b5",
  "paymentMethod": "CASH_ON_DELIVERY"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "checkoutGroup": {
      "id": "5f4ef956-82ce-4d0f-b529-6c37c5a59d03",
      "groupNumber": "CHK-20261218-000003",
      "paymentMethod": "CASH_ON_DELIVERY",
      "paymentStatus": "UNPAID",
      "itemsTotal": 400,
      "deliveryTotal": 1009.38,
      "grandTotal": 1409.38,
      "currency": "BDT",
      "expiresAt": null,
      "paidAt": null,
      "createdAt": "2026-12-18T15:23:01.290Z"
    },
    "orders": [
      {
        "id": "399ca332-a6f0-4c96-8968-ade443da053b",
        "orderNumber": "FBD-20261218-000003",
        "checkoutGroupId": "5f4ef956-82ce-4d0f-b529-6c37c5a59d03",
        "status": "PENDING",
        "farmerId": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
        "farmName": "World Farm A",
        "subtotal": 400,
        "deliveryFee": 1009.38,
        "deliveryDistanceKm": 27.5,
        "totalAmount": 1409.38,
        "paymentMethod": "CASH_ON_DELIVERY",
        "paymentStatus": "UNPAID",
        "paidAt": null,
        "refundedAt": null,
        "pickupDistrict": "Gazipur",
        "shipping": {
          "recipientName": "R",
          "phone": "01922222222",
          "division": "Dhaka",
          "district": "Dhaka",
          "upazila": "Mirpur",
          "addressLine": "Private Road 1"
        },
        "note": null,
        "rejectionReason": null,
        "cancellationReason": null,
        "deliveredAt": null,
        "completedAt": null,
        "items": [
          {
            "id": "56328539-2720-4621-9b7b-aed1846b9361",
            "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
            "productName": "World Farm A Potato",
            "unit": "KG",
            "unitPrice": 40,
            "quantity": 10,
            "lineTotal": 400
          }
        ],
        "delivery": null,
        "createdAt": "2026-12-18T15:23:01.290Z",
        "updatedAt": "2026-12-18T15:23:01.290Z"
      }
    ],
    "payment": null
  }
}
```

## Buy now (online payment)

Redirect the browser to `data.payment.gatewayUrl`. After payment Stripe sends the browser to the API, which redirects to `FRONTEND_URL/payment/result?group=<checkoutGroupId>`.

`POST /api/orders/buy-now` - token: BUYER -> **201**

Request body:

```json
{
  "productId": "0393a87e-505f-43ad-9cc8-cd3e8902691a",
  "quantity": 2,
  "addressId": "42c69812-82ed-4f38-bea0-eea86f51879d",
  "paymentMethod": "STRIPE"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "checkoutGroup": {
      "id": "2e424b41-9dac-4ee6-be36-1602dfdae747",
      "groupNumber": "CHK-20261218-000004",
      "paymentMethod": "STRIPE",
      "paymentStatus": "PENDING",
      "itemsTotal": 80,
      "deliveryTotal": 6505.63,
      "grandTotal": 6585.63,
      "currency": "BDT",
      "expiresAt": "2026-12-18T15:53:01.320Z",
      "paidAt": null,
      "createdAt": "2026-12-18T15:23:01.320Z"
    },
    "orders": [
      {
        "id": "3e17f731-e5a2-423a-945c-ec6e6bcdf6db",
        "orderNumber": "FBD-20261218-000004",
        "checkoutGroupId": "2e424b41-9dac-4ee6-be36-1602dfdae747",
        "status": "PAYMENT_PENDING",
        "farmerId": "06911818-9fee-4023-9ccf-7dca808a0eb8",
        "farmName": "World Farm B",
        "subtotal": 80,
        "deliveryFee": 6505.63,
        "deliveryDistanceKm": 203.38,
        "totalAmount": 6585.63,
        "paymentMethod": "STRIPE",
        "paymentStatus": "PENDING",
        "paidAt": null,
        "refundedAt": null,
        "pickupDistrict": "Bogura",
        "shipping": {
          "recipientName": "R",
          "phone": "01911111111",
          "division": "Dhaka",
          "district": "Dhaka",
          "upazila": "Mirpur",
          "addressLine": "Private Road 1"
        },
        "note": null,
        "rejectionReason": null,
        "cancellationReason": null,
        "deliveredAt": null,
        "completedAt": null,
        "items": [
          {
            "id": "d36f4095-55b4-40c2-a65a-173c0a621420",
            "productId": "0393a87e-505f-43ad-9cc8-cd3e8902691a",
            "productName": "World Farm B Potato",
            "unit": "KG",
            "unitPrice": 40,
            "quantity": 2,
            "lineTotal": 80
          }
        ],
        "delivery": null,
        "createdAt": "2026-12-18T15:23:01.320Z",
        "updatedAt": "2026-12-18T15:23:01.320Z"
      }
    ],
    "payment": {
      "tranId": "FBDMXT50SIO954693D58170",
      "status": "INITIATED",
      "gatewayUrl": "https://fake-gateway.test/pay/FBDMXT50SIO954693D58170",
      "failureReason": null,
      "reused": false,
      "expiresAt": "2026-12-18T15:53:01.320Z"
    }
  }
}
```

## Payment result (checkout group)

Poll this on the payment result page.

`GET /api/checkout-groups/2e424b41-9dac-4ee6-be36-1602dfdae747` - token: BUYER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "checkoutGroup": {
      "id": "2e424b41-9dac-4ee6-be36-1602dfdae747",
      "groupNumber": "CHK-20261218-000004",
      "paymentMethod": "STRIPE",
      "paymentStatus": "PENDING",
      "itemsTotal": 80,
      "deliveryTotal": 6505.63,
      "grandTotal": 6585.63,
      "currency": "BDT",
      "expiresAt": "2026-12-18T15:53:01.320Z",
      "paidAt": null,
      "createdAt": "2026-12-18T15:23:01.320Z"
    },
    "orders": [
      {
        "id": "3e17f731-e5a2-423a-945c-ec6e6bcdf6db",
        "orderNumber": "FBD-20261218-000004",
        "checkoutGroupId": "2e424b41-9dac-4ee6-be36-1602dfdae747",
        "status": "PAYMENT_PENDING",
        "farmerId": "06911818-9fee-4023-9ccf-7dca808a0eb8",
        "farmName": "World Farm B",
        "subtotal": 80,
        "deliveryFee": 6505.63,
        "deliveryDistanceKm": 203.38,
        "totalAmount": 6585.63,
        "paymentMethod": "STRIPE",
        "paymentStatus": "PENDING",
        "paidAt": null,
        "refundedAt": null,
        "pickupDistrict": "Bogura",
        "shipping": {
          "recipientName": "R",
          "phone": "01911111111",
          "division": "Dhaka",
          "district": "Dhaka",
          "upazila": "Mirpur",
          "addressLine": "Private Road 1"
        },
        "note": null,
        "rejectionReason": null,
        "cancellationReason": null,
        "deliveredAt": null,
        "completedAt": null,
        "items": [
          {
            "id": "d36f4095-55b4-40c2-a65a-173c0a621420",
            "productId": "0393a87e-505f-43ad-9cc8-cd3e8902691a",
            "productName": "World Farm B Potato",
            "unit": "KG",
            "unitPrice": 40,
            "quantity": 2,
            "lineTotal": 80
          }
        ],
        "delivery": null,
        "createdAt": "2026-12-18T15:23:01.320Z",
        "updatedAt": "2026-12-18T15:23:01.320Z"
      }
    ],
    "payment": {
      "tranId": "FBDMXT50SIO954693D58170",
      "status": "INITIATED",
      "onHold": false,
      "gatewayUrl": "https://fake-gateway.test/pay/FBDMXT50SIO954693D58170",
      "failureReason": null,
      "requiresRefund": false,
      "refundStatus": null
    }
  }
}
```

## Order details

`GET /api/orders/0d8a2af0-2c2a-43c4-9a16-1a7ddcab55b1` - token: BUYER / FARMER / TRANSPORTER / ADMIN (own only) -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "id": "0d8a2af0-2c2a-43c4-9a16-1a7ddcab55b1",
    "orderNumber": "FBD-20261218-000001",
    "checkoutGroupId": "6892f325-0bbc-43e9-8118-ed0330244d32",
    "status": "READY_FOR_PICKUP",
    "farmerId": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
    "farmName": "World Farm A",
    "subtotal": 200,
    "deliveryFee": 1009.38,
    "deliveryDistanceKm": 27.5,
    "totalAmount": 1209.38,
    "paymentMethod": "CASH_ON_DELIVERY",
    "paymentStatus": "UNPAID",
    "paidAt": null,
    "refundedAt": null,
    "pickupDistrict": "Gazipur",
    "shipping": {
      "recipientName": "R",
      "phone": "01911111111",
      "division": "Dhaka",
      "district": "Dhaka",
      "upazila": "Mirpur",
      "addressLine": "Private Road 1"
    },
    "note": null,
    "rejectionReason": null,
    "cancellationReason": null,
    "deliveredAt": null,
    "completedAt": null,
    "items": [
      {
        "id": "6f3664aa-efc2-405f-9da3-548e06c28a54",
        "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
        "productName": "World Farm A Potato",
        "unit": "KG",
        "unitPrice": 40,
        "quantity": 5,
        "lineTotal": 200
      }
    ],
    "delivery": {
      "id": "54070285-78d2-4532-9a42-98fe2082742a",
      "status": "ASSIGNED",
      "transporterName": "World Trans A",
      "vehicleType": "PICKUP",
      "assignedAt": "2026-12-18T15:23:00.999Z",
      "pickedUpAt": null,
      "deliveredAt": null,
      "failureReason": null
    },
    "createdAt": "2026-12-18T15:23:00.803Z",
    "updatedAt": "2026-12-18T15:23:00.909Z"
  }
}
```

## Order timeline

`GET /api/orders/0d8a2af0-2c2a-43c4-9a16-1a7ddcab55b1/timeline` - token: owner -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "orderId": "0d8a2af0-2c2a-43c4-9a16-1a7ddcab55b1",
    "orderNumber": "FBD-20261218-000001",
    "status": "READY_FOR_PICKUP",
    "events": [
      {
        "fromStatus": null,
        "toStatus": "PENDING",
        "actorRole": "BUYER",
        "reason": null,
        "at": "2026-12-18T15:23:00.803Z"
      }
    ]
  }
}
```

## Farmer order list

`GET /api/farmers/me/orders?limit=1` - token: FARMER -> **200**

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "399ca332-a6f0-4c96-8968-ade443da053b",
      "orderNumber": "FBD-20261218-000003",
      "checkoutGroupId": "5f4ef956-82ce-4d0f-b529-6c37c5a59d03",
      "status": "PENDING",
      "farmerId": "86611bb4-c6d6-427f-abaf-d8fb50986f46",
      "farmName": "World Farm A",
      "subtotal": 400,
      "deliveryFee": 1009.38,
      "deliveryDistanceKm": 27.5,
      "totalAmount": 1409.38,
      "paymentMethod": "CASH_ON_DELIVERY",
      "paymentStatus": "UNPAID",
      "paidAt": null,
      "refundedAt": null,
      "pickupDistrict": "Gazipur",
      "shipping": {
        "recipientName": "R",
        "phone": null,
        "division": "Dhaka",
        "district": "Dhaka",
        "upazila": "Mirpur",
        "addressLine": null
      },
      "note": null,
      "rejectionReason": null,
      "cancellationReason": null,
      "deliveredAt": null,
      "completedAt": null,
      "items": [
        {
          "id": "56328539-2720-4621-9b7b-aed1846b9361",
          "productId": "669ce0f7-0a65-46df-91a4-1de69f010ac8",
          "productName": "World Farm A Potato",
          "unit": "KG",
          "unitPrice": 40,
          "quantity": 10,
          "lineTotal": 400
        }
      ],
      "delivery": null,
      "createdAt": "2026-12-18T15:23:01.290Z",
      "updatedAt": "2026-12-18T15:23:01.290Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 1,
    "total": 2,
    "totalPages": 2
  }
}
```

## Business rule error (invalid transition)

`PATCH /api/orders/59a87692-6169-4629-93b3-7a47ac4eb8fd/status` - token: FARMER -> **409**

Request body:

```json
{
  "status": "READY_FOR_PICKUP"
}
```

Response:

```json
{
  "success": false,
  "statusCode": 409,
  "error": "Conflict",
  "message": "Order FBD-20261218-000002 cannot move from PENDING to READY_FOR_PICKUP",
  "code": "INVALID_ORDER_TRANSITION",
  "details": {
    "from": "PENDING",
    "to": "READY_FOR_PICKUP"
  },
  "path": "/api/orders/59a87692-6169-4629-93b3-7a47ac4eb8fd/status",
  "requestId": "c154cbf6-fe53-4f61-b977-1cd6041661ce",
  "timestamp": "2026-12-18T15:23:01.406Z"
}
```

## Farmer accepts an order

`PATCH /api/orders/59a87692-6169-4629-93b3-7a47ac4eb8fd/accept` - token: FARMER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "id": "59a87692-6169-4629-93b3-7a47ac4eb8fd",
    "orderNumber": "FBD-20261218-000002",
    "status": "ACCEPTED",
    "paymentStatus": "UNPAID",
    "rejectionReason": null,
    "updatedAt": "2026-12-18T15:23:01.417Z"
  }
}
```

## Farmer moves an order forward

Allowed values: PREPARING (after ACCEPTED), READY_FOR_PICKUP (after PREPARING).

`PATCH /api/orders/59a87692-6169-4629-93b3-7a47ac4eb8fd/status` - token: FARMER -> **200**

Request body:

```json
{
  "status": "PREPARING"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "59a87692-6169-4629-93b3-7a47ac4eb8fd",
    "orderNumber": "FBD-20261218-000002",
    "status": "PREPARING",
    "paymentStatus": "UNPAID",
    "rejectionReason": null,
    "updatedAt": "2026-12-18T15:23:01.430Z"
  }
}
```

## Available delivery jobs

`GET /api/transporters/me/available-jobs` - token: TRANSPORTER -> **200**

Response:

```json
{
  "success": true,
  "data": [
    {
      "orderId": "59a87692-6169-4629-93b3-7a47ac4eb8fd",
      "orderNumber": "FBD-20261218-000002",
      "pickup": {
        "district": "Bogura",
        "upazila": "Sadar"
      },
      "drop": {
        "district": "Dhaka",
        "upazila": "Mirpur"
      },
      "distanceKm": 203.38,
      "fare": 6505.63,
      "itemSummary": "World Farm B Potato 5 KG",
      "itemCount": 1,
      "readySince": "2026-12-18T15:23:01.436Z"
    }
  ],
  "meta": {
    "page": 1,
    "limit": 10,
    "total": 1,
    "totalPages": 1
  }
}
```

## Delivery status update

`PATCH /api/deliveries/54070285-78d2-4532-9a42-98fe2082742a/status` - token: TRANSPORTER -> **200**

Request body:

```json
{
  "status": "PICKED_UP"
}
```

Response:

```json
{
  "success": true,
  "data": {
    "id": "54070285-78d2-4532-9a42-98fe2082742a",
    "orderId": "0d8a2af0-2c2a-43c4-9a16-1a7ddcab55b1",
    "transporterId": "ee5f7fae-cf6b-46fd-b4a7-439b1ecee541",
    "status": "PICKED_UP",
    "pickupDistrict": "Gazipur",
    "dropDistrict": "Dhaka",
    "distanceKm": 27.5,
    "fareAmount": 1009.38,
    "assignedBy": "CLAIM",
    "failureReason": null,
    "declinedReason": null,
    "assignedAt": "2026-12-18T15:23:00.999Z",
    "pickedUpAt": "2026-12-18T15:23:01.460Z",
    "inTransitAt": null,
    "deliveredAt": null,
    "contact": {
      "pickup": {
        "farmName": "World Farm A",
        "district": "Gazipur",
        "upazila": "Sadar",
        "addressLine": "Secret Lane 7",
        "name": "World Farmer A",
        "phone": "01710000001"
      },
      "drop": {
        "name": "R",
        "phone": "01911111111",
        "district": "Dhaka",
        "upazila": "Mirpur",
        "addressLine": "Private Road 1"
      },
      "cashToCollect": 1209.38
    }
  }
}
```

## Transporter earnings

`GET /api/transporters/me/earnings` - token: TRANSPORTER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "deliveries": 0,
    "earnings": 0,
    "distanceKm": 0,
    "monthly": [],
    "note": "Earnings are the delivery fees buyers paid for your delivered jobs. FarmerBD takes no commission."
  }
}
```

## Subscription plans

`GET /api/subscriptions/plans` - no token -> **200**

Response:

```json
{
  "success": true,
  "data": [
    {
      "id": "37c501ad-ae0c-4068-bd21-608b1593be4b",
      "code": "FREE",
      "name": "Free",
      "tier": "FREE",
      "priceBdt": 0,
      "durationDays": null,
      "features": [
        "Sell on the marketplace"
      ],
      "isActive": true
    }
  ]
}
```

## My subscription

`GET /api/subscriptions/me` - token: FARMER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "tier": "FREE",
    "current": null,
    "upcoming": []
  }
}
```

## Analytics overview (FREE)

`GET /api/analytics/me/overview` - token: FARMER -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "tier": "FREE",
    "sales": {
      "revenue": 0,
      "orders": 0,
      "quantity": 0,
      "averageOrderValue": 0
    },
    "pendingOrders": 1,
    "topProducts": [],
    "lowStock": [],
    "rating": {
      "average": null,
      "count": 0
    },
    "dataScope": "FARMERBD_PLATFORM_ONLY",
    "scopeNote": "These figures come only from transactions made on FarmerBD. They do not represent the whole Bangladesh market.",
    "generatedAt": "2026-12-18T15:23:01.507Z",
    "window": {
      "from": "2026-11-19",
      "to": "2026-12-18",
      "days": 30
    },
    "dataQuality": {
      "ordersUsed": 0,
      "level": "VERY_LIMITED"
    }
  }
}
```

## Premium-only endpoint for a FREE farmer

`GET /api/analytics/me/sales` - token: FARMER (FREE) -> **403**

Response:

```json
{
  "success": false,
  "statusCode": 403,
  "error": "Forbidden",
  "message": "This feature needs a FarmerBD Premium subscription",
  "code": "PREMIUM_REQUIRED",
  "upgradeUrl": "http://localhost:5173/subscription",
  "details": {
    "upgradeUrl": "http://localhost:5173/subscription"
  },
  "path": "/api/analytics/me/sales",
  "requestId": "cd2c1579-1172-4762-b354-b2483055688c",
  "timestamp": "2026-12-18T15:23:01.512Z"
}
```

## Notifications unread count

`GET /api/notifications/unread-count` - token: any role -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "unread": 4
  }
}
```

## Admin dashboard

`GET /api/admin/dashboard` - token: ADMIN -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "usersByRole": {
      "ADMIN": 1,
      "FARMER": 2,
      "BUYER": 3,
      "TRANSPORTER": 2
    },
    "ordersByStatus": {
      "PAYMENT_PENDING": 1,
      "PENDING": 1,
      "ACCEPTED": 0,
      "REJECTED": 0,
      "PREPARING": 0,
      "READY_FOR_PICKUP": 1,
      "IN_TRANSIT": 1,
      "DELIVERED": 0,
      "COMPLETED": 0,
      "CANCELLED": 0
    },
    "totalSales": 0,
    "pendingVerifications": {
      "farmers": 0,
      "transporters": 0
    }
  }
}
```

## Validation error

`POST /api/auth/register` - no token -> **400**

Request body:

```json
{
  "email": "not-an-email",
  "role": "ADMIN"
}
```

Response:

```json
{
  "success": false,
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "details": [
    {
      "field": "fullName",
      "errors": [
        "fullName must be shorter than or equal to 100 characters"
      ]
    }
  ],
  "path": "/api/auth/register",
  "requestId": "cd1d44a5-869c-40a2-a38a-27762e052ac2",
  "timestamp": "2026-12-18T15:23:01.531Z"
}
```

## Missing token

`GET /api/cart` - no token -> **401**

Response:

```json
{
  "success": false,
  "statusCode": 401,
  "error": "Unauthorized",
  "message": "Unauthorized",
  "details": null,
  "path": "/api/cart",
  "requestId": "9ef6a61e-daf4-4bc3-a162-707195a72eec",
  "timestamp": "2026-12-18T15:23:01.534Z"
}
```

## Wrong role

`GET /api/admin/users` - token: BUYER -> **403**

Response:

```json
{
  "success": false,
  "statusCode": 403,
  "error": "Forbidden",
  "message": "Forbidden resource",
  "details": null,
  "path": "/api/admin/users",
  "requestId": "1db9b5a4-0b87-4fe7-bb7b-42e335be5c30",
  "timestamp": "2026-12-18T15:23:01.539Z"
}
```

## Logout (all devices)

`POST /api/auth/logout` - token: any role -> **200**

Response:

```json
{
  "success": true,
  "data": {
    "message": "Logged out"
  }
}
```
