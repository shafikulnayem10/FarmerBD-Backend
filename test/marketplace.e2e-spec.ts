import { JobsService } from '../src/jobs/jobs.service.js';
import { ADMIN, bearer, createTestApp, login, registerAndLogin, resetDatabase, sendStripeWebhook, stripeEvent, type TestApp } from './support/app.js';

/**
 * Full marketplace flow against a real (throwaway, local) PostgreSQL database
 * with the fake payment gateway, fake image storage and scripted LLM.
 */
describe('FarmerBD marketplace (e2e)', () => {
  let t: TestApp;
  let adminToken: string;
  let farmer: { token: string };
  let farmer2: { token: string };
  let buyer: { token: string };
  let buyer2: { token: string };
  let transporter: { token: string };
  let transporter2: { token: string };
  let categoryId: string;
  let productId: string;
  let addressId: string;
  let codOrderId: string;
  let deliveryId: string;

  const http = () => t.http;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    adminToken = await login(t, ADMIN.email, ADMIN.password);
    farmer = await registerAndLogin(t, 'FARMER', 'Karim Farmer');
    farmer2 = await registerAndLogin(t, 'FARMER', 'Other Farmer');
    buyer = await registerAndLogin(t, 'BUYER', 'Rahim Buyer');
    buyer2 = await registerAndLogin(t, 'BUYER', 'Other Buyer');
    transporter = await registerAndLogin(t, 'TRANSPORTER', 'Jamal Transporter');
    transporter2 = await registerAndLogin(t, 'TRANSPORTER', 'Second Transporter');
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('platform basics', () => {
    it('serves health and uses the response envelope', async () => {
      const res = await http().get('/api/health');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('rejects weak passwords with the error envelope', async () => {
      const res = await http()
        .post('/api/auth/register')
        .send({ fullName: 'X', email: 'weak@example.com', phone: '01811111111', password: 'short', role: 'BUYER' });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ success: false, statusCode: 400 });
      expect(res.body.requestId).toBeTruthy();
    });

    it('does not allow self-registering as ADMIN or unknown roles', async () => {
      for (const role of ['ADMIN', 'WHOLESALER']) {
        const res = await http()
          .post('/api/auth/register')
          .send({ fullName: 'X', email: `${role}@example.com`, phone: '01822222222', password: 'Passw0rd!x', role });
        expect(res.status).toBe(400);
      }
    });

    it('lists seeded categories and subscription plans', async () => {
      const cats = await http().get('/api/categories');
      expect(cats.status).toBe(200);
      expect(cats.body.data.length).toBe(9);
      categoryId = cats.body.data.find((c: { slug: string }) => c.slug === 'vegetables').id;
      const plans = await http().get('/api/subscriptions/plans');
      expect(plans.body.data.map((p: { code: string }) => p.code)).toEqual(['FREE', 'PREMIUM_MONTHLY', 'PREMIUM_YEARLY']);
    });
  });

  describe('farmer listing and verification gate', () => {
    it('farmer completes profile and lists a product', async () => {
      const profile = await http()
        .patch('/api/farmers/me')
        .set(bearer(farmer.token))
        .send({ farmName: 'Karim Agro', division: 'Dhaka', district: 'Gazipur', upazila: 'Sreepur', addressLine: 'Village road 1' });
      expect(profile.status).toBe(200);
      const created = await http()
        .post('/api/products')
        .set(bearer(farmer.token))
        .send({ name: 'Fresh Potato', categoryId, unit: 'KG', pricePerUnit: 40, availableQuantity: 500, minOrderQuantity: 5, lowStockThreshold: 20 });
      expect(created.status).toBe(201);
      productId = created.body.data.id;
      expect(created.body.data.status).toBe('DRAFT');
      const publish = await http().patch(`/api/products/${productId}/status`).set(bearer(farmer.token)).send({ status: 'ACTIVE' });
      expect(publish.status).toBe(200);
    });

    it('hides products of unverified farmers (D2)', async () => {
      const list = await http().get('/api/products');
      expect(list.body.data.find((p: { id: string }) => p.id === productId)).toBeUndefined();
      expect((await http().get(`/api/products/${productId}`)).status).toBe(404);
      const mine = await http().get(`/api/farmers/me/products/${productId}`).set(bearer(farmer.token));
      if (mine.status === 200) {
        expect(mine.body.data.visibility.isPublic).toBe(false);
      }
    });

    it('admin verifies the farmer, product becomes public without farmer contact details', async () => {
      const farmers = await http().get('/api/admin/farmers').set(bearer(adminToken));
      const row = farmers.body.data.find((f: { farmName: string }) => f.farmName === 'Karim Agro');
      expect(row).toBeDefined();
      const verify = await http()
        .patch(`/api/admin/farmers/${row.id}/verification`)
        .set(bearer(adminToken))
        .send({ status: 'VERIFIED' });
      expect(verify.status).toBe(200);
      const detail = await http().get(`/api/products/${productId}`);
      expect(detail.status).toBe(200);
      const text = JSON.stringify(detail.body);
      expect(text).not.toMatch(/017\d{8}/);
      expect(text).not.toContain('Village road 1');
    });

    it('a buyer cannot create products and a farmer cannot edit another farmer\'s product', async () => {
      expect((await http().post('/api/products').set(bearer(buyer.token)).send({})).status).toBe(403);
      const res = await http().patch(`/api/products/${productId}`).set(bearer(farmer2.token)).send({ pricePerUnit: 1 });
      expect([403, 404]).toContain(res.status);
    });
  });

  describe('cart, delivery pricing and COD checkout', () => {
    it('buyer adds an address and item; fee is unavailable until a diesel price exists', async () => {
      const address = await http()
        .post('/api/buyers/me/addresses')
        .set(bearer(buyer.token))
        .send({ label: 'Home', recipientName: 'Rahim', phone: '01912345678', division: 'Dhaka', district: 'Dhaka', upazila: 'Mirpur', addressLine: 'Road 2', isDefault: true });
      expect(address.status).toBe(201);
      addressId = address.body.data.id;
      const add = await http().post('/api/cart/items').set(bearer(buyer.token)).send({ productId, quantity: 10 });
      expect(add.status).toBe(201);
      const cart = await http().get(`/api/cart?addressId=${addressId}`).set(bearer(buyer.token));
      expect(cart.status).toBe(200);
      const text = JSON.stringify(cart.body.data);
      expect(text).toContain('FUEL_PRICE_UNAVAILABLE');
      const checkout = await http().post('/api/orders/checkout').set(bearer(buyer.token)).send({ addressId, paymentMethod: 'CASH_ON_DELIVERY' });
      expect(checkout.status).toBe(409);
    });

    it('admin sets a diesel price; cart quotes the same fee that checkout stores', async () => {
      const fuel = await http()
        .post('/api/admin/fuel-prices')
        .set(bearer(adminToken))
        .send({ fuelType: 'DIESEL', pricePerLiter: 105, effectiveFrom: '2026-01-01' });
      expect(fuel.status).toBe(201);
      const cart = await http().get(`/api/cart?addressId=${addressId}`).set(bearer(buyer.token));
      const group = cart.body.data.groups[0];
      expect(group.deliveryFee).toBeGreaterThanOrEqual(300);
      const checkout = await http().post('/api/orders/checkout').set(bearer(buyer.token)).send({ addressId, paymentMethod: 'CASH_ON_DELIVERY' });
      expect(checkout.status).toBe(201);
      const order = checkout.body.data.orders[0];
      codOrderId = order.id;
      expect(order.status).toBe('PENDING');
      expect(Number(order.deliveryFee)).toBe(group.deliveryFee);
      expect(Number(order.subtotal)).toBe(400);
      expect(checkout.body.data.payment).toBeNull();
      const stock = await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [productId]);
      expect(Number(stock[0].available_quantity)).toBe(490);
    });

    it('orders are private: another buyer gets 404', async () => {
      expect((await http().get(`/api/orders/${codOrderId}`).set(bearer(buyer2.token))).status).toBe(404);
      expect((await http().get(`/api/orders/${codOrderId}`).set(bearer(buyer.token))).status).toBe(200);
    });

    it('farmer moves the order to READY_FOR_PICKUP and cannot jump states', async () => {
      const jump = await http().patch(`/api/orders/${codOrderId}/status`).set(bearer(farmer.token)).send({ status: 'READY_FOR_PICKUP' });
      expect(jump.status).toBe(409);
      expect((await http().patch(`/api/orders/${codOrderId}/accept`).set(bearer(farmer.token))).status).toBe(200);
      expect((await http().patch(`/api/orders/${codOrderId}/status`).set(bearer(farmer.token)).send({ status: 'PREPARING' })).status).toBe(200);
      expect((await http().patch(`/api/orders/${codOrderId}/status`).set(bearer(farmer.token)).send({ status: 'READY_FOR_PICKUP' })).status).toBe(200);
      const view = await http().get(`/api/orders/${codOrderId}`).set(bearer(farmer.token));
      expect(JSON.stringify(view.body)).not.toContain('01912345678');
    });
  });

  describe('transporter claim and delivery', () => {
    async function setupTransporter(token: string, vehicleNumber: string) {
      const profile = await http()
        .patch('/api/transporters/me')
        .set(bearer(token))
        .send({ vehicleType: 'PICKUP', vehicleNumber, capacityKg: 1000, licenseNumber: `LIC-${vehicleNumber}`, baseDistrict: 'Gazipur', serviceDistricts: ['Gazipur', 'Dhaka'] });
      expect(profile.status).toBe(200);
      const list = await http().get('/api/admin/transporters').set(bearer(adminToken));
      const row = list.body.data.find((r: { vehicleNumber: string }) => r.vehicleNumber === vehicleNumber);
      expect((await http().patch(`/api/admin/transporters/${row.id}/verification`).set(bearer(adminToken)).send({ status: 'VERIFIED' })).status).toBe(200);
      expect((await http().patch('/api/transporters/me/availability').set(bearer(token)).send({ availability: 'AVAILABLE' })).status).toBe(200);
    }

    it('verified transporters see the job without buyer contact details', async () => {
      await setupTransporter(transporter.token, 'DHA-1111');
      await setupTransporter(transporter2.token, 'DHA-2222');
      const jobs = await http().get('/api/transporters/me/available-jobs').set(bearer(transporter.token));
      expect(jobs.status).toBe(200);
      const job = jobs.body.data.find((j: { orderId: string }) => j.orderId === codOrderId);
      expect(job).toBeDefined();
      expect(JSON.stringify(job)).not.toContain('01912345678');
      expect(JSON.stringify(job)).not.toContain('Road 2');
    });

    it('only one transporter can claim a job', async () => {
      const first = await http().post(`/api/transporters/me/jobs/${codOrderId}/claim`).set(bearer(transporter.token));
      expect(first.status).toBe(201);
      deliveryId = first.body.data.id;
      const second = await http().post(`/api/transporters/me/jobs/${codOrderId}/claim`).set(bearer(transporter2.token));
      expect(second.status).toBe(409);
      expect((await http().get(`/api/deliveries/${deliveryId}`).set(bearer(transporter2.token))).status).toBe(404);
    });

    it('delivery updates drive the order; fare equals the buyer delivery fee', async () => {
      const skip = await http().patch(`/api/deliveries/${deliveryId}/status`).set(bearer(transporter.token)).send({ status: 'DELIVERED' });
      expect(skip.status).toBe(409);
      expect((await http().patch(`/api/deliveries/${deliveryId}/status`).set(bearer(transporter.token)).send({ status: 'PICKED_UP' })).status).toBe(200);
      let order = await http().get(`/api/orders/${codOrderId}`).set(bearer(buyer.token));
      expect(order.body.data.status).toBe('IN_TRANSIT');
      expect((await http().patch(`/api/deliveries/${deliveryId}/status`).set(bearer(transporter.token)).send({ status: 'DELIVERED' })).status).toBe(200);
      order = await http().get(`/api/orders/${codOrderId}`).set(bearer(buyer.token));
      expect(order.body.data.status).toBe('DELIVERED');
      expect(order.body.data.paymentStatus).toBe('PAID');
      const [row] = await t.ds.query('SELECT d.fare_amount, o.delivery_fee FROM deliveries d JOIN orders o ON o.id = d.order_id WHERE d.id = $1', [deliveryId]);
      expect(Number(row.fare_amount)).toBe(Number(row.delivery_fee));
    });

    it('buyer confirms delivery -> COMPLETED, then can review once', async () => {
      expect((await http().patch(`/api/orders/${codOrderId}/confirm-delivery`).set(bearer(buyer.token))).status).toBe(200);
      const items = await http().get('/api/buyers/me/reviewable-items').set(bearer(buyer.token));
      const item = items.body.data[0];
      expect(item).toBeDefined();
      const review = await http().post('/api/reviews').set(bearer(buyer.token)).send({ orderItemId: item.orderItemId ?? item.id, rating: 5, comment: 'Very fresh' });
      expect(review.status).toBe(201);
      const again = await http().post('/api/reviews').set(bearer(buyer.token)).send({ orderItemId: item.orderItemId ?? item.id, rating: 4 });
      expect(again.status).toBe(409);
      const summary = await http().get(`/api/products/${productId}/reviews/summary`);
      expect(summary.body.data.average).toBe(5);
    });
  });

  describe('online payment (Stripe flow, fake gateway)', () => {
    let groupId: string;
    let tranId: string;
    let onlineOrderId: string;

    it('buy-now with STRIPE creates a PAYMENT_PENDING order hidden from the farmer', async () => {
      const res = await http()
        .post('/api/orders/buy-now')
        .set(bearer(buyer.token))
        .send({ productId, quantity: 5, addressId, paymentMethod: 'STRIPE' });
      expect(res.status).toBe(201);
      groupId = res.body.data.checkoutGroup.id;
      onlineOrderId = res.body.data.orders[0].id;
      tranId = res.body.data.payment.tranId;
      expect(res.body.data.payment.gatewayUrl).toContain('fake-gateway.test');
      expect(res.body.data.orders[0].status).toBe('PAYMENT_PENDING');
      const farmerOrders = await http().get('/api/farmers/me/orders').set(bearer(farmer.token));
      expect(farmerOrders.body.data.find((o: { id: string }) => o.id === onlineOrderId)).toBeUndefined();
    });

    it('SSLCOMMERZ is refused while Stripe is the provider', async () => {
      const res = await http().post('/api/orders/buy-now').set(bearer(buyer.token)).send({ productId, quantity: 1, addressId, paymentMethod: 'SSLCOMMERZ' });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
    });

    it('a forged return URL with a session Stripe did not confirm changes nothing', async () => {
      const res = await http().get(`/api/payments/stripe/return?tran_id=${tranId}&session_id=cs_test_forged`);
      expect(res.status).toBe(303);
      expect(res.headers.location).toMatch(/^http:\/\/localhost:5173\/payment\/result\?/);
      const group = await http().get(`/api/checkout-groups/${groupId}`).set(bearer(buyer.token));
      expect(group.body.data.checkoutGroup?.paymentStatus ?? group.body.data.paymentStatus).toBe('PENDING');
    });

    it('a validated payment marks the group PAID and releases the order to the farmer', async () => {
      const [tx] = await t.ds.query('SELECT amount FROM payment_transactions WHERE tran_id = $1', [tranId]);
      t.gateway.approve(tranId, 'cs_test_OK1', Number(tx.amount));
      const res = await http().get(`/api/payments/stripe/return?tran_id=${tranId}&session_id=cs_test_OK1`);
      expect(res.status).toBe(303);
      expect(res.headers.location).toContain('/payment/result?group=');
      const order = await http().get(`/api/orders/${onlineOrderId}`).set(bearer(buyer.token));
      expect(order.body.data.status).toBe('PENDING');
      expect(order.body.data.paymentStatus).toBe('PAID');
      // The webhook arriving after the redirect is idempotent.
      const hook = await sendStripeWebhook(t, stripeEvent('checkout.session.completed', tranId, 'cs_test_OK1'));
      expect(hook.status).toBe(200);
      expect(hook.body.data).toMatchObject({ received: true, handled: true, note: 'DUPLICATE_ALREADY_SUCCESS' });
      const [{ n }] = await t.ds.query(`SELECT COUNT(*)::int AS n FROM payment_transactions WHERE tran_id = $1 AND status = 'SUCCESS'`, [tranId]);
      expect(n).toBe(1);
    });

    it('cancelling a paid order marks it REFUND_PENDING (no automatic refund claimed)', async () => {
      const res = await http().patch(`/api/admin/orders/${onlineOrderId}/cancel`).set(bearer(adminToken)).send({ reason: 'Farmer cannot supply' });
      expect(res.status).toBe(200);
      const order = await http().get(`/api/orders/${onlineOrderId}`).set(bearer(buyer.token));
      expect(order.body.data.status).toBe('CANCELLED');
      expect(order.body.data.paymentStatus).toBe('REFUND_PENDING');
    });

    it('an amount mismatch is flagged for refund and not applied', async () => {
      const res = await http().post('/api/orders/buy-now').set(bearer(buyer.token)).send({ productId, quantity: 5, addressId, paymentMethod: 'STRIPE' });
      const mismatchTran = res.body.data.payment.tranId;
      t.gateway.approve(mismatchTran, 'cs_test_LOW', 10);
      await sendStripeWebhook(t, stripeEvent('checkout.session.completed', mismatchTran, 'cs_test_LOW'));
      const [tx] = await t.ds.query('SELECT status, requires_refund, failure_reason FROM payment_transactions WHERE tran_id = $1', [mismatchTran]);
      expect(tx.status).not.toBe('SUCCESS');
      expect(tx.requires_refund).toBe(true);
      expect(tx.failure_reason).toMatch(/AMOUNT_MISMATCH/);
      const order = await http().get(`/api/orders/${res.body.data.orders[0].id}`).set(bearer(buyer.token));
      expect(order.body.data.status).toBe('PAYMENT_PENDING');
    });

    it('leaving the Stripe page cancels nothing and "pay" reuses the same session', async () => {
      const res = await http().post('/api/orders/buy-now').set(bearer(buyer.token)).send({ productId, quantity: 5, addressId, paymentMethod: 'STRIPE' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const tran = res.body.data.payment.tranId;
      const group = res.body.data.checkoutGroup.id;
      const back = await http().get(`/api/payments/stripe/cancel?tran_id=${tran}`);
      expect(back.status).toBe(303);
      expect(back.headers.location).toContain('/payment/result?group=');
      const [tx] = await t.ds.query('SELECT status FROM payment_transactions WHERE tran_id = $1', [tran]);
      expect(tx.status).toBe('INITIATED');
      const [event] = await t.ds.query(`SELECT processing_note FROM payment_events WHERE tran_id = $1 AND source = 'CANCEL'`, [tran]);
      expect(event.processing_note).toBe('BUYER_LEFT_GATEWAY_PAGE');
      const retry = await http().post(`/api/checkout-groups/${group}/pay`).set(bearer(buyer.token));
      expect([200, 201]).toContain(retry.status);
      expect(retry.body.data).toMatchObject({ tranId: tran, reused: true });
    });

    it('a signed checkout.session.expired webhook fails only that attempt; the checkout stays payable', async () => {
      const res = await http().post('/api/orders/buy-now').set(bearer(buyer.token)).send({ productId, quantity: 5, addressId, paymentMethod: 'STRIPE' });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const tran = res.body.data.payment.tranId;
      const group = res.body.data.checkoutGroup.id;
      const hook = await sendStripeWebhook(t, stripeEvent('checkout.session.expired', tran, `fake-${tran}`, 'unpaid'));
      expect(hook.status).toBe(200);
      const [tx] = await t.ds.query('SELECT status, failure_reason FROM payment_transactions WHERE tran_id = $1', [tran]);
      expect(tx).toMatchObject({ status: 'FAILED', failure_reason: 'EXPIRED' });
      const [g] = await t.ds.query('SELECT payment_status FROM checkout_groups WHERE id = $1', [group]);
      expect(g.payment_status).toBe('PENDING');
      const ignored = await sendStripeWebhook(t, { id: 'evt_test_x', type: 'customer.created', data: { object: {} } });
      expect(ignored.body.data).toMatchObject({ received: true, handled: false });
    });

    it('the expiry job cancels overdue unpaid checkouts and restores stock', async () => {
      const before = Number((await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [productId]))[0].available_quantity);
      const res = await http().post('/api/orders/buy-now').set(bearer(buyer.token)).send({ productId, quantity: 7, addressId, paymentMethod: 'STRIPE' });
      const id = res.body.data.checkoutGroup.id;
      const reserved = Number((await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [productId]))[0].available_quantity);
      expect(reserved).toBe(before - 7);
      await t.ds.query(`UPDATE checkout_groups SET expires_at = now() - interval '1 minute' WHERE id = $1`, [id]);
      await t.app.get(JobsService).runPaymentExpiry();
      const [group] = await t.ds.query('SELECT payment_status FROM checkout_groups WHERE id = $1', [id]);
      expect(group.payment_status).toBe('EXPIRED');
      const after = Number((await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [productId]))[0].available_quantity);
      expect(after).toBe(before);
      const [order] = await t.ds.query('SELECT status, cancellation_reason FROM orders WHERE checkout_group_id = $1', [id]);
      expect(order).toMatchObject({ status: 'CANCELLED', cancellation_reason: 'PAYMENT_EXPIRED' });
    });
  });

  describe('premium subscription and analytics', () => {
    it('free farmers get limited analytics and 403 PREMIUM_REQUIRED with upgradeUrl', async () => {
      const overview = await http().get('/api/analytics/me/overview').set(bearer(farmer.token));
      expect(overview.status).toBe(200);
      expect(overview.body.data).toMatchObject({ tier: 'FREE', dataScope: 'FARMERBD_PLATFORM_ONLY' });
      expect(overview.body.data.sales.orders).toBe(1);
      const sales = await http().get('/api/analytics/me/sales').set(bearer(farmer.token));
      expect(sales.status).toBe(403);
      expect(sales.body).toMatchObject({ code: 'PREMIUM_REQUIRED', upgradeUrl: 'http://localhost:5173/subscription' });
      const csv = await http().get('/api/reports/me/sales?format=csv').set(bearer(farmer.token));
      expect(csv.status).toBe(403);
    });

    it('analytics never accept a farmerId and are farmer-only', async () => {
      // A farmerId in the query is ignored: the farmer always comes from the JWT.
      const f2Id = (await t.ds.query(`SELECT fp.id FROM farmer_profiles fp WHERE fp.farm_name IS DISTINCT FROM 'Karim Agro' LIMIT 1`))[0]?.id;
      const spoof = await http().get(`/api/analytics/me/overview?farmerId=${f2Id ?? '00000000-0000-4000-8000-000000000000'}`).set(bearer(farmer.token));
      const own = await http().get('/api/analytics/me/overview').set(bearer(farmer.token));
      expect(spoof.body.data.sales).toEqual(own.body.data.sales);
      expect(spoof.body.data.sales.orders).toBe(1);
      expect((await http().get('/api/analytics/me/overview').set(bearer(buyer.token))).status).toBe(403);
      const f2 = await http().get('/api/analytics/me/overview').set(bearer(farmer2.token));
      expect([200, 403]).toContain(f2.status);
      if (f2.status === 200) expect(f2.body.data.sales.orders).toBe(0);
    });

    it('subscribing needs a validated payment, then unlocks premium', async () => {
      const plans = await http().get('/api/subscriptions/plans');
      const monthly = plans.body.data.find((p: { code: string }) => p.code === 'PREMIUM_MONTHLY');
      const res = await http().post('/api/subscriptions').set(bearer(farmer.token)).send({ planId: monthly.id });
      expect(res.status).toBe(201);
      expect(res.body.data.subscription.status).toBe('PENDING_PAYMENT');
      const again = await http().post('/api/subscriptions').set(bearer(farmer.token)).send({ planId: monthly.id });
      expect(again.body.data.subscription.id).toBe(res.body.data.subscription.id);
      const tran = res.body.data.payment.tranId;
      expect((await http().get('/api/analytics/me/sales').set(bearer(farmer.token))).status).toBe(403);
      t.gateway.approve(tran, 'cs_test_SUB1', 299);
      const cb = await http().get(`/api/payments/stripe/return?tran_id=${tran}&session_id=cs_test_SUB1`);
      expect(cb.headers.location).toContain('subscription=');
      const me = await http().get('/api/subscriptions/me').set(bearer(farmer.token));
      expect(me.body.data.tier).toBe('PREMIUM');
      const sales = await http().get('/api/analytics/me/sales?groupBy=week').set(bearer(farmer.token));
      expect(sales.status).toBe(200);
      expect(sales.body.data.totals.revenue).toBe(400);
      const recs = await http().get('/api/analytics/me/recommendations').set(bearer(farmer.token));
      expect(recs.status).toBe(200);
      expect(Array.isArray(recs.body.data.recommendations)).toBe(true);
      const csv = await http().get('/api/reports/me/sales?format=csv').set(bearer(farmer.token));
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toContain('text/csv');
    });

    it('admin sees subscription revenue as the only platform revenue', async () => {
      const res = await http().get('/api/admin/analytics/platform').set(bearer(adminToken));
      expect(res.status).toBe(200);
      expect(res.body.data.platformRevenue).toEqual({ source: 'SUBSCRIPTIONS_ONLY', amount: 299, payments: 1 });
      const report = await http().get('/api/admin/reports/platform-revenue').set(bearer(adminToken));
      expect(report.body.data.summary.platformRevenue).toBe(299);
      expect((await http().get('/api/admin/reports/platform-revenue').set(bearer(farmer.token))).status).toBe(403);
    });

    it('admin revoke ends premium immediately', async () => {
      const list = await http().get('/api/admin/subscriptions?status=ACTIVE').set(bearer(adminToken));
      const sub = list.body.data[0];
      const res = await http().patch(`/api/admin/subscriptions/${sub.id}/revoke`).set(bearer(adminToken)).send({ reason: 'Test revoke' });
      expect(res.status).toBe(200);
      expect((await http().get('/api/analytics/me/sales').set(bearer(farmer.token))).status).toBe(403);
    });
  });

  describe('chatbot (scripted fake LLM)', () => {
    let conversationId: string;

    it('answers greetings from rules without calling the LLM', async () => {
      const conv = await http().post('/api/chat/conversations').set(bearer(buyer.token)).send({});
      expect(conv.status).toBe(201);
      conversationId = conv.body.data.id;
      const res = await http().post(`/api/chat/conversations/${conversationId}/messages`).set(bearer(buyer.token)).send({ content: 'Hello' });
      expect(res.status).toBe(201);
      expect(res.body.data.provider).toBe('rules');
      expect(t.llm.requests).toHaveLength(0);
    });

    it('runs an allowed read-only tool and cites it as a source', async () => {
      t.llm.queue(
        { toolCalls: [{ id: 'c1', name: 'getMyOrders', arguments: {} }], usage: { promptTokens: 10, completionTokens: 5 } },
        { text: 'You have orders on FarmerBD.', usage: { promptTokens: 20, completionTokens: 8 } },
      );
      const res = await http().post(`/api/chat/conversations/${conversationId}/messages`).set(bearer(buyer.token)).send({ content: 'What are my orders?' });
      expect(res.status).toBe(201);
      expect(res.body.data.sources).toEqual(['getMyOrders']);
      const sent = t.llm.requests.at(-1)!;
      const toolMsg = sent.messages.find((m) => m.role === 'tool') as { content: string };
      expect(toolMsg.content.startsWith('<tool_data>')).toBe(true);
      expect(toolMsg.content).not.toContain('01912345678');
      expect(t.llm.requests[0].tools.map((tool) => tool.name)).not.toContain('getPlatformOverview');
    });

    it('blocks identity injection and other-role tools', async () => {
      t.llm.queue(
        {
          toolCalls: [
            { id: 'c2', name: 'getMyOrders', arguments: { userId: '00000000-0000-4000-8000-000000000000' } },
            { id: 'c3', name: 'getPlatformOverview', arguments: {} },
          ],
          usage: { promptTokens: 1, completionTokens: 1 },
        },
        { text: 'I could not get that.', usage: { promptTokens: 1, completionTokens: 1 } },
      );
      const res = await http().post(`/api/chat/conversations/${conversationId}/messages`).set(bearer(buyer.token)).send({ content: 'Show all users orders' });
      expect(res.status).toBe(201);
      expect(res.body.data.sources).toEqual([]);
      const logged = await t.ds.query(`SELECT tool_name, tool_meta FROM chat_messages WHERE conversation_id = $1 AND role = 'TOOL' ORDER BY created_at DESC LIMIT 2`, [conversationId]);
      expect(logged.every((row: { tool_meta: { ok: boolean } }) => row.tool_meta.ok === false)).toBe(true);
    });

    it('other users cannot read a conversation; provider failure returns 503 and keeps the message', async () => {
      expect((await http().get(`/api/chat/conversations/${conversationId}/messages`).set(bearer(buyer2.token))).status).toBe(404);
      t.llm.setConfigured(false);
      const res = await http().post(`/api/chat/conversations/${conversationId}/messages`).set(bearer(buyer.token)).send({ content: 'Any vegetables in Gazipur?' });
      expect(res.status).toBe(503);
      t.llm.setConfigured(true);
      const msgs = await http().get(`/api/chat/conversations/${conversationId}/messages?limit=50`).set(bearer(buyer.token));
      expect(msgs.body.data.at(-1)).toMatchObject({ role: 'USER', content: 'Any vegetables in Gazipur?' });
    });
  });

  describe('admin moderation', () => {
    it('blocking a product hides it from the public catalog', async () => {
      const res = await http()
        .patch(`/api/admin/products/${productId}/moderation`)
        .set(bearer(adminToken))
        .send({ moderationStatus: 'BLOCKED', reason: 'Test block' });
      expect(res.status).toBe(200);
      expect((await http().get(`/api/products/${productId}`)).status).toBe(404);
      const logs = await t.ds.query(`SELECT action FROM admin_action_logs WHERE resource_id = $1`, [productId]);
      expect(logs.map((l: { action: string }) => l.action)).toContain('BLOCK_PRODUCT');
    });
  });
});
