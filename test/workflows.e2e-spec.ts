import { bearer, createTestApp, resetDatabase, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

/** Buyer discovery and engagement flows, notifications, reports and admin delivery management. */
describe('Discovery, engagement and admin workflows (e2e)', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('marketplace search, filters and sorting', () => {
    it('searches by name (case-insensitive) and filters by category, district, price and stock', async () => {
      const byName = await t.http.get('/api/products?search=world%20farm%20a');
      expect(byName.body.data.map((p: { id: string }) => p.id)).toEqual([w.productA]);
      const byDistrict = await t.http.get('/api/products?district=Bogura');
      expect(byDistrict.body.data.map((p: { id: string }) => p.id)).toEqual([w.productB]);
      const byCategory = await t.http.get(`/api/products?categoryId=${w.categoryId}`);
      expect(byCategory.body.meta.total).toBe(2);
      expect((await t.http.get('/api/products?minPrice=41')).body.meta.total).toBe(0);
      expect((await t.http.get('/api/products?maxPrice=40&inStock=true')).body.meta.total).toBe(2);
      expect((await t.http.get('/api/products?district=Atlantis')).status).toBe(400);
    });

    it('sorts by price both ways', async () => {
      await t.http.patch(`/api/products/${w.productB}`).set(bearer(w.farmerB.token)).send({ pricePerUnit: 55 });
      const asc = (await t.http.get('/api/products?sort=price_asc')).body.data.map((p: { pricePerUnit: number }) => p.pricePerUnit);
      const desc = (await t.http.get('/api/products?sort=price_desc')).body.data.map((p: { pricePerUnit: number }) => p.pricePerUnit);
      expect(asc).toEqual([...asc].sort((a: number, b: number) => a - b));
      expect(desc).toEqual([...desc].sort((a: number, b: number) => b - a));
      expect((await t.http.get('/api/products?sort=cheapest')).status).toBe(400);
    });

    it('compares products side by side and suggests related ones', async () => {
      const compare = await t.http.get(`/api/products/compare?ids=${w.productA},${w.productB}`);
      expect(compare.status).toBe(200);
      expect(compare.body.data.products.map((p: { id: string }) => p.id)).toEqual([w.productA, w.productB]);
      expect(compare.body.data.unavailable).toEqual([]);
      for (const p of compare.body.data.products) expect(typeof p.pricePerUnit).toBe('number');
      const related = await t.http.get(`/api/products/${w.productA}/related`);
      expect(related.status).toBe(200);
      expect(related.body.data.map((p: { id: string }) => p.id)).not.toContain(w.productA);
    });

    it('shows a public farmer profile with their public products', async () => {
      const detail = (await t.http.get(`/api/products/${w.productA}`)).body.data;
      const farmerId = detail.farmer?.id ?? detail.farmerId;
      expect((await t.http.get(`/api/farmers/${farmerId}/public-profile`)).status).toBe(200);
      const products = await t.http.get(`/api/farmers/${farmerId}/products`);
      expect(products.body.data.map((p: { id: string }) => p.id)).toContain(w.productA);
    });
  });

  describe('wishlist', () => {
    it('adds, reports status, lists and removes; adding twice is harmless', async () => {
      const b = bearer(w.buyerA.token);
      expect((await t.http.post(`/api/wishlist/${w.productA}`).set(b)).status).toBe(201);
      expect([200, 201, 409]).toContain((await t.http.post(`/api/wishlist/${w.productA}`).set(b)).status);
      const status = await t.http.get(`/api/wishlist/${w.productA}/status`).set(b);
      expect(JSON.stringify(status.body.data)).toContain('true');
      const list = await t.http.get('/api/wishlist').set(b);
      expect(list.body.data).toHaveLength(1);
      expect((await t.http.get('/api/wishlist').set(bearer(w.buyerB.token))).body.data).toHaveLength(0);
      expect([200, 204]).toContain((await t.http.delete(`/api/wishlist/${w.productA}`).set(b)).status);
      expect((await t.http.get('/api/wishlist').set(b)).body.data).toHaveLength(0);
    });
  });

  describe('cart', () => {
    it('updates quantities, enforces the minimum order and removes items', async () => {
      const b = bearer(w.buyerB.token);
      await t.http.delete('/api/cart').set(b);
      const add = await t.http.post('/api/cart/items').set(b).send({ productId: w.productA, quantity: 2 });
      expect(add.status).toBe(201);
      const cart = await t.http.get(`/api/cart?addressId=${w.addressB}`).set(b);
      const item = cart.body.data.groups[0].items[0];
      expect(cart.body.data.groups[0].deliveryFee).toBeGreaterThanOrEqual(300);
      expect((await t.http.patch(`/api/cart/items/${item.id}`).set(b).send({ quantity: 7 })).status).toBe(200);
      const after = await t.http.get('/api/cart').set(b);
      expect(after.body.data.groups[0].items[0].quantity).toBe(7);
      expect(after.body.data.itemsTotal).toBe(280);
      expect([200, 204]).toContain((await t.http.delete(`/api/cart/items/${item.id}`).set(b)).status);
      expect((await t.http.get('/api/cart').set(b)).body.data.groups).toHaveLength(0);
    });
  });

  describe('notifications', () => {
    it('counts unread, marks one and all as read', async () => {
      const f = bearer(w.farmerA.token);
      const count = await t.http.get('/api/notifications/unread-count').set(f);
      const unread = count.body.data.count ?? count.body.data.unread ?? count.body.data;
      expect(unread).toBeGreaterThan(0);
      const list = await t.http.get('/api/notifications').set(f);
      expect((await t.http.patch(`/api/notifications/${list.body.data[0].id}/read`).set(f)).status).toBe(200);
      expect((await t.http.patch('/api/notifications/read-all').set(f)).status).toBe(200);
      const zero = await t.http.get('/api/notifications/unread-count').set(f);
      expect(zero.body.data.count ?? zero.body.data.unread ?? zero.body.data).toBe(0);
    });

    it('the farmer was notified about the new order and the buyer about status changes', async () => {
      const farmerTypes = (await t.http.get('/api/notifications?limit=50').set(bearer(w.farmerA.token))).body.data.map((n: { type: string }) => n.type);
      expect(farmerTypes.join(',')).toMatch(/ORDER/);
      const buyerTypes = (await t.http.get('/api/notifications?limit=50').set(bearer(w.buyerA.token))).body.data.map((n: { type: string }) => n.type);
      expect(buyerTypes.join(',')).toMatch(/ORDER|DELIVERY/);
    });
  });

  describe('product reports', () => {
    it('a buyer reports a product once; admin reviews it with an audit trail', async () => {
      const b = bearer(w.buyerA.token);
      const report = await t.http.post(`/api/products/${w.productB}/reports`).set(b).send({ reason: 'MISLEADING_PRICE' });
      expect(report.status).toBe(201);
      expect((await t.http.post(`/api/products/${w.productB}/reports`).set(b).send({ reason: 'MISLEADING_PRICE' })).status).toBe(409);
      const mine = await t.http.get('/api/buyers/me/product-reports').set(b);
      expect(mine.body.data).toHaveLength(1);
      const admin = await t.http.get('/api/admin/product-reports').set(bearer(w.admin));
      expect(admin.body.data.length).toBeGreaterThan(0);
      const id = report.body.data.id;
      const close = await t.http.patch(`/api/admin/product-reports/${id}/status`).set(bearer(w.admin)).send({ status: 'REJECTED', adminNote: 'Price matches the market' });
      expect(close.status).toBe(200);
      const [log] = await t.ds.query(`SELECT action::text AS action FROM admin_action_logs WHERE resource_id = $1`, [id]);
      expect(log.action).toBe('RESOLVE_PRODUCT_REPORT');
      // After it is closed the buyer may report again.
      expect((await t.http.post(`/api/products/${w.productB}/reports`).set(b).send({ reason: 'QUALITY_CONCERN' })).status).toBe(201);
    });
  });

  describe('admin delivery management', () => {
    it('lists deliveries with filters and without customer contact details', async () => {
      const all = await t.http.get('/api/admin/deliveries').set(bearer(w.admin));
      expect(all.status).toBe(200);
      expect(all.body.data.map((d: { id: string }) => d.id)).toContain(w.deliveryA);
      const row = all.body.data.find((d: { id: string }) => d.id === w.deliveryA);
      expect(row).toMatchObject({ orderId: w.orderA, status: 'ASSIGNED', contact: null });
      expect(typeof row.transporterName).toBe('string');
      expect((await t.http.get('/api/admin/deliveries?status=DELIVERED').set(bearer(w.admin))).body.data).toHaveLength(0);
      expect((await t.http.get(`/api/admin/deliveries?orderId=${w.orderA}`).set(bearer(w.admin))).body.meta.total).toBe(1);
      expect((await t.http.get('/api/admin/deliveries?status=LOST').set(bearer(w.admin))).status).toBe(400);
    });

    it('buyer can track the order and its delivery', async () => {
      const order = await t.http.get(`/api/orders/${w.orderA}`).set(bearer(w.buyerA.token));
      expect(order.status).toBe(200);
      const timeline = await t.http.get(`/api/orders/${w.orderA}/timeline`).set(bearer(w.buyerA.token));
      const statuses = JSON.stringify(timeline.body.data);
      for (const s of ['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP']) expect(statuses).toContain(s);
    });

    it('transporter earnings equal the sum of delivered fares', async () => {
      const tr = bearer(w.transporterA.token);
      await t.http.patch(`/api/deliveries/${w.deliveryA}/status`).set(tr).send({ status: 'PICKED_UP' });
      await t.http.patch(`/api/deliveries/${w.deliveryA}/status`).set(tr).send({ status: 'DELIVERED' });
      const earnings = await t.http.get('/api/transporters/me/earnings').set(tr);
      expect(earnings.status).toBe(200);
      const [{ fare }] = await t.ds.query(`SELECT COALESCE(SUM(fare_amount),0)::float AS fare FROM deliveries WHERE id = $1`, [w.deliveryA]);
      expect(JSON.stringify(earnings.body.data)).toContain(String(fare));
    });
  });
});
