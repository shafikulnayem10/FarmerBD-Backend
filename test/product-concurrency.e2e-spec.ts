import { CategoriesService } from '../src/categories/categories.service.js';
import { bearer, createTestApp, resetDatabase, type TestApp } from './support/app.js';
import { buildWorld, type World } from './support/world.js';

/**
 * A product edit must never overwrite what happened while it was running.
 * checkCategory() runs between the read and the write in updateProduct, so the
 * tests use it to make a sale or an admin block happen exactly in that gap.
 */
describe('product edits under concurrency', () => {
  let t: TestApp;
  let w: World;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    await t.app.listen(0);
    w = await buildWorld(t);
  });

  afterAll(async () => {
    await t.close();
  });

  async function newProduct(availableQuantity: number) {
    const res = await t.http
      .post('/api/products')
      .set(bearer(w.farmerA.token))
      .send({ name: 'Race Rice', categoryId: w.categoryId, unit: 'KG', pricePerUnit: 100, availableQuantity });
    return res.body.data.id as string;
  }

  const publish = (id: string) =>
    t.http.patch(`/api/products/${id}/status`).set(bearer(w.farmerA.token)).send({ status: 'ACTIVE' });

  const row = async (id: string) =>
    (await t.ds.query('SELECT available_quantity, status, moderation_status, description FROM products WHERE id = $1', [id]))[0];

  async function editWhile(id: string, inTheMiddle: () => PromiseLike<unknown>) {
    const categories = t.app.get(CategoriesService);
    const original = categories.findActiveById.bind(categories);
    const spy = vi.spyOn(categories, 'findActiveById').mockImplementationOnce(async (categoryId: string) => {
      await inTheMiddle();
      return original(categoryId);
    });
    const res = await t.http
      .patch(`/api/products/${id}`)
      .set(bearer(w.farmerA.token))
      .send({ categoryId: w.categoryId, description: 'edited' });
    spy.mockRestore();
    return res;
  }

  it('keeps the stock that was sold during an edit', async () => {
    const id = await newProduct(50);
    await publish(id);

    let orderStatus = 0;
    const res = await editWhile(id, async () => {
      const order = await t.http
        .post('/api/orders/buy-now')
        .set(bearer(w.buyerA.token))
        .send({ productId: id, quantity: 30, addressId: w.addressA, paymentMethod: 'CASH_ON_DELIVERY' });
      orderStatus = order.status;
    });

    expect(orderStatus).toBe(201);
    expect(res.status).toBe(200);
    const after = await row(id);
    expect(Number(after.available_quantity)).toBe(20);
    expect(after.description).toBe('edited');
  });

  it('keeps an admin block made during an edit', async () => {
    const id = await newProduct(50);
    await publish(id);

    const res = await editWhile(id, () =>
      t.http
        .patch(`/api/admin/products/${id}/moderation`)
        .set(bearer(w.admin))
        .send({ moderationStatus: 'BLOCKED', reason: 'test block' }),
    );

    expect(res.status).toBe(200);
    expect((await row(id)).moderation_status).toBe('BLOCKED');
  });

  it('does not publish a product whose last stock is being taken', async () => {
    const id = await newProduct(10);

    // Another transaction holds the row and empties the stock.
    const other = t.ds.createQueryRunner();
    await other.startTransaction();
    await other.query('UPDATE products SET available_quantity = 0 WHERE id = $1', [id]);

    const request = publish(id).then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await other.commitTransaction();
    await other.release();

    const res = await request;
    expect(res.status).toBe(400);
    expect((await row(id)).status).toBe('DRAFT');
  });
});