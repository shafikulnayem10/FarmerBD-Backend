import { bearer, createTestApp, resetDatabase, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

/**
 * The less common order/delivery paths: farmer reject, buyer cancel, transporter decline,
 * failed delivery, admin re-assignment and admin delivery cancel, product archive and soft delete.
 */
describe('Order and delivery side paths (e2e)', () => {
  let t: TestApp;
  let w: World;

  const stock = async (productId: string) =>
    Number((await t.ds.query('SELECT available_quantity FROM products WHERE id = $1', [productId]))[0].available_quantity);
  const orderStatus = async (orderId: string) =>
    (await t.ds.query('SELECT status::text AS s FROM orders WHERE id = $1', [orderId]))[0].s as string;
  const profileId = async (token: string) => (await t.http.get('/api/transporters/me').set(bearer(token))).body.data.id as string;

  async function codOrder(buyerToken: string, addressId: string, productId: string, quantity: number) {
    const res = await t.http.post('/api/orders/buy-now').set(bearer(buyerToken)).send({ productId, quantity, addressId, paymentMethod: 'CASH_ON_DELIVERY' });
    expect(res.status).toBe(201);
    return res.body.data.orders[0].id as string;
  }

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('farmer rejects a PENDING order: reason required, stock returned, buyer notified', async () => {
    const before = await stock(w.productB);
    const orderId = await codOrder(w.buyerA.token, w.addressA, w.productB, 7);
    expect(await stock(w.productB)).toBe(before - 7);
    const f = bearer(w.farmerB.token);
    expect((await t.http.patch(`/api/orders/${orderId}/reject`).set(f).send({})).status).toBe(400);
    expect((await t.http.patch(`/api/orders/${orderId}/reject`).set(bearer(w.farmerA.token)).send({ reason: 'x' })).status).toBe(404);
    const res = await t.http.patch(`/api/orders/${orderId}/reject`).set(f).send({ reason: 'Harvest was damaged by rain' });
    expect(res.status).toBe(200);
    expect(await orderStatus(orderId)).toBe('REJECTED');
    expect(await stock(w.productB)).toBe(before);
    expect((await t.http.patch(`/api/orders/${orderId}/accept`).set(f)).status).toBe(409);
    const timeline = await t.http.get(`/api/orders/${orderId}/timeline`).set(bearer(w.buyerA.token));
    expect(JSON.stringify(timeline.body.data)).toContain('Harvest was damaged by rain');
  });

  it('buyer cancels a PENDING cash-on-delivery order (stock returned) but not after the farmer accepted', async () => {
    const before = await stock(w.productA);
    const first = await codOrder(w.buyerB.token, w.addressB, w.productA, 3);
    const b = bearer(w.buyerB.token);
    expect((await t.http.patch(`/api/orders/${first}/cancel`).set(b).send({ reason: 'Ordered by mistake' })).status).toBe(200);
    expect(await orderStatus(first)).toBe('CANCELLED');
    expect(await stock(w.productA)).toBe(before);

    const second = await codOrder(w.buyerB.token, w.addressB, w.productA, 3);
    await t.http.patch(`/api/orders/${second}/accept`).set(bearer(w.farmerA.token));
    expect((await t.http.patch(`/api/orders/${second}/cancel`).set(b).send({ reason: 'Too late' })).status).toBe(409);
    expect(await orderStatus(second)).toBe('ACCEPTED');
  });

  it('transporter declines before pickup: the job reopens for others; declining after pickup is refused', async () => {
    const tA = bearer(w.transporterA.token);
    const declined = await t.http.patch(`/api/deliveries/${w.deliveryA}/decline`).set(tA).send({ reason: 'Vehicle broke down' });
    expect(declined.status).toBe(200);
    expect(await orderStatus(w.orderA)).toBe('READY_FOR_PICKUP');
    const jobs = await t.http.get('/api/transporters/me/available-jobs').set(bearer(w.transporterB.token));
    expect(jobs.body.data.map((j: { orderId: string }) => j.orderId)).toContain(w.orderA);

    const claim = await t.http.post(`/api/transporters/me/jobs/${w.orderA}/claim`).set(bearer(w.transporterB.token));
    expect(claim.status).toBe(201);
    const deliveryId = claim.body.data.id as string;
    const tB = bearer(w.transporterB.token);
    expect((await t.http.patch(`/api/deliveries/${deliveryId}/status`).set(tB).send({ status: 'PICKED_UP' })).status).toBe(200);
    expect((await t.http.patch(`/api/deliveries/${deliveryId}/decline`).set(tB).send({ reason: 'late' })).status).toBe(409);

    // A failed delivery needs a reason; it sends the order back to READY_FOR_PICKUP and keeps the history.
    expect((await t.http.patch(`/api/deliveries/${deliveryId}/status`).set(tB).send({ status: 'FAILED' })).status).toBe(400);
    expect((await t.http.patch(`/api/deliveries/${deliveryId}/status`).set(tB).send({ status: 'FAILED', reason: 'Road closed by flooding' })).status).toBe(200);
    expect(await orderStatus(w.orderA)).toBe('READY_FOR_PICKUP');
    const history = await t.ds.query('SELECT status::text AS s FROM deliveries WHERE order_id = $1 ORDER BY assigned_at', [w.orderA]);
    expect(history.map((r: { s: string }) => r.s)).toEqual(['FAILED', 'FAILED']);
    const adminNotes = await t.http.get('/api/notifications?limit=50').set(bearer(w.admin));
    expect(JSON.stringify(adminNotes.body.data)).toContain('Road closed by flooding');
  });

  it('admin assigns a transporter, re-assigns while ASSIGNED, and cancels an ASSIGNED delivery', async () => {
    const a = bearer(w.admin);
    const transporterAId = await profileId(w.transporterA.token);
    const transporterBId = await profileId(w.transporterB.token);
    const first = await t.http.patch(`/api/admin/orders/${w.orderA}/assign-transporter`).set(a).send({ transporterId: transporterAId });
    expect(first.status).toBe(200);
    const again = await t.http.patch(`/api/admin/orders/${w.orderA}/assign-transporter`).set(a).send({ transporterId: transporterBId });
    expect(again.status).toBe(200);
    const active = await t.ds.query(
      `SELECT d.id, d.transporter_id FROM deliveries d WHERE d.order_id = $1 AND d.status::text = 'ASSIGNED'`,
      [w.orderA],
    );
    expect(active).toHaveLength(1);
    expect(active[0].transporter_id).toBe(transporterBId);

    expect((await t.http.patch(`/api/admin/deliveries/${active[0].id}/cancel`).set(a).send({})).status).toBe(400);
    expect((await t.http.patch(`/api/admin/deliveries/${active[0].id}/cancel`).set(a).send({ reason: 'Customer asked to wait' })).status).toBe(200);
    expect(await orderStatus(w.orderA)).toBe('READY_FOR_PICKUP');
    const logs = await t.ds.query(`SELECT COUNT(*)::int AS n FROM admin_action_logs WHERE action::text = 'ASSIGN_TRANSPORTER'`);
    expect(logs[0].n).toBeGreaterThanOrEqual(2);
  });

  it('archiving hides a product from buyers; deleting is soft and keeps past orders intact', async () => {
    const f = bearer(w.farmerA.token);
    expect((await t.http.patch(`/api/products/${w.productA}/status`).set(f).send({ status: 'ARCHIVED' })).status).toBe(200);
    expect((await t.http.get(`/api/products/${w.productA}`)).status).toBe(404);
    expect((await t.http.post('/api/cart/items').set(bearer(w.buyerA.token)).send({ productId: w.productA, quantity: 1 })).status).toBeGreaterThanOrEqual(400);
    expect((await t.http.patch(`/api/products/${w.productA}/status`).set(f).send({ status: 'ACTIVE' })).status).toBe(200);
    expect((await t.http.get(`/api/products/${w.productA}`)).status).toBe(200);

    expect((await t.http.delete(`/api/products/${w.productA}`).set(bearer(w.farmerB.token))).status).toBe(404);
    expect((await t.http.delete(`/api/products/${w.productA}`).set(f)).status).toBe(200);
    expect((await t.http.get(`/api/products/${w.productA}`)).status).toBe(404);
    const [row] = await t.ds.query('SELECT deleted_at FROM products WHERE id = $1', [w.productA]);
    expect(row.deleted_at).not.toBeNull();
    const order = await t.http.get(`/api/orders/${w.orderA}`).set(bearer(w.buyerA.token));
    expect(order.status).toBe(200);
    expect(order.body.data.items[0].productName).toBe('World Farm A Potato');
  });
});
