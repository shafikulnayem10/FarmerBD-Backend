import { DataSource } from 'typeorm';
import { withAdvisoryLock } from '../../src/common/database/advisory-lock.js';
import { buildDataSourceOptions } from '../../src/database/db-options.js';
import { ALL_MIGRATIONS } from '../../src/database/migrations/index.js';
import { createTestApp, resetDatabase, testDatabaseUrl, type TestApp } from '../support/app.js';
import { buildWorld, type World } from '../support/world.js';

/** TypeORM reports these array/jsonb default expressions as changed every time; they are not real drift. */
const KNOWN_DEFAULT_NOTICES = /ALTER COLUMN "(primary_crops|service_districts|features|payload)" SET DEFAULT/;

async function openDb() {
  const ds = new DataSource(buildDataSourceOptions({ DATABASE_URL: testDatabaseUrl() }));
  await ds.initialize();
  return ds;
}

describe('Migrations (fresh database)', () => {
  let ds: DataSource;

  beforeAll(async () => {
    await resetDatabase();
    ds = await openDb();
  });

  afterAll(async () => {
    await ds?.destroy();
  });

  it('applies every migration in order with nothing pending', async () => {
    const applied: Array<{ name: string }> = await ds.query('SELECT name FROM migrations ORDER BY id');
    expect(applied.map((m) => m.name)).toEqual(ALL_MIGRATIONS.map((m) => m.name));
    expect(await ds.showMigrations()).toBe(false);
  });

  it('the schema matches the entities exactly (no drift)', async () => {
    const sql = await ds.driver.createSchemaBuilder().log();
    const real = sql.upQueries.map((q) => q.query).filter((q) => !KNOWN_DEFAULT_NOTICES.test(q));
    expect(real).toEqual([]);
  });

  it('creates all 31 tables and the reference data', async () => {
    const [{ n }] = await ds.query(`SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
    expect(n).toBe(31);
    const counts = await ds.query(`SELECT
      (SELECT COUNT(*)::int FROM categories) AS categories,
      (SELECT COUNT(*)::int FROM district_locations) AS districts,
      (SELECT COUNT(*)::int FROM subscription_plans) AS plans,
      (SELECT COUNT(*)::int FROM delivery_settings) AS settings,
      (SELECT COUNT(*)::int FROM fuel_prices) AS fuel`);
    expect(counts[0]).toEqual({ categories: 9, districts: 64, plans: 3, settings: 1, fuel: 0 });
    const plans = await ds.query(`SELECT code, price_bdt::float AS price, duration_days FROM subscription_plans ORDER BY price_bdt`);
    expect(plans).toEqual([
      { code: 'FREE', price: 0, duration_days: null },
      { code: 'PREMIUM_MONTHLY', price: 299, duration_days: 30 },
      { code: 'PREMIUM_YEARLY', price: 2999, duration_days: 365 },
    ]);
  });

  it('reverts every migration cleanly and re-applies them', async () => {
    for (let i = 0; i < ALL_MIGRATIONS.length; i += 1) {
      await ds.undoLastMigration({ transaction: 'each' });
    }
    const tables: Array<{ table_name: string }> = await ds.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`);
    expect(tables.map((t) => t.table_name)).toEqual(['migrations']);
    const [{ types }] = await ds.query(`SELECT COUNT(*)::int AS types FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public' AND t.typtype = 'e'`);
    expect(types).toBe(0);
    const again = await ds.runMigrations({ transaction: 'each' });
    expect(again).toHaveLength(ALL_MIGRATIONS.length);
  });

  it('seed data is idempotent (running the seed twice adds nothing)', async () => {
    const seed = ALL_MIGRATIONS.find((m) => m.name.startsWith('SeedReferenceData'))!;
    const runner = ds.createQueryRunner();
    await (new (seed as new () => { up: (q: unknown) => Promise<void> })()).up(runner);
    await runner.release();
    const [{ n }] = await ds.query('SELECT COUNT(*)::int AS n FROM categories');
    expect(n).toBe(9);
  });
});

describe('Database constraints and transactions', () => {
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

  /** Copies a row with a new id (and optional overrides) to provoke a constraint. */
  async function cloneRow(table: string, id: string, set = '') {
    await t.ds.transaction(async (m) => {
      await m.query(`CREATE TEMP TABLE clone_tmp ON COMMIT DROP AS SELECT * FROM ${table} WHERE id = $1`, [id]);
      await m.query(`UPDATE clone_tmp SET id = uuid_generate_v4() ${set ? `, ${set}` : ''}`);
      await m.query(`INSERT INTO ${table} SELECT * FROM clone_tmp`);
    });
  }

  const code = (p: Promise<unknown>) => p.then(() => 'no error', (e: { code?: string; driverError?: { code?: string } }) => e.code ?? e.driverError?.code);

  it('CHECK: stock, price and money totals cannot become invalid', async () => {
    expect(await code(t.ds.query('UPDATE products SET available_quantity = -1 WHERE id = $1', [w.productA]))).toBe('23514');
    expect(await code(t.ds.query('UPDATE products SET price_per_unit = 0 WHERE id = $1', [w.productA]))).toBe('23514');
    expect(await code(t.ds.query('UPDATE orders SET total_amount = total_amount + 1 WHERE id = $1', [w.orderA]))).toBe('23514');
    expect(await code(t.ds.query(`UPDATE fuel_prices SET price_per_liter = 0`))).toBe('23514');
    expect(await code(t.ds.query(`UPDATE delivery_settings SET road_distance_factor = 0.5`))).toBe('23514');
  });

  it('UNIQUE: email, phone and one active delivery per order', async () => {
    const [user] = await t.ds.query('SELECT id FROM users WHERE email = $1', [w.buyerA.email]);
    expect(await code(cloneRow('users', user.id, `phone = '01799990000'`))).toBe('23505');
    expect(await code(cloneRow('users', user.id, `email = 'other@example.com'`))).toBe('23505');
    expect(await code(cloneRow('deliveries', w.deliveryA))).toBe('23505');
    // A finished (failed) row is history and does not block a new assignment.
    expect(await code(cloneRow('deliveries', w.deliveryA, `status = 'FAILED'`))).toBe('no error');
  });

  it('UNIQUE: a payment transaction id can exist only once (duplicate payment prevention)', async () => {
    const online = await t.http.post('/api/orders/buy-now').set({ Authorization: `Bearer ${w.buyerA.token}` }).send({ productId: w.productA, quantity: 1, addressId: w.addressA, paymentMethod: 'STRIPE' });
    expect(online.status).toBe(201);
    const [tx] = await t.ds.query('SELECT id FROM payment_transactions WHERE tran_id = $1', [online.body.data.payment.tranId]);
    expect(await code(cloneRow('payment_transactions', tx.id))).toBe('23505');
  });

  it('FOREIGN KEY: ordered products and users with orders cannot be deleted', async () => {
    // 23001 = restrict_violation (ON DELETE RESTRICT), 23503 = foreign_key_violation: both block the delete.
    expect(['23001', '23503']).toContain(await code(t.ds.query('DELETE FROM products WHERE id = $1', [w.productA])));
    const [{ id }] = await t.ds.query('SELECT id FROM users WHERE email = $1', [w.buyerA.email]);
    expect(['23001', '23503']).toContain(await code(t.ds.query('DELETE FROM users WHERE id = $1', [id])));
    const [{ n }] = await t.ds.query('SELECT COUNT(*)::int AS n FROM products WHERE id = $1', [w.productA]);
    expect(n).toBe(1);
  });

  it('a failed multi-farmer checkout rolls back completely (no orders, no stock taken)', async () => {
    const b = { Authorization: `Bearer ${w.buyerA.token}` };
    await t.http.delete('/api/cart').set(b);
    expect((await t.http.post('/api/cart/items').set(b).send({ productId: w.productA, quantity: 5 })).status).toBe(201);
    expect((await t.http.post('/api/cart/items').set(b).send({ productId: w.productB, quantity: 5 })).status).toBe(201);
    await t.ds.query('UPDATE products SET available_quantity = 1 WHERE id = $1', [w.productB]);
    const [before] = await t.ds.query('SELECT available_quantity::float AS q FROM products WHERE id = $1', [w.productA]);
    const [{ n: ordersBefore }] = await t.ds.query('SELECT COUNT(*)::int AS n FROM orders');
    const res = await t.http.post('/api/orders/checkout').set(b).send({ addressId: w.addressA, paymentMethod: 'CASH_ON_DELIVERY' });
    expect(res.status).toBe(409);
    const [after] = await t.ds.query('SELECT available_quantity::float AS q FROM products WHERE id = $1', [w.productA]);
    const [{ n: ordersAfter }] = await t.ds.query('SELECT COUNT(*)::int AS n FROM orders');
    expect(after.q).toBe(before.q);
    expect(ordersAfter).toBe(ordersBefore);
    await t.ds.query('UPDATE products SET available_quantity = 1000 WHERE id = $1', [w.productB]);
  });

  it('advisory locks let only one instance run a job at a time', async () => {
    const holder = t.ds.createQueryRunner();
    await holder.connect();
    await holder.query('SELECT pg_advisory_lock(987654)');
    const work = vi.fn(async () => undefined);
    expect(await withAdvisoryLock(t.ds, 987654, work)).toBe(false);
    expect(work).not.toHaveBeenCalled();
    await holder.query('SELECT pg_advisory_unlock(987654)');
    await holder.release();
    expect(await withAdvisoryLock(t.ds, 987654, work)).toBe(true);
    expect(work).toHaveBeenCalledTimes(1);
  });
});
