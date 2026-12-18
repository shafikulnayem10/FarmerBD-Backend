import { bearer, createTestApp, resetDatabase, sendStripeWebhook, stripeEvent, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 2)]);

/** Product images, categories, delivery pricing settings, reviews moderation, refunds and health. */
describe('Admin operations, images, reviews and refunds (e2e)', () => {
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

  describe('product images (fake storage)', () => {
    it('uploads real images, rejects disguised files, sets primary, deletes, max 5', async () => {
      const f = bearer(w.farmerA.token);
      const up1 = await t.http.post(`/api/products/${w.productA}/images`).set(f).attach('image', JPEG, 'a.jpg');
      expect(up1.status).toBe(201);
      const up2 = await t.http.post(`/api/products/${w.productA}/images`).set(f).attach('image', PNG, 'b.png');
      expect(up2.status).toBe(201);
      const fake = await t.http.post(`/api/products/${w.productA}/images`).set(f).attach('image', Buffer.from('<?php echo 1; ?>'.padEnd(64, ' ')), 'x.jpg');
      expect(fake.status).toBe(400);
      expect((await t.http.post(`/api/products/${w.productA}/images`).set(bearer(w.farmerB.token)).attach('image', JPEG, 'c.jpg')).status).toBe(404);

      const list = await t.http.get(`/api/products/${w.productA}/images`).set(f);
      expect(list.body.data).toHaveLength(2);
      const second = list.body.data.find((i: { isPrimary: boolean }) => !i.isPrimary);
      expect((await t.http.patch(`/api/products/${w.productA}/images/${second.id}/primary`).set(f)).status).toBe(200);
      const [{ n }] = await t.ds.query('SELECT COUNT(*)::int AS n FROM product_images WHERE product_id = $1 AND is_primary', [w.productA]);
      expect(n).toBe(1);
      const detail = await t.http.get(`/api/products/${w.productA}`);
      expect(JSON.stringify(detail.body.data)).toContain('fake-storage.test');

      for (let i = 0; i < 3; i += 1) await t.http.post(`/api/products/${w.productA}/images`).set(f).attach('image', JPEG, `m${i}.jpg`);
      expect((await t.http.post(`/api/products/${w.productA}/images`).set(f).attach('image', JPEG, 'six.jpg')).status).toBe(400);
      const del = await t.http.delete(`/api/products/${w.productA}/images/${second.id}`).set(f);
      expect([200, 204]).toContain(del.status);
      expect(t.storage.deleted.length).toBeGreaterThan(0);
    });
  });

  describe('categories', () => {
    it('admin creates, renames and deletes an unused category; the public list updates at once (cache cleared)', async () => {
      const a = bearer(w.admin);
      const created = await t.http.post('/api/admin/categories').set(a).send({ name: 'Honey and Bee Products' });
      expect(created.status).toBe(201);
      expect((await t.http.get('/api/categories')).body.data.map((c: { name: string }) => c.name)).toContain('Honey and Bee Products');
      expect((await t.http.post('/api/admin/categories').set(a).send({ name: 'Honey and Bee Products' })).status).toBe(409);
      expect((await t.http.patch(`/api/admin/categories/${created.body.data.id}`).set(a).send({ name: 'Honey' })).status).toBe(200);
      expect((await t.http.get('/api/categories')).body.data.map((c: { name: string }) => c.name)).toContain('Honey');
      expect([200, 204]).toContain((await t.http.delete(`/api/admin/categories/${created.body.data.id}`).set(a)).status);
      expect((await t.http.get('/api/categories')).body.data.map((c: { name: string }) => c.name)).not.toContain('Honey');
    });

    it('a category that products use cannot be deleted', async () => {
      const res = await t.http.delete(`/api/admin/categories/${w.categoryId}`).set(bearer(w.admin));
      expect(res.status).toBe(409);
    });
  });

  describe('delivery pricing settings', () => {
    it('fuel price history and settings changes flow into new quotes only (old orders keep their snapshot)', async () => {
      const a = bearer(w.admin);
      const [before] = await t.ds.query('SELECT delivery_fee::float AS fee FROM orders WHERE id = $1', [w.orderA]);
      expect((await t.http.patch('/api/admin/delivery-settings').set(a).send({ minFare: 500 })).status).toBe(200);
      expect((await t.http.patch('/api/admin/delivery-settings').set(a).send({ roadDistanceFactor: 0.5 })).status).toBe(400);
      expect((await t.http.post('/api/admin/fuel-prices').set(a).send({ fuelType: 'DIESEL', pricePerLiter: 120, effectiveFrom: '2026-06-01' })).status).toBe(201);
      expect((await t.http.get('/api/admin/fuel-prices').set(a)).body.data.length).toBeGreaterThanOrEqual(2);
      const current = await t.http.get('/api/fuel-prices/current');
      expect(current.body.data.pricePerLiter ?? current.body.data.diesel?.pricePerLiter).toBe(120);
      const estimate = await t.http.get(`/api/deliveries/fare-estimate?productId=${w.productA}&addressId=${w.addressA}`).set(bearer(w.buyerA.token));
      if (estimate.status === 200) expect(JSON.stringify(estimate.body.data)).toMatch(/5\d\d|[6-9]\d\d|\d{4}/);
      const cart = await t.http.post('/api/cart/items').set(bearer(w.buyerB.token)).send({ productId: w.productA, quantity: 2 });
      expect(cart.status).toBe(201);
      const quote = await t.http.get(`/api/cart?addressId=${w.addressB}`).set(bearer(w.buyerB.token));
      expect(quote.body.data.groups[0].deliveryFee).toBeGreaterThanOrEqual(500);
      const [after] = await t.ds.query('SELECT delivery_fee::float AS fee FROM orders WHERE id = $1', [w.orderA]);
      expect(after.fee).toBe(before.fee);
      await t.http.patch('/api/admin/delivery-settings').set(a).send({ minFare: 300 });
      await t.http.delete('/api/cart').set(bearer(w.buyerB.token));
    });
  });

  describe('reviews', () => {
    let reviewId: string;

    it('only after delivery; buyer can edit and delete their own review', async () => {
      const b = bearer(w.buyerA.token);
      expect((await t.http.get('/api/buyers/me/reviewable-items').set(b)).body.data).toHaveLength(0);
      const tr = bearer(w.transporterA.token);
      await t.http.patch(`/api/deliveries/${w.deliveryA}/status`).set(tr).send({ status: 'PICKED_UP' });
      await t.http.patch(`/api/deliveries/${w.deliveryA}/status`).set(tr).send({ status: 'DELIVERED' });
      await t.http.patch(`/api/orders/${w.orderA}/confirm-delivery`).set(b);
      const items = await t.http.get('/api/buyers/me/reviewable-items').set(b);
      const item = items.body.data[0];
      const created = await t.http.post('/api/reviews').set(b).send({ orderItemId: item.orderItemId ?? item.id, rating: 2, comment: 'Some were soft' });
      expect(created.status).toBe(201);
      reviewId = created.body.data.id;
      expect((await t.http.patch(`/api/reviews/${reviewId}`).set(bearer(w.buyerB.token)).send({ rating: 1 })).status).toBe(404);
      expect((await t.http.patch(`/api/reviews/${reviewId}`).set(b).send({ rating: 4, comment: 'Seller replaced them' })).status).toBe(200);
      const summary = await t.http.get(`/api/products/${w.productA}/reviews/summary`);
      expect(summary.body.data.average).toBe(4);
      expect((await t.http.post('/api/reviews').set(b).send({ orderItemId: item.orderItemId ?? item.id, rating: 6 })).status).toBe(400);
    });

    it('admin hides a review: it leaves the public list and the rating', async () => {
      const a = bearer(w.admin);
      expect((await t.http.patch(`/api/admin/reviews/${reviewId}/visibility`).set(a).send({ status: 'HIDDEN', reason: 'Contains a phone number' })).status).toBe(200);
      const list = await t.http.get(`/api/products/${w.productA}/reviews`);
      expect(list.body.data.map((r: { id: string }) => r.id)).not.toContain(reviewId);
      const [p] = await t.ds.query('SELECT rating_count FROM products WHERE id = $1', [w.productA]);
      expect(p.rating_count).toBe(0);
      expect((await t.http.get('/api/admin/reviews?status=HIDDEN').set(a)).body.data.map((r: { id: string }) => r.id)).toContain(reviewId);
      const [log] = await t.ds.query('SELECT action::text AS action FROM admin_action_logs WHERE resource_id = $1', [reviewId]);
      expect(log).toBeDefined();
    });
  });

  describe('refunds are recorded, never sent automatically', () => {
    it('paid order cancelled by admin -> REFUND_PENDING -> admin records the merchant-panel refund once', async () => {
      const b = bearer(w.buyerB.token);
      const res = await t.http.post('/api/orders/buy-now').set(b).send({ productId: w.productB, quantity: 2, addressId: w.addressB, paymentMethod: 'STRIPE' });
      const tranId = res.body.data.payment.tranId;
      const orderId = res.body.data.orders[0].id;
      t.gateway.approve(tranId, 'cs_test_ADM1', Number(res.body.data.checkoutGroup.grandTotal));
      await sendStripeWebhook(t, stripeEvent('checkout.session.completed', tranId, 'cs_test_ADM1'));
      const paid = await t.http.get(`/api/orders/${orderId}`).set(b);
      expect(paid.body.data.paymentStatus).toBe('PAID');

      const cancel = await t.http.patch(`/api/admin/orders/${orderId}/cancel`).set(bearer(w.admin)).send({ reason: 'Farmer cannot supply' });
      expect(cancel.status).toBe(200);
      const after = await t.http.get(`/api/orders/${orderId}`).set(b);
      expect(after.body.data.paymentStatus).toBe('REFUND_PENDING');

      // Order-level refunds (part of a checkout payment) are found through the orders list.
      const pending = await t.http.get('/api/admin/orders?paymentStatus=REFUND_PENDING').set(bearer(w.admin));
      expect(pending.body.data.map((o: { id: string }) => o.id)).toContain(orderId);
      const payments = await t.http.get('/api/admin/payments').set(bearer(w.admin));
      const tx = payments.body.data.find((p: { tranId: string }) => p.tranId === tranId);
      expect(tx).toMatchObject({ status: 'SUCCESS' });
      expect((await t.http.get(`/api/admin/payments/${tx.id}`).set(bearer(w.admin))).status).toBe(200);
      const refund = await t.http.post(`/api/admin/orders/${orderId}/refund`).set(bearer(w.admin)).send({ refundRef: 'SSLCZ-RF-0001' });
      expect([200, 201]).toContain(refund.status);
      expect((await t.http.get(`/api/orders/${orderId}`).set(b)).body.data.paymentStatus).toBe('REFUNDED');
      // Recording the same refund twice is refused.
      expect((await t.http.post(`/api/admin/orders/${orderId}/refund`).set(bearer(w.admin)).send({ refundRef: 'SSLCZ-RF-0002' })).status).toBe(409);
      // The whole transaction was not flagged, so the transaction-level action refuses too.
      expect((await t.http.post(`/api/admin/payments/${tx.id}/mark-refunded`).set(bearer(w.admin)).send({ refundRef: 'SSLCZ-RF-0003' })).status).toBe(409);
      const notes = await t.http.get('/api/notifications?limit=50').set(b);
      expect(notes.body.data.some((n: { type: string }) => n.type === 'REFUNDED')).toBe(true);
    });
  });

  describe('admin dashboard, user list and health', () => {
    it('dashboard and lists answer for admin', async () => {
      const a = bearer(w.admin);
      for (const path of ['/api/admin/dashboard', '/api/admin/users?role=FARMER', '/api/admin/farmers?verificationStatus=VERIFIED', '/api/admin/products?moderationStatus=VISIBLE', '/api/admin/subscriptions', '/api/admin/subscription-plans', `/api/admin/products/${w.productA}/stock-logs`]) {
        expect((await t.http.get(path).set(a)).status, path).toBe(200);
      }
    });

    it('health and readiness report the database state', async () => {
      expect((await t.http.get('/api/health')).body.data.status).toBe('ok');
      const ready = await t.http.get('/api/health/ready');
      expect(ready.status).toBe(200);
      expect((await t.http.get('/api/')).status).toBe(200);
    });
  });
});
