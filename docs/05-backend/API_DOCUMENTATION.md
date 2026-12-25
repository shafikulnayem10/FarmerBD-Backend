# API documentation

| What | Where |
|---|---|
| Live interactive docs | `GET /api/docs` (Swagger UI) — on by default outside production, `SWAGGER_ENABLED=true` to force |
| Live OpenAPI 3 JSON | `GET /api/docs-json` |
| Committed OpenAPI file | [`docs/openapi.json`](../openapi.json) (regenerate: `npm run openapi:export`) |
| Every endpoint with access, body fields and query params | [API_ENDPOINT_INVENTORY.md](API_ENDPOINT_INVENTORY.md) (regenerate: `npm run docs:api`) |
| Real request/response examples | [API_REQUEST_RESPONSE_EXAMPLES.md](API_REQUEST_RESPONSE_EXAMPLES.md) |
| Conventions and key flows | [../API.md](../API.md) |
| Postman collection | [`docs/Project_API_Testing/FarmerBD_Stage3_API.postman_collection.json`](../Project_API_Testing/FarmerBD_Stage3_API.postman_collection.json) |

The contract tests (`test/contract.e2e-spec.ts`) fail if `docs/openapi.json` or `docs/API.md` drift from the running
code, or if any document mentions an `/api/...` path that does not exist.

## Base URL

- Local: `http://localhost:3000/api`
- Deployed (Render): `https://farmerbd-backend.onrender.com/api`. Swagger is off there unless `SWAGGER_ENABLED=true`

## Groups (165 operations)

auth · farmers / buyers / transporters profiles · categories · products, images, compare, related · public farmer pages ·
wishlist · cart · checkout, buy-now, checkout groups · orders, timeline · farmer orders · deliveries, jobs, earnings ·
fuel prices, fare estimate · payments callbacks · subscriptions · analytics · reports · reviews · product reports ·
notifications · chat · admin (dashboard, users, verification, products, reviews, reports, orders, deliveries, payments,
categories, fuel, delivery settings, plans, subscriptions, analytics, reports) · health.
