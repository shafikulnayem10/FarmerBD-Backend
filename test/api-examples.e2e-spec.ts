import { writeFileSync } from 'node:fs';
import { bearer, createTestApp, resetDatabase, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

/**
 * Records REAL request/response pairs from the running API.
 * Always checks the status codes; with WRITE_API_EXAMPLES=1 it also rewrites
 * docs/05-backend/API_REQUEST_RESPONSE_EXAMPLES.md (ids/tokens shortened).
 */
interface Example {
  title: string;
  note?: string;
  method: string;
  path: string;
  auth?: string;
  body?: unknown;
  status: number;
  response: unknown;
}

const examples: Example[] = [];

function shorten(value: unknown, depth = 0): unknown {
  if (Array.isArray(value)) return value.slice(0, depth === 0 ? 2 : 1).map((v) => shorten(v, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shorten(v, depth + 1)]));
  }
  if (typeof value === 'string' && /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(value)) return 'eyJhbGciOiJIUzI1NiIs...';
  return value;
}

describe('API examples (recorded from the real API)', () => {
  let t: TestApp;
  let w: World;

  async function record(e: Omit<Example, 'status' | 'response'>, token?: string, expected = 200) {
    let req = (t.http as unknown as Record<string, (p: string) => ReturnType<TestApp['http']['get']>>)[e.method.toLowerCase()](e.path);
    if (token) req = req.set(bearer(token));
    const res = await (e.body !== undefined ? req.send(e.body as object) : req);
    expect(res.status, `${e.method} ${e.path}`).toBe(expected);
    examples.push({ ...e, status: res.status, response: shorten(res.body) });
    return res;
  }

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
  });

  afterAll(async () => {
    if (process.env.WRITE_API_EXAMPLES === '1') {
      let md = '# API request and response examples\n\n';
      md += 'Recorded from the real API by `test/api-examples.e2e-spec.ts` (`WRITE_API_EXAMPLES=1 npm run test:e2e -- test/api-examples.e2e-spec.ts`).\n';
      md += 'Arrays are cut to the first item(s) and tokens are shortened; everything else is exactly what the server returned.\n\n';
      md += examples.map((e) => `- [${e.title}](#${e.title.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')})`).join('\n') + '\n';
      for (const e of examples) {
        md += `\n## ${e.title}\n\n`;
        if (e.note) md += `${e.note}\n\n`;
        md += `\`${e.method} ${e.path}\`${e.auth ? ` - token: ${e.auth}` : ' - no token'} -> **${e.status}**\n\n`;
        if (e.body !== undefined) md += 'Request body:\n\n```json\n' + JSON.stringify(e.body, null, 2) + '\n```\n\n';
        md += 'Response:\n\n```json\n' + JSON.stringify(e.response, null, 2) + '\n```\n';
      }
      writeFileSync('docs/05-backend/API_REQUEST_RESPONSE_EXAMPLES.md', md);
    }
    await t?.close();
  });

  it('records the main flows', async () => {
    await record({ title: 'Register', method: 'POST', path: '/api/auth/register', body: { fullName: 'Rahima Begum', email: 'rahima@example.com', phone: '01812345678', password: 'Str0ng!Pass', role: 'BUYER' } }, undefined, 201);
    await record({ title: 'Login', method: 'POST', path: '/api/auth/login', body: { email: 'rahima@example.com', password: 'Str0ng!Pass' } });
    await record({ title: 'Current user', method: 'GET', path: '/api/auth/me', auth: 'any role' }, w.buyerA.token);
    await record({ title: 'Categories', method: 'GET', path: '/api/categories' });
    await record({ title: 'Marketplace search', method: 'GET', path: '/api/products?search=potato&sort=price_asc&limit=2' });
    await record({ title: 'Product details', method: 'GET', path: `/api/products/${w.productA}` });
    await record({ title: 'Compare products', method: 'GET', path: `/api/products/compare?ids=${w.productA},${w.productB}` });
    await record({ title: 'Add to cart', method: 'POST', path: '/api/cart/items', auth: 'BUYER', body: { productId: w.productA, quantity: 10 } }, w.buyerB.token, 201);
    await record({ title: 'Cart with delivery quote', note: 'Pass `addressId` to get delivery fees. `deliveryFee` is null with `deliveryErrorCode` when it cannot be quoted.', method: 'GET', path: `/api/cart?addressId=${w.addressB}`, auth: 'BUYER' }, w.buyerB.token);
    await record({ title: 'Checkout (cash on delivery)', method: 'POST', path: '/api/orders/checkout', auth: 'BUYER', body: { addressId: w.addressB, paymentMethod: 'CASH_ON_DELIVERY' } }, w.buyerB.token, 201);
    await record({ title: 'Buy now (online payment)', note: 'Redirect the browser to `data.payment.gatewayUrl`. After payment Stripe sends the browser to the API, which redirects to `FRONTEND_URL/payment/result?group=<checkoutGroupId>`.', method: 'POST', path: '/api/orders/buy-now', auth: 'BUYER', body: { productId: w.productB, quantity: 2, addressId: w.addressA, paymentMethod: 'STRIPE' } }, w.buyerA.token, 201);
    const groups = await t.http.get('/api/buyers/me/checkout-groups').set(bearer(w.buyerA.token));
    await record({ title: 'Payment result (checkout group)', note: 'Poll this on the payment result page.', method: 'GET', path: `/api/checkout-groups/${groups.body.data[0].id}`, auth: 'BUYER' }, w.buyerA.token);
    await record({ title: 'Order details', method: 'GET', path: `/api/orders/${w.orderA}`, auth: 'BUYER / FARMER / TRANSPORTER / ADMIN (own only)' }, w.buyerA.token);
    await record({ title: 'Order timeline', method: 'GET', path: `/api/orders/${w.orderA}/timeline`, auth: 'owner' }, w.buyerA.token);
    await record({ title: 'Farmer order list', method: 'GET', path: '/api/farmers/me/orders?limit=1', auth: 'FARMER' }, w.farmerA.token);
    await record({ title: 'Business rule error (invalid transition)', method: 'PATCH', path: `/api/orders/${w.orderB}/status`, auth: 'FARMER', body: { status: 'READY_FOR_PICKUP' } }, w.farmerB.token, 409);
    await record({ title: 'Farmer accepts an order', method: 'PATCH', path: `/api/orders/${w.orderB}/accept`, auth: 'FARMER' }, w.farmerB.token);
    await record({ title: 'Farmer moves an order forward', note: 'Allowed values: PREPARING (after ACCEPTED), READY_FOR_PICKUP (after PREPARING).', method: 'PATCH', path: `/api/orders/${w.orderB}/status`, auth: 'FARMER', body: { status: 'PREPARING' } }, w.farmerB.token);
    await t.http.patch(`/api/orders/${w.orderB}/status`).set(bearer(w.farmerB.token)).send({ status: 'READY_FOR_PICKUP' });
    await record({ title: 'Available delivery jobs', method: 'GET', path: '/api/transporters/me/available-jobs', auth: 'TRANSPORTER' }, w.transporterB.token);
    await record({ title: 'Delivery status update', method: 'PATCH', path: `/api/deliveries/${w.deliveryA}/status`, auth: 'TRANSPORTER', body: { status: 'PICKED_UP' } }, w.transporterA.token);
    await record({ title: 'Transporter earnings', method: 'GET', path: '/api/transporters/me/earnings', auth: 'TRANSPORTER' }, w.transporterA.token);
    await record({ title: 'Subscription plans', method: 'GET', path: '/api/subscriptions/plans' });
    await record({ title: 'My subscription', method: 'GET', path: '/api/subscriptions/me', auth: 'FARMER' }, w.farmerA.token);
    await record({ title: 'Analytics overview (FREE)', method: 'GET', path: '/api/analytics/me/overview', auth: 'FARMER' }, w.farmerA.token);
    await record({ title: 'Premium-only endpoint for a FREE farmer', method: 'GET', path: '/api/analytics/me/sales', auth: 'FARMER (FREE)' }, w.farmerA.token, 403);
    await record({ title: 'Notifications unread count', method: 'GET', path: '/api/notifications/unread-count', auth: 'any role' }, w.farmerA.token);
    await record({ title: 'Admin dashboard', method: 'GET', path: '/api/admin/dashboard', auth: 'ADMIN' }, w.admin);
    await record({ title: 'Validation error', method: 'POST', path: '/api/auth/register', body: { email: 'not-an-email', role: 'ADMIN' } }, undefined, 400);
    await record({ title: 'Missing token', method: 'GET', path: '/api/cart' }, undefined, 401);
    await record({ title: 'Wrong role', method: 'GET', path: '/api/admin/users', auth: 'BUYER' }, w.buyerA.token, 403);
    await record({ title: 'Logout (all devices)', method: 'POST', path: '/api/auth/logout', auth: 'any role' }, w.transporterB.token);
    expect(examples.length).toBeGreaterThan(25);
  });
});
