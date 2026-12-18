import { createHmac } from 'node:crypto';
import { collectRouteAccess } from '../src/openapi.js';
import { ADMIN, bearer, createTestApp, login, resetDatabase, sendStripeWebhook, stripeEvent, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

const SECRET = 'test-only-secret-that-is-at-least-32-characters-long';
const ZERO_UUID = '00000000-0000-4000-8000-000000000000';

/** Hand-made HS256 JWT so we can test expired, forged and tampered tokens. */
function jwt(payload: Record<string, unknown>, secret = SECRET): string {
  const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

type Op = { method: 'get' | 'post' | 'patch' | 'put' | 'delete'; path: string; operationId: string };

describe('Security (e2e)', () => {
  let t: TestApp;
  let w: World;
  let ops: Op[];

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
    const spec = (await t.http.get('/api/docs-json')).body as { paths: Record<string, Record<string, { operationId: string }>> };
    ops = Object.entries(spec.paths).flatMap(([path, item]) =>
      Object.entries(item).map(([method, op]) => ({ method: method as Op['method'], path, operationId: op.operationId })),
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  const concrete = (path: string) => path.replace(/\{[^}]+\}/g, ZERO_UUID);
  const call = (op: Op, token?: string) => {
    const req = t.http[op.method](concrete(op.path));
    return token ? req.set(bearer(token)) : req;
  };

  describe('authentication', () => {
    it('every protected route answers 401 without a token, in the standard error format', async () => {
      const access = collectRouteAccess(t.app);
      const protectedOps = ops.filter((op) => access.get(op.operationId)?.authenticated);
      expect(protectedOps.length).toBeGreaterThan(130);
      for (const op of protectedOps) {
        const res = await call(op);
        expect(res.status, `${op.method.toUpperCase()} ${op.path}`).toBe(401);
        expect(res.body).toMatchObject({ success: false, statusCode: 401 });
      }
    });

    it('rejects malformed, forged, tampered and expired tokens', async () => {
      const me = await t.http.get('/api/auth/me').set(bearer(w.buyerA.token));
      const claims = { id: me.body.data.id, email: me.body.data.email, role: 'BUYER', tv: 0 };
      const now = Math.floor(Date.now() / 1000);
      const bad = {
        garbage: 'not-a-jwt',
        wrongSecret: jwt({ ...claims, iat: now, exp: now + 600 }, 'some-other-secret-value-that-is-long-enough'),
        expired: jwt({ ...claims, iat: now - 7200, exp: now - 3600 }),
        noneAlg: `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ ...claims, exp: now + 600 })).toString('base64url')}.`,
        tampered: w.buyerA.token.replace(/\.([^.]+)\./, (_m, body: string) => {
          const decoded = JSON.parse(Buffer.from(body, 'base64url').toString()) as Record<string, unknown>;
          return `.${Buffer.from(JSON.stringify({ ...decoded, role: 'ADMIN' })).toString('base64url')}.`;
        }),
        unknownUser: jwt({ ...claims, id: ZERO_UUID, iat: now, exp: now + 600 }),
      };
      for (const [name, token] of Object.entries(bad)) {
        const res = await t.http.get('/api/auth/me').set(bearer(token));
        expect(res.status, name).toBe(401);
      }
      // A correctly signed, unexpired token works (proves the forgeries failed for the right reason).
      expect((await t.http.get('/api/auth/me').set(bearer(jwt({ ...claims, iat: now, exp: now + 600 })))).status).toBe(200);
    });

    it('a role claim in the token cannot grant admin access', async () => {
      const me = await t.http.get('/api/auth/me').set(bearer(w.buyerB.token));
      const now = Math.floor(Date.now() / 1000);
      const forgedAdmin = jwt({ id: me.body.data.id, email: me.body.data.email, role: 'ADMIN', tv: 0, iat: now, exp: now + 600 });
      expect((await t.http.get('/api/admin/users').set(bearer(forgedAdmin))).status).toBe(403);
    });

    it('logout ends every session; logging in again works', async () => {
      const s1 = await login(t, w.transporterB.email, w.transporterB.password);
      const s2 = await login(t, w.transporterB.email, w.transporterB.password);
      expect((await t.http.post('/api/auth/logout').set(bearer(s1))).status).toBe(200);
      expect((await t.http.get('/api/auth/me').set(bearer(s1))).status).toBe(401);
      expect((await t.http.get('/api/auth/me').set(bearer(s2))).status).toBe(401);
      expect((await t.http.get('/api/auth/me').set(bearer(w.transporterB.token))).status).toBe(401);
      w.transporterB.token = await login(t, w.transporterB.email, w.transporterB.password);
      expect((await t.http.get('/api/auth/me').set(bearer(w.transporterB.token))).status).toBe(200);
    });

    it('changing the password ends other sessions and returns a fresh token', async () => {
      const other = await login(t, w.buyerB.email, w.buyerB.password);
      const res = await t.http.patch('/api/auth/password').set(bearer(w.buyerB.token)).send({ currentPassword: w.buyerB.password, newPassword: 'N3w!Passw0rd' });
      expect(res.status).toBe(200);
      expect(typeof res.body.data.accessToken).toBe('string');
      expect((await t.http.get('/api/auth/me').set(bearer(other))).status).toBe(401);
      expect((await t.http.get('/api/auth/me').set(bearer(res.body.data.accessToken))).status).toBe(200);
      expect((await t.http.post('/api/auth/login').send({ email: w.buyerB.email, password: w.buyerB.password })).status).toBe(401);
      w.buyerB.password = 'N3w!Passw0rd';
      w.buyerB.token = res.body.data.accessToken;
    });

    it('a suspended user is locked out immediately, including existing tokens', async () => {
      const users = await t.http.get(`/api/admin/users?search=${encodeURIComponent(w.farmerB.email)}`).set(bearer(w.admin));
      const id = users.body.data.find((u: { email: string }) => u.email === w.farmerB.email)?.id ?? w.farmerB.userId;
      expect((await t.http.patch(`/api/admin/users/${id}/status`).set(bearer(w.admin)).send({ status: 'SUSPENDED', reason: 'Security test' })).status).toBe(200);
      expect((await t.http.get('/api/farmers/me').set(bearer(w.farmerB.token))).status).toBe(403);
      expect((await t.http.post('/api/auth/login').send({ email: w.farmerB.email, password: w.farmerB.password })).status).toBe(403);
      expect((await t.http.get(`/api/products/${w.productB}`)).status).toBe(404);
      expect((await t.http.patch(`/api/admin/users/${id}/status`).set(bearer(w.admin)).send({ status: 'ACTIVE' })).status).toBe(200);
      expect((await t.http.get('/api/farmers/me').set(bearer(w.farmerB.token))).status).toBe(200);
    });

    it('login does not reveal whether an email exists', async () => {
      const unknown = await t.http.post('/api/auth/login').send({ email: 'nobody@example.com', password: 'Wr0ng!pass' });
      const wrongPass = await t.http.post('/api/auth/login').send({ email: w.buyerA.email, password: 'Wr0ng!pass' });
      expect(unknown.status).toBe(401);
      expect(wrongPass.status).toBe(401);
      expect(unknown.body.message).toBe(wrongPass.body.message);
    });
  });

  describe('role isolation', () => {
    it('every role-restricted route answers 403 to every other role', async () => {
      const access = collectRouteAccess(t.app);
      const tokens: Record<string, string> = {
        FARMER: w.farmerA.token,
        BUYER: w.buyerA.token,
        TRANSPORTER: w.transporterA.token,
        ADMIN: w.admin,
      };
      let checked = 0;
      for (const op of ops) {
        const rule = access.get(op.operationId);
        if (!rule?.authenticated || rule.roles.length === 0) continue;
        for (const role of Object.keys(tokens).filter((r) => !rule.roles.includes(r))) {
          const res = await call(op, tokens[role]);
          expect(res.status, `${role} -> ${op.method.toUpperCase()} ${op.path}`).toBe(403);
          checked += 1;
        }
      }
      expect(checked).toBeGreaterThan(300);
    });
  });

  describe('ownership (IDOR)', () => {
    const denied = (status: number) => [403, 404].includes(status);

    it('a buyer cannot see or act on another buyer\'s order, address or checkout', async () => {
      const b = bearer(w.buyerB.token);
      expect(denied((await t.http.get(`/api/orders/${w.orderA}`).set(b)).status)).toBe(true);
      expect(denied((await t.http.get(`/api/orders/${w.orderA}/timeline`).set(b)).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/orders/${w.orderA}/cancel`).set(b).send({ reason: 'x' })).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/orders/${w.orderA}/confirm-delivery`).set(b)).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/buyers/me/addresses/${w.addressA}`).set(b).send({ label: 'Hacked' })).status)).toBe(true);
      expect(denied((await t.http.delete(`/api/buyers/me/addresses/${w.addressA}`).set(b)).status)).toBe(true);
      const checkout = await t.http.post('/api/orders/buy-now').set(b).send({ productId: w.productA, quantity: 1, addressId: w.addressA, paymentMethod: 'CASH_ON_DELIVERY' });
      expect([400, 403, 404]).toContain(checkout.status);
      const [addr] = await t.ds.query('SELECT label FROM delivery_addresses WHERE id = $1', [w.addressA]);
      expect(addr.label).toBe('Home');
    });

    it('a farmer cannot see or change another farmer\'s products or orders', async () => {
      const f = bearer(w.farmerB.token);
      expect(denied((await t.http.get(`/api/farmers/me/products/${w.productA}`).set(f)).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/products/${w.productA}`).set(f).send({ pricePerUnit: 1 })).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/products/${w.productA}/stock`).set(f).send({ availableQuantity: 0 })).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/products/${w.productA}/status`).set(f).send({ status: 'ARCHIVED' })).status)).toBe(true);
      expect(denied((await t.http.delete(`/api/products/${w.productA}`).set(f)).status)).toBe(true);
      expect(denied((await t.http.get(`/api/orders/${w.orderA}`).set(f)).status)).toBe(true);
      const [p] = await t.ds.query('SELECT price_per_unit, status FROM products WHERE id = $1', [w.productA]);
      expect(Number(p.price_per_unit)).toBe(40);
      expect(p.status).toBe('ACTIVE');
      const fa = bearer(w.farmerA.token);
      expect(denied((await t.http.patch(`/api/orders/${w.orderB}/accept`).set(fa)).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/orders/${w.orderB}/reject`).set(fa).send({ reason: 'x' })).status)).toBe(true);
      const list = await t.http.get('/api/farmers/me/orders').set(fa);
      expect(list.body.data.map((o: { id: string }) => o.id)).not.toContain(w.orderB);
    });

    it('a transporter cannot see or update another transporter\'s delivery', async () => {
      const tb = bearer(w.transporterB.token);
      expect(denied((await t.http.get(`/api/deliveries/${w.deliveryA}`).set(tb)).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/deliveries/${w.deliveryA}/status`).set(tb).send({ status: 'PICKED_UP' })).status)).toBe(true);
      expect(denied((await t.http.patch(`/api/deliveries/${w.deliveryA}/decline`).set(tb).send({ reason: 'x' })).status)).toBe(true);
      expect(denied((await t.http.get(`/api/orders/${w.orderA}`).set(tb)).status)).toBe(true);
      const mine = await t.http.get('/api/transporters/me/deliveries').set(tb);
      expect(mine.body.data).toHaveLength(0);
      const [d] = await t.ds.query('SELECT status FROM deliveries WHERE id = $1', [w.deliveryA]);
      expect(d.status).toBe('ASSIGNED');
    });

    it('farmer analytics and reports only ever show the caller\'s own data', async () => {
      const a = await t.http.get(`/api/analytics/me/overview?farmerId=${ZERO_UUID}`).set(bearer(w.farmerA.token));
      const b = await t.http.get('/api/analytics/me/overview').set(bearer(w.farmerB.token));
      expect(a.status).toBe(200);
      expect(JSON.stringify(a.body.data)).not.toContain('World Farm B');
      expect(JSON.stringify(b.body.data)).not.toContain('World Farm A');
      const report = await t.http.get('/api/reports/me/inventory?preset=THIS_MONTH').set(bearer(w.farmerB.token));
      expect(JSON.stringify(report.body.data)).not.toContain('World Farm A Potato');
    });
  });

  describe('mass assignment', () => {
    it('server-owned fields are rejected on every self-service update', async () => {
      const cases: Array<[string, string, Record<string, unknown>]> = [
        [w.farmerA.token, '/api/farmers/me', { verificationStatus: 'VERIFIED' }],
        [w.farmerA.token, '/api/farmers/me', { userId: ZERO_UUID }],
        [w.transporterA.token, '/api/transporters/me', { verificationStatus: 'VERIFIED' }],
        [w.buyerA.token, '/api/buyers/me', { role: 'ADMIN' }],
        [w.farmerA.token, `/api/products/${w.productA}`, { moderationStatus: 'VISIBLE' }],
        [w.farmerA.token, `/api/products/${w.productA}`, { farmerId: ZERO_UUID }],
      ];
      for (const [token, path, body] of cases) {
        const res = await t.http.patch(path).set(bearer(token)).send(body);
        expect(res.status, `${path} ${Object.keys(body)[0]}`).toBe(400);
      }
      const reg = await t.http.post('/api/auth/register').send({ fullName: 'Evil', email: 'evil@example.com', phone: '01799999999', password: 'Passw0rd!x', role: 'ADMIN' });
      expect(reg.status).toBe(400);
      const [{ count }] = await t.ds.query(`SELECT COUNT(*)::int AS count FROM users WHERE role = 'ADMIN'`);
      expect(count).toBe(1);
    });
  });

  describe('moderation cannot be bypassed', () => {
    it('a product blocked by admin stays hidden even if the farmer republishes it', async () => {
      const block = await t.http.patch(`/api/admin/products/${w.productB}/moderation`).set(bearer(w.admin)).send({ moderationStatus: 'BLOCKED', reason: 'Misleading listing' });
      expect(block.status).toBe(200);
      await t.http.patch(`/api/products/${w.productB}/status`).set(bearer(w.farmerB.token)).send({ status: 'ACTIVE' });
      expect((await t.http.get(`/api/products/${w.productB}`)).status).toBe(404);
      const list = await t.http.get('/api/products?limit=50');
      expect(list.body.data.map((p: { id: string }) => p.id)).not.toContain(w.productB);
      expect([400, 404, 409]).toContain((await t.http.post('/api/cart/items').set(bearer(w.buyerA.token)).send({ productId: w.productB, quantity: 1 })).status);
      const compare = await t.http.get(`/api/products/compare?ids=${w.productA},${w.productB}`);
      expect(compare.body.data.products.map((p: { id: string }) => p.id)).toEqual([w.productA]);
      expect(compare.body.data.unavailable).toEqual([w.productB]);
      await t.http.patch(`/api/admin/products/${w.productB}/moderation`).set(bearer(w.admin)).send({ moderationStatus: 'VISIBLE', reason: 'Fixed' });
    });
  });

  describe('payment trust', () => {
    it('callbacks for unknown transactions change nothing and never trust the posted status', async () => {
      const before = await t.ds.query(`SELECT COUNT(*)::int AS n FROM payment_transactions WHERE status = 'SUCCESS'`);
      for (const kind of ['success', 'ipn']) {
        const res = await t.http.post(`/api/payments/sslcommerz/${kind}`).type('form').send({ tran_id: 'FBD-FORGED-1', val_id: 'forged', status: 'VALID', amount: '1.00', currency: 'BDT' });
        expect([200, 303]).toContain(res.status);
      }
      const forgedReturn = await t.http.get('/api/payments/stripe/return?tran_id=FBD-FORGED-1&session_id=cs_test_forged');
      expect(forgedReturn.status).toBe(303);
      const after = await t.ds.query(`SELECT COUNT(*)::int AS n FROM payment_transactions WHERE status = 'SUCCESS'`);
      expect(after[0].n).toBe(before[0].n);
    });

    it('Stripe webhooks need a valid signature: unsigned, wrong-secret, stale and tampered calls are refused', async () => {
      const online = await t.http.post('/api/orders/buy-now').set(bearer(w.buyerA.token)).send({ productId: w.productA, quantity: 1, addressId: w.addressA, paymentMethod: 'STRIPE' });
      expect(online.status).toBe(201);
      const tranId = online.body.data.payment.tranId as string;
      t.gateway.approve(tranId, 'cs_test_SIG1', Number(online.body.data.checkoutGroup.grandTotal));
      const event = stripeEvent('checkout.session.completed', tranId, 'cs_test_SIG1');
      const body = JSON.stringify(event);

      const unsigned = await t.http.post('/api/payments/stripe/webhook').set('Content-Type', 'application/json').send(body);
      expect(unsigned.status).toBe(400);
      expect(unsigned.body.code).toBe('INVALID_SIGNATURE');
      expect((await sendStripeWebhook(t, event, 'whsec_someOtherSecret')).status).toBe(400);
      const { stripeSignatureHeader } = await import('../src/payments/stripe-webhook.js');
      const stale = await t.http.post('/api/payments/stripe/webhook').set('Content-Type', 'application/json')
        .set('Stripe-Signature', stripeSignatureHeader('whsec_testOnlyNotARealSecret', body, Math.floor(Date.now() / 1000) - 3600)).send(body);
      expect(stale.status).toBe(400);
      const tampered = await t.http.post('/api/payments/stripe/webhook').set('Content-Type', 'application/json')
        .set('Stripe-Signature', stripeSignatureHeader('whsec_testOnlyNotARealSecret', body)).send(body.replace('cs_test_SIG1', 'cs_test_SIG2'));
      expect(tampered.status).toBe(400);
      const [pending] = await t.ds.query('SELECT status FROM payment_transactions WHERE tran_id = $1', [tranId]);
      expect(pending.status).toBe('INITIATED');

      const ok = await sendStripeWebhook(t, event);
      expect(ok.status).toBe(200);
      expect(ok.body.data.note).toBe('SUCCESS');
    });

    it('a signed webhook for a session Stripe says is unpaid does not mark anything paid', async () => {
      const online = await t.http.post('/api/orders/buy-now').set(bearer(w.buyerA.token)).send({ productId: w.productA, quantity: 1, addressId: w.addressA, paymentMethod: 'STRIPE' });
      const tranId = online.body.data.payment.tranId as string;
      // The event claims "paid" but the server-side lookup (fake gateway) has no such paid session.
      const res = await sendStripeWebhook(t, stripeEvent('checkout.session.completed', tranId, 'cs_test_NOTPAID'));
      expect(res.status).toBe(200);
      const [tx] = await t.ds.query('SELECT status FROM payment_transactions WHERE tran_id = $1', [tranId]);
      expect(tx.status).toBe('INITIATED');
    });

    it('a buyer cannot read or pay another buyer\'s checkout group', async () => {
      const online = await t.http.post('/api/orders/buy-now').set(bearer(w.buyerA.token)).send({ productId: w.productA, quantity: 1, addressId: w.addressA, paymentMethod: 'STRIPE' });
      expect(online.status).toBe(201);
      const groupId = online.body.data.checkoutGroup.id;
      expect([403, 404]).toContain((await t.http.get(`/api/checkout-groups/${groupId}`).set(bearer(w.buyerB.token))).status);
      expect([403, 404]).toContain((await t.http.post(`/api/checkout-groups/${groupId}/pay`).set(bearer(w.buyerB.token))).status);
    });
  });

  describe('no sensitive data leaks', () => {
    it('auth responses never contain password hashes or token versions', async () => {
      const res = await t.http.post('/api/auth/login').send({ email: ADMIN.email, password: ADMIN.password });
      const text = JSON.stringify(res.body) + JSON.stringify((await t.http.get('/api/auth/me').set(bearer(w.admin))).body);
      expect(text).not.toMatch(/password|\$2[aby]\$|tokenVersion|token_version/i);
      const users = await t.http.get('/api/admin/users?limit=50').set(bearer(w.admin));
      expect(JSON.stringify(users.body)).not.toMatch(/\$2[aby]\$|passwordHash|"password"|tokenVersion/);
      for (const path of ['/api/admin/transporters?limit=50', '/api/admin/farmers?limit=50', '/api/admin/orders?limit=50']) {
        expect(JSON.stringify((await t.http.get(path).set(bearer(w.admin))).body), path).not.toMatch(/\$2[aby]\$|passwordHash|"password"|tokenVersion/);
      }
    });

    it('public product and farmer pages never show farmer phone, email or street address', async () => {
      const detail = await t.http.get(`/api/products/${w.productA}`);
      const farmerId = detail.body.data.farmer?.id ?? detail.body.data.farmerId;
      const profile = await t.http.get(`/api/farmers/${farmerId}/public-profile`);
      const list = await t.http.get('/api/products?limit=50');
      for (const body of [detail.body, profile.body, list.body]) {
        const text = JSON.stringify(body);
        expect(text).not.toContain(w.farmerA.email);
        expect(text).not.toContain('Secret Lane 7');
        expect(text).not.toMatch(/"phone"/);
      }
    });

    it('errors carry no stack traces or SQL', async () => {
      const res = await t.http.get('/api/products/not-a-uuid');
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|node_modules|SELECT |QueryFailedError/);
      const missing = await t.http.get('/api/does-not-exist');
      expect(missing.status).toBe(404);
      expect(missing.body).toMatchObject({ success: false, statusCode: 404 });
    });

    it('search input is treated as text, never as SQL', async () => {
      for (const q of ["' OR 1=1 --", '%', '_', "'; DROP TABLE users; --"]) {
        const res = await t.http.get(`/api/products?search=${encodeURIComponent(q)}`);
        expect(res.status).toBe(200);
        expect(res.body.data).toHaveLength(0);
      }
      const [{ n }] = await t.ds.query('SELECT COUNT(*)::int AS n FROM users');
      expect(n).toBeGreaterThan(1);
    });
  });
});
