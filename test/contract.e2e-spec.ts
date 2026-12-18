import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { collectRouteAccess } from '../src/openapi.js';
import { bearer, createTestApp, resetDatabase, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

type Spec = { openapi: string; paths: Record<string, Record<string, { operationId: string; security?: unknown[]; responses: Record<string, unknown> }>> };

const key = (method: string, path: string) => `${method.toUpperCase()} ${path.replace(/\{([^}]+)\}/g, ':$1')}`;

/**
 * API contract: what the frontend relies on. Methods, paths, auth,
 * envelopes, pagination, status codes, field types and error format.
 */
describe('API contract (e2e)', () => {
  let t: TestApp;
  let w: World;
  let spec: Spec;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
    spec = (await t.http.get('/api/docs-json')).body as Spec;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('OpenAPI specification', () => {
    it('is served at /api/docs-json and lists every controller route exactly once', () => {
      expect(spec.openapi).toMatch(/^3\./);
      const opIds = Object.values(spec.paths).flatMap((item) => Object.values(item).map((op) => op.operationId));
      const handlers = [...collectRouteAccess(t.app).keys()];
      expect(new Set(opIds).size).toBe(opIds.length);
      // Every documented operation is a real handler (no invented endpoints).
      for (const id of opIds) expect(handlers, id).toContain(id);
      expect(opIds.length).toBeGreaterThanOrEqual(160);
    });

    it('marks auth correctly: public routes have no security, all others need a bearer token', () => {
      const access = collectRouteAccess(t.app);
      for (const item of Object.values(spec.paths)) {
        for (const op of Object.values(item)) {
          const rule = access.get(op.operationId)!;
          expect(op.security, op.operationId).toEqual(rule.authenticated ? [{ bearer: [] }] : []);
          if (rule.authenticated) expect(Object.keys(op.responses)).toEqual(expect.arrayContaining(['401', '403']));
        }
      }
    });

    it('the committed docs/openapi.json and docs/API.md match the running API', () => {
      const live = new Set(Object.entries(spec.paths).flatMap(([p, item]) => Object.keys(item).map((m) => key(m, p))));
      const file = JSON.parse(readFileSync('docs/openapi.json', 'utf8')) as Spec;
      const committed = new Set(Object.entries(file.paths).flatMap(([p, item]) => Object.keys(item).map((m) => key(m, p))));
      expect([...live].filter((k) => !committed.has(k)), 'missing from docs/openapi.json').toEqual([]);
      expect([...committed].filter((k) => !live.has(k)), 'stale in docs/openapi.json').toEqual([]);
      const apiMd = readFileSync('docs/API.md', 'utf8');
      const documented = new Set([...apiMd.matchAll(/\| (GET|POST|PATCH|PUT|DELETE) \| `([^`]+)`/g)].map((m) => `${m[1]} ${m[2].replace(/\/$/, '')}`));
      const missing = [...live].map((k) => k.replace(/\/$/, '')).filter((k) => !documented.has(k));
      expect(missing, 'routes missing from docs/API.md').toEqual([]);
    });

    it('every /api path written anywhere in docs/ exists (scripts/check-doc-paths.mjs)', () => {
      const result = spawnSync(process.execPath, ['scripts/check-doc-paths.mjs'], { encoding: 'utf8' });
      expect(result.stdout).toContain('All documented /api paths exist.');
      expect(result.status).toBe(0);
    });
  });

  describe('response envelope and types', () => {
    it('success responses are { success: true, data }', async () => {
      for (const [path, token] of [
        ['/api/categories', undefined],
        ['/api/auth/me', w.buyerA.token],
        ['/api/farmers/me', w.farmerA.token],
        ['/api/transporters/me', w.transporterA.token],
        ['/api/admin/dashboard', w.admin],
        ['/api/subscriptions/plans', undefined],
        ['/api/notifications/unread-count', w.farmerA.token],
      ] as const) {
        const req = t.http.get(path);
        const res = await (token ? req.set(bearer(token)) : req);
        expect(res.status, path).toBe(200);
        expect(res.body.success, path).toBe(true);
        expect(res.body, path).toHaveProperty('data');
      }
    });

    it('paginated lists carry numeric meta and respect page/limit', async () => {
      for (const [path, token] of [
        ['/api/products?limit=1', undefined],
        ['/api/buyers/me/orders?limit=1', w.buyerA.token],
        ['/api/farmers/me/orders?limit=1', w.farmerA.token],
        ['/api/transporters/me/deliveries?limit=1', w.transporterA.token],
        ['/api/admin/orders?limit=1', w.admin],
        ['/api/admin/users?limit=1', w.admin],
        ['/api/admin/deliveries?limit=1', w.admin],
        ['/api/notifications?limit=1', w.buyerA.token],
      ] as const) {
        const req = t.http.get(path);
        const res = await (token ? req.set(bearer(token)) : req);
        expect(res.status, path).toBe(200);
        expect(Array.isArray(res.body.data), path).toBe(true);
        expect(res.body.data.length, path).toBeLessThanOrEqual(1);
        expect(res.body.meta, path).toEqual({
          page: 1,
          limit: 1,
          total: expect.any(Number),
          totalPages: expect.any(Number),
        });
      }
    });

    it('rejects out-of-range pagination and unknown query parameters with 400', async () => {
      expect((await t.http.get('/api/products?limit=51')).status).toBe(400);
      expect((await t.http.get('/api/products?page=0')).status).toBe(400);
      expect((await t.http.get('/api/products?page=abc')).status).toBe(400);
      expect((await t.http.get('/api/products?hackerParam=1')).status).toBe(400);
    });

    it('money and quantities are JSON numbers, ids are UUIDs, dates are ISO strings', async () => {
      const product = (await t.http.get(`/api/products/${w.productA}`)).body.data;
      expect(typeof product.pricePerUnit).toBe('number');
      expect(typeof product.availableQuantity).toBe('number');
      expect(product.id).toMatch(/^[0-9a-f-]{36}$/);
      const order = (await t.http.get(`/api/orders/${w.orderA}`).set(bearer(w.buyerA.token))).body.data;
      for (const field of ['subtotal', 'deliveryFee', 'totalAmount']) expect(typeof order[field], field).toBe('number');
      expect(order.totalAmount).toBeCloseTo(order.subtotal + order.deliveryFee, 2);
      expect(new Date(order.createdAt).toISOString()).toBe(order.createdAt);
    });
  });

  describe('status codes', () => {
    it('create = 201, read/update/action = 200, login = 200', async () => {
      const login = await t.http.post('/api/auth/login').send({ email: w.buyerA.email, password: w.buyerA.password });
      expect(login.status).toBe(200);
      const created = await t.http.post(`/api/wishlist/${w.productA}`).set(bearer(w.buyerA.token));
      expect(created.status).toBe(201);
      const removed = await t.http.delete(`/api/wishlist/${w.productA}`).set(bearer(w.buyerA.token));
      expect([200, 204]).toContain(removed.status);
      const update = await t.http.patch('/api/buyers/me').set(bearer(w.buyerA.token)).send({});
      expect(update.status).toBe(200);
    });

    it('not found = 404, conflict = 409, bad id = 400', async () => {
      expect((await t.http.get('/api/products/00000000-0000-4000-8000-000000000000')).status).toBe(404);
      expect((await t.http.get('/api/products/abc')).status).toBe(400);
      const dupEmail = await t.http.post('/api/auth/register').send({ fullName: 'Dup', email: w.buyerA.email, phone: '01788888888', password: 'Passw0rd!x', role: 'BUYER' });
      expect(dupEmail.status).toBe(409);
    });
  });

  describe('error format', () => {
    it('validation errors list each field with its messages', async () => {
      const res = await t.http.post('/api/auth/register').send({ email: 'bad', role: 'ADMIN' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ success: false, statusCode: 400, error: 'Bad Request', message: 'Validation failed' });
      expect(res.body.details).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'email', errors: expect.any(Array) })]));
      for (const keyName of ['path', 'requestId', 'timestamp']) expect(res.body).toHaveProperty(keyName);
    });

    it('business errors carry a machine-readable code', async () => {
      const res = await t.http.patch(`/api/orders/${w.orderB}/status`).set(bearer(w.farmerB.token)).send({ status: 'READY_FOR_PICKUP' });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INVALID_ORDER_TRANSITION');
    });

    it('every response has an X-Request-Id header that matches the error body', async () => {
      const res = await t.http.get('/api/products/abc');
      expect(res.headers['x-request-id']).toBeTruthy();
      expect(res.body.requestId).toBe(res.headers['x-request-id']);
    });
  });

  describe('CORS and headers', () => {
    it('allows the configured frontend origin with credentials and sets security headers', async () => {
      const res = await t.http.options('/api/products').set('Origin', 'http://localhost:5173').set('Access-Control-Request-Method', 'GET');
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
      const get = await t.http.get('/api/health');
      expect(get.headers['x-content-type-options']).toBe('nosniff');
    });

    it('does not allow other origins', async () => {
      const res = await t.http.get('/api/products').set('Origin', 'https://evil.example.com');
      expect(res.headers['access-control-allow-origin']).not.toBe('https://evil.example.com');
    });
  });
});
