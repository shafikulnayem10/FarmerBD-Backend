import { createTestApp, type TestApp } from './support/app.js';

/**
 * Own file on purpose: Nest reads configuration once per test file, so this
 * is the only suite that runs with the throttler switched on.
 */
describe('Rate limiting (throttler enabled)', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp({ THROTTLE_DISABLED: 'false' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('login is limited to 5 attempts per minute per client', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push((await t.http.post('/api/auth/login').send({ email: 'brute@example.com', password: 'Wr0ng!pass' })).status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });

  it('a throttled response uses the standard error format', async () => {
    const res = await t.http.post('/api/auth/login').send({ email: 'brute@example.com', password: 'Wr0ng!pass' });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ success: false, statusCode: 429 });
  });
});
