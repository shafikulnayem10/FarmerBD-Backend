import { Role } from '../src/common/enums/role.enum.js';
import { ToolRegistry } from '../src/chatbot/tools/tool-registry.js';
import { JobsService } from '../src/jobs/jobs.service.js';
import { ADMIN, bearer, createTestApp, login, registerAndLogin, resetDatabase, type TestApp } from './support/app.js';

/**
 * Executes every report, analytics endpoint and chatbot tool against real
 * data (so every hand-written SQL statement runs at least once), plus
 * concurrency and background-job checks.
 */
describe('reports, analytics, tools, concurrency and jobs (e2e)', () => {
  let t: TestApp;
  let admin: string;
  let farmerTokens: string[] = [];
  let buyer: string;
  let buyerB: string;
  let transporter: string;
  let addressId: string;
  const productIds: string[] = [];
  let categoryId: string;
  let farmerUserId: string;
  let buyerUserId: string;
  let transporterUserId: string;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    admin = await login(t, ADMIN.email, ADMIN.password);
    categoryId = (await t.http.get('/api/categories')).body.data[0].id;
    await t.http.post('/api/admin/fuel-prices').set(bearer(admin)).send({ fuelType: 'DIESEL', pricePerLiter: 100, effectiveFrom: '2026-01-01' });

    // Three verified farmers in different districts, each with a published product.
    const districts = [['Dhaka', 'Gazipur'], ['Rajshahi', 'Bogura'], ['Rajshahi', 'Rajshahi']];
    for (let i = 0; i < 3; i += 1) {
      const f = await registerAndLogin(t, 'FARMER', `Farmer ${i}`);
      farmerTokens.push(f.token);
      await t.http.patch('/api/farmers/me').set(bearer(f.token)).send({ farmName: `Farm ${i}`, division: districts[i][0], district: districts[i][1], upazila: 'Sadar', addressLine: 'Road' });
      const p = await t.http.post('/api/products').set(bearer(f.token)).send({ name: `Rice ${i}`, categoryId, unit: 'KG', pricePerUnit: 50 + i * 10, availableQuantity: 100, lowStockThreshold: 10 });
      productIds.push(p.body.data.id);
      await t.http.patch(`/api/products/${p.body.data.id}/status`).set(bearer(f.token)).send({ status: 'ACTIVE' });
    }
    const farmers = await t.http.get('/api/admin/farmers').set(bearer(admin));
    for (const row of farmers.body.data) {
      await t.http.patch(`/api/admin/farmers/${row.id}/verification`).set(bearer(admin)).send({ status: 'VERIFIED' });
    }
    buyer = (await registerAndLogin(t, 'BUYER', 'Buyer A')).token;
    buyerB = (await registerAndLogin(t, 'BUYER', 'Buyer B')).token;
    transporter = (await registerAndLogin(t, 'TRANSPORTER', 'Trans A')).token;
    await t.http
      .patch('/api/transporters/me')
      .set(bearer(transporter))
      .send({ vehicleType: 'TRUCK', vehicleNumber: 'RAJ-9999', capacityKg: 2000, licenseNumber: 'LIC-9999', baseDistrict: 'Bogura', serviceDistricts: ['Bogura', 'Dhaka'] });
    const addr = await t.http.post('/api/buyers/me/addresses').set(bearer(buyer)).send({ label: 'Home', recipientName: 'A', phone: '01912345679', division: 'Dhaka', district: 'Dhaka', upazila: 'Mirpur', addressLine: 'Road 9', isDefault: true });
    addressId = addr.body.data.id;
    [farmerUserId, buyerUserId, transporterUserId] = await Promise.all(
      [farmerTokens[0], buyer, transporter].map(async (tok) => (await t.http.get('/api/auth/me').set(bearer(tok))).body.data.id as string),
    );
  });

  afterAll(async () => {
    await t?.close();
  });

  it('never oversells under concurrent checkouts', async () => {
    const product = productIds[1];
    await t.http.patch(`/api/products/${product}/stock`).set(bearer(farmerTokens[1])).send({ availableQuantity: 12 });
    const attempts = await Promise.all(
      Array.from({ length: 6 }, () =>
        t.http.post('/api/orders/buy-now').set(bearer(buyer)).send({ productId: product, quantity: 5, addressId, paymentMethod: 'CASH_ON_DELIVERY' }),
      ),
    );
    const ok = attempts.filter((r) => r.status === 201).length;
    expect(ok).toBe(2);
    expect(attempts.filter((r) => r.status === 409).length).toBe(4);
    const [row] = await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [product]);
    expect(Number(row.available_quantity)).toBe(2);
  });

  it('auto-completes orders delivered more than 72 hours ago', async () => {
    const res = await t.http.post('/api/orders/buy-now').set(bearer(buyer)).send({ productId: productIds[0], quantity: 3, addressId, paymentMethod: 'CASH_ON_DELIVERY' });
    const orderId = res.body.data.orders[0].id;
    await t.ds.query(`UPDATE orders SET status = 'DELIVERED', delivered_at = now() - interval '73 hours' WHERE id = $1`, [orderId]);
    await t.app.get(JobsService).runAutoComplete();
    const [order] = await t.ds.query('SELECT status, completed_at FROM orders WHERE id = $1', [orderId]);
    expect(order.status).toBe('COMPLETED');
    expect(order.completed_at).not.toBeNull();
    const history = await t.http.get(`/api/orders/${orderId}/timeline`).set(bearer(buyer));
    expect(JSON.stringify(history.body.data)).toContain('COMPLETED');
  });

  it('admin grant stacks premium days and the sweep expires old rows', async () => {
    const farmers = await t.http.get('/api/admin/farmers').set(bearer(admin));
    const target = farmers.body.data.find((f: { farmName: string }) => f.farmName === 'Farm 0');
    const g1 = await t.http.post('/api/admin/subscriptions/grant').set(bearer(admin)).send({ farmerId: target.id, days: 10, reason: 'Pilot farmer' });
    expect(g1.status).toBe(201);
    const g2 = await t.http.post('/api/admin/subscriptions/grant').set(bearer(admin)).send({ farmerId: target.id, days: 5, reason: 'Extension' });
    expect(new Date(g2.body.data.startsAt).getTime()).toBe(new Date(g1.body.data.expiresAt).getTime());
    const me = await t.http.get('/api/subscriptions/me').set(bearer(farmerTokens[0]));
    expect(me.body.data.tier).toBe('PREMIUM');
    expect(me.body.data.upcoming).toHaveLength(1);
    await t.ds.query(`UPDATE farmer_subscriptions SET expires_at = now() - interval '1 hour', starts_at = now() - interval '2 days' WHERE id = $1`, [g1.body.data.id]);
    // Keep coverage contiguous: the stacked grant now starts where the first one ended.
    await t.ds.query(`UPDATE farmer_subscriptions SET starts_at = now() - interval '1 hour', expires_at = now() + interval '5 days' WHERE id = $1`, [g2.body.data.id]);
    const { SubscriptionsService } = await import('../src/subscriptions/subscriptions.service.js');
    const sweep = await t.app.get(SubscriptionsService).sweep();
    expect(sweep.expired).toBeGreaterThanOrEqual(1);
    const [row] = await t.ds.query('SELECT status FROM farmer_subscriptions WHERE id = $1', [g1.body.data.id]);
    expect(row.status).toBe('EXPIRED');
  });

  it('every premium analytics endpoint answers with the data-scope envelope', async () => {
    const tok = farmerTokens[0];
    const paths = [
      '/api/analytics/me/overview',
      '/api/analytics/me/inventory',
      '/api/analytics/me/reviews',
      '/api/analytics/me/sales?groupBy=month',
      '/api/analytics/me/products?sort=sellThrough',
      '/api/analytics/me/demand?window=60',
      `/api/analytics/me/price-trends?categoryId=${categoryId}&unit=KG`,
      `/api/analytics/me/seasonality?categoryId=${categoryId}`,
      '/api/analytics/me/recommendations',
    ];
    for (const path of paths) {
      const res = await t.http.get(path).set(bearer(tok));
      expect(res.status, path).toBe(200);
      expect(res.body.data.dataScope, path).toBe('FARMERBD_PLATFORM_ONLY');
    }
    const r5 = (await t.http.get('/api/analytics/me/recommendations').set(bearer(tok))).body.data.recommendations;
    expect(Array.isArray(r5)).toBe(true);
  });

  it('price benchmarks hide weeks with fewer than 3 farmers', async () => {
    const res = await t.http.get(`/api/analytics/me/price-trends?categoryId=${categoryId}&unit=KG`).set(bearer(farmerTokens[0]));
    for (const week of res.body.data.weeks) {
      if (week.hidden) expect(week.medianPrice).toBeNull();
    }
    expect(JSON.stringify(res.body.data)).not.toMatch(/Farm 1|Farm 2/);
  });

  it('every report runs (JSON and CSV) for its roles', async () => {
    const period = 'preset=THIS_MONTH';
    for (const path of ['sales', 'inventory', 'stock-adjustments']) {
      const res = await t.http.get(`/api/reports/me/${path}?${period}`).set(bearer(farmerTokens[0]));
      expect(res.status, path).toBe(200);
      expect(res.body.data.timezone).toBe('Asia/Dhaka');
    }
    expect((await t.http.get(`/api/reports/me/purchases?${period}`).set(bearer(buyer))).status).toBe(200);
    expect((await t.http.get(`/api/reports/me/deliveries?${period}`).set(bearer(transporter))).status).toBe(200);
    expect((await t.http.get(`/api/reports/me/purchases?${period}`).set(bearer(farmerTokens[0]))).status).toBe(403);
    for (const path of ['sales', 'orders', 'inventory', 'stock-adjustments', 'deliveries', 'district-supply', 'platform-revenue', 'subscriptions', 'payments']) {
      const json = await t.http.get(`/api/admin/reports/${path}?from=2026-01-01&to=2026-12-31&groupBy=month`).set(bearer(admin));
      expect(json.status, path).toBe(200);
      const csv = await t.http.get(`/api/admin/reports/${path}?${period}&format=csv`).set(bearer(admin));
      expect(csv.status, `${path} csv`).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
    }
    const tooLong = await t.http.get('/api/admin/reports/sales?from=2020-01-01&to=2026-12-31').set(bearer(admin));
    expect(tooLong.status).toBe(400);
  });

  it('every chatbot tool runs for its role and returns sanitised data', async () => {
    const registry = t.app.get(ToolRegistry);
    const contexts = [
      { userId: buyerUserId, role: Role.BUYER, premium: false },
      { userId: farmerUserId, role: Role.FARMER, premium: true },
      { userId: transporterUserId, role: Role.TRANSPORTER, premium: false },
      { userId: (await t.http.get('/api/auth/me').set(bearer(admin))).body.data.id, role: Role.ADMIN, premium: false },
    ];
    const sampleArgs: Record<string, Record<string, unknown>> = {
      getProductDetails: { productId: productIds[0] },
      checkProductAvailability: { productId: productIds[0] },
      getRelatedProducts: { productId: productIds[0] },
      compareProducts: { productIds: `${productIds[0]},${productIds[2]}` },
      getProductReviewSummary: { productId: productIds[0] },
      getMyOrderStatus: { orderId: '' },
      getMyDeliveryStatus: { orderId: '' },
      getMyPriceTrend: { categoryId, unit: 'KG' },
      getFarmerPublicProfile: { farmerId: '' },
    };
    const [order] = await t.ds.query(`SELECT o.id FROM orders o JOIN buyer_profiles b ON b.id = o.buyer_id WHERE b.user_id = $1 LIMIT 1`, [buyerUserId]);
    const [farmerRow] = await t.ds.query(`SELECT id FROM farmer_profiles WHERE user_id = $1`, [farmerUserId]);
    sampleArgs.getMyOrderStatus.orderId = order.id;
    sampleArgs.getMyDeliveryStatus.orderId = order.id;
    sampleArgs.getFarmerPublicProfile.farmerId = farmerRow.id;

    let ran = 0;
    for (const ctx of contexts) {
      for (const tool of registry.available(ctx)) {
        const result = await tool.handler(ctx, sampleArgs[tool.name] ?? {});
        expect(result, `${ctx.role}:${tool.name}`).toBeDefined();
        ran += 1;
      }
    }
    expect(ran).toBeGreaterThanOrEqual(30);
    // Fallback (Gemini) sees public tools only.
    const publicOnly = registry.available({ role: Role.FARMER, premium: true }, true).map((tool) => tool.name);
    expect(publicOnly).not.toContain('getMySalesSummary');
    expect(registry.available({ role: Role.BUYER, premium: false }, true).every((tool) => tool.publicData)).toBe(true);
  });

  it('a buyer cannot read another buyer\'s order through the chatbot tool', async () => {
    const registry = t.app.get(ToolRegistry);
    const [order] = await t.ds.query(`SELECT o.id FROM orders o JOIN buyer_profiles b ON b.id = o.buyer_id WHERE b.user_id = $1 LIMIT 1`, [buyerUserId]);
    const buyerBId = (await t.http.get('/api/auth/me').set(bearer(buyerB))).body.data.id;
    const tool = registry.available({ role: Role.BUYER, premium: false }).find((x) => x.name === 'getMyOrderStatus')!;
    await expect(tool.handler({ userId: buyerBId, role: Role.BUYER, premium: false }, { orderId: order.id })).rejects.toThrow();
  });

  it('notifications are created and scoped to their owner', async () => {
    const res = await t.http.get('/api/notifications').set(bearer(farmerTokens[0]));
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    const id = res.body.data[0].id;
    expect((await t.http.patch(`/api/notifications/${id}/read`).set(bearer(buyer))).status).toBe(404);
    expect((await t.http.patch(`/api/notifications/${id}/read`).set(bearer(farmerTokens[0]))).status).toBe(200);
  });
});
