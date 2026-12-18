import { ADMIN, bearer, login, registerAndLogin, type TestApp } from './app.js';

export interface Actor {
  token: string;
  email: string;
  password: string;
  userId: string;
}

/**
 * Two of every role with real data, so security tests can try every
 * "user A touches user B's thing" combination:
 * - farmerA (Gazipur) and farmerB (Bogura), verified, one ACTIVE product each
 * - buyerA has a COD order from farmerA, READY_FOR_PICKUP, claimed by transporterA
 * - buyerB has a COD order from farmerB (PENDING)
 */
export interface World {
  admin: string;
  farmerA: Actor;
  farmerB: Actor;
  buyerA: Actor;
  buyerB: Actor;
  transporterA: Actor;
  transporterB: Actor;
  productA: string;
  productB: string;
  addressA: string;
  addressB: string;
  orderA: string;
  orderB: string;
  deliveryA: string;
  categoryId: string;
}

async function actor(t: TestApp, role: 'FARMER' | 'BUYER' | 'TRANSPORTER', name: string): Promise<Actor> {
  const a = await registerAndLogin(t, role, name);
  const me = await t.http.get('/api/auth/me').set(bearer(a.token));
  return { ...a, userId: me.body.data.id };
}

function expectOk(res: { status: number; body: unknown }, what: string, codes = [200, 201]) {
  if (!codes.includes(res.status)) throw new Error(`${what} failed: ${res.status} ${JSON.stringify(res.body)}`);
}

export async function buildWorld(t: TestApp): Promise<World> {
  const admin = await login(t, ADMIN.email, ADMIN.password);
  const categoryId = (await t.http.get('/api/categories')).body.data[0].id as string;
  expectOk(
    await t.http.post('/api/admin/fuel-prices').set(bearer(admin)).send({ fuelType: 'DIESEL', pricePerLiter: 100, effectiveFrom: '2026-01-01' }),
    'fuel price',
  );

  const farmerA = await actor(t, 'FARMER', 'World Farmer A');
  const farmerB = await actor(t, 'FARMER', 'World Farmer B');
  const buyerA = await actor(t, 'BUYER', 'World Buyer A');
  const buyerB = await actor(t, 'BUYER', 'World Buyer B');
  const transporterA = await actor(t, 'TRANSPORTER', 'World Trans A');
  const transporterB = await actor(t, 'TRANSPORTER', 'World Trans B');

  const products: string[] = [];
  for (const [f, division, district, farm] of [
    [farmerA, 'Dhaka', 'Gazipur', 'World Farm A'],
    [farmerB, 'Rajshahi', 'Bogura', 'World Farm B'],
  ] as const) {
    expectOk(
      await t.http.patch('/api/farmers/me').set(bearer(f.token)).send({ farmName: farm, division, district, upazila: 'Sadar', addressLine: 'Secret Lane 7' }),
      'farmer profile',
    );
    const p = await t.http.post('/api/products').set(bearer(f.token)).send({ name: `${farm} Potato`, categoryId, unit: 'KG', pricePerUnit: 40, availableQuantity: 1000 });
    expectOk(p, 'product');
    products.push(p.body.data.id);
    expectOk(await t.http.patch(`/api/products/${p.body.data.id}/status`).set(bearer(f.token)).send({ status: 'ACTIVE' }), 'publish');
  }
  const farmers = await t.http.get('/api/admin/farmers?limit=50').set(bearer(admin));
  for (const row of farmers.body.data as Array<{ id: string; farmName: string }>) {
    if (row.farmName?.startsWith('World Farm')) {
      expectOk(await t.http.patch(`/api/admin/farmers/${row.id}/verification`).set(bearer(admin)).send({ status: 'VERIFIED' }), 'verify farmer');
    }
  }

  const addresses: string[] = [];
  for (const [b, phone] of [
    [buyerA, '01911111111'],
    [buyerB, '01922222222'],
  ] as const) {
    const a = await t.http.post('/api/buyers/me/addresses').set(bearer(b.token)).send({ label: 'Home', recipientName: 'R', phone, division: 'Dhaka', district: 'Dhaka', upazila: 'Mirpur', addressLine: 'Private Road 1', isDefault: true });
    expectOk(a, 'address');
    addresses.push(a.body.data.id);
  }

  const oA = await t.http.post('/api/orders/buy-now').set(bearer(buyerA.token)).send({ productId: products[0], quantity: 5, addressId: addresses[0], paymentMethod: 'CASH_ON_DELIVERY' });
  expectOk(oA, 'order A');
  const oB = await t.http.post('/api/orders/buy-now').set(bearer(buyerB.token)).send({ productId: products[1], quantity: 5, addressId: addresses[1], paymentMethod: 'CASH_ON_DELIVERY' });
  expectOk(oB, 'order B');
  const orderA = oA.body.data.orders[0].id as string;
  const orderB = oB.body.data.orders[0].id as string;

  expectOk(await t.http.patch(`/api/orders/${orderA}/accept`).set(bearer(farmerA.token)), 'accept');
  expectOk(await t.http.patch(`/api/orders/${orderA}/status`).set(bearer(farmerA.token)).send({ status: 'PREPARING' }), 'preparing');
  expectOk(await t.http.patch(`/api/orders/${orderA}/status`).set(bearer(farmerA.token)).send({ status: 'READY_FOR_PICKUP' }), 'ready');

  for (const [tr, plate] of [
    [transporterA, 'WLD-1001'],
    [transporterB, 'WLD-1002'],
  ] as const) {
    expectOk(
      await t.http.patch('/api/transporters/me').set(bearer(tr.token)).send({ vehicleType: 'PICKUP', vehicleNumber: plate, capacityKg: 1000, licenseNumber: `LIC-${plate}`, baseDistrict: 'Gazipur', serviceDistricts: ['Gazipur', 'Dhaka', 'Bogura'] }),
      'transporter profile',
    );
  }
  const transporters = await t.http.get('/api/admin/transporters?limit=50').set(bearer(admin));
  for (const row of transporters.body.data as Array<{ id: string; vehicleNumber: string }>) {
    if (row.vehicleNumber?.startsWith('WLD-')) {
      expectOk(await t.http.patch(`/api/admin/transporters/${row.id}/verification`).set(bearer(admin)).send({ status: 'VERIFIED' }), 'verify transporter');
    }
  }
  for (const tr of [transporterA, transporterB]) {
    expectOk(await t.http.patch('/api/transporters/me/availability').set(bearer(tr.token)).send({ availability: 'AVAILABLE' }), 'availability');
  }
  const claim = await t.http.post(`/api/transporters/me/jobs/${orderA}/claim`).set(bearer(transporterA.token));
  expectOk(claim, 'claim');

  return {
    admin,
    farmerA,
    farmerB,
    buyerA,
    buyerB,
    transporterA,
    transporterB,
    productA: products[0],
    productB: products[1],
    addressA: addresses[0],
    addressB: addresses[1],
    orderA,
    orderB,
    deliveryA: claim.body.data.id,
    categoryId,
  };
}
