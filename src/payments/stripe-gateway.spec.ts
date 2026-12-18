import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envValidationSchema } from '../config/env.validation.js';
import { isStripeTestKey, StripeGateway, toMinorUnits, toStripeRecord } from './gateway/stripe.gateway.js';
import {
  StripeSignatureError,
  stripeEventToPayload,
  stripeSignatureHeader,
  verifyStripeWebhook,
} from './stripe-webhook.js';

// Placeholder values only: not real Stripe credentials.
const TEST_KEY = 'sk_test_unitTestPlaceholder123';
const SECRET = 'whsec_unitTestPlaceholder';

function gateway(env: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = { STRIPE_SECRET_KEY: TEST_KEY, BACKEND_PUBLIC_URL: 'https://api.example.test', PAYMENT_EXPIRY_MINUTES: 30, ...env };
  return new StripeGateway({ get: (key: string) => values[key] } as unknown as ConfigService);
}

const input = {
  tranId: 'FBDTEST123',
  amount: 1234.5,
  currency: 'BDT' as const,
  productName: 'FarmerBD order CG-1',
  productCategory: 'Agricultural produce',
  numItems: 2,
  customer: { name: 'Buyer', email: 'buyer@example.test', phone: '01700000000', address: 'Road 1', city: 'Dhaka' },
  tag: 'ORDER_CHECKOUT',
};

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('StripeGateway', () => {
  it('accepts test-mode keys only', () => {
    expect(isStripeTestKey('sk_test_abc')).toBe(true);
    expect(isStripeTestKey('rk_test_abc')).toBe(true);
    expect(isStripeTestKey('sk_live_abc')).toBe(false);
    expect(isStripeTestKey('')).toBe(false);
    expect(gateway({ STRIPE_SECRET_KEY: 'sk_live_abc' }).isConfigured()).toBe(false);
    expect(gateway().isConfigured()).toBe(true);
  });

  it('does not call Stripe when unconfigured', async () => {
    const fetchFn = mockFetch(200, {});
    expect(await gateway({ STRIPE_SECRET_KEY: '' }).initSession(input)).toEqual({ ok: false, failureReason: 'PAYMENT_GATEWAY_NOT_CONFIGURED' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('creates a hosted Checkout Session in BDT poisha with our tran_id and return URLs', async () => {
    const fetchFn = mockFetch(200, { id: 'cs_test_abc', url: 'https://checkout.stripe.com/c/pay/cs_test_abc' });
    const before = Math.floor(Date.now() / 1000);
    const result = await gateway().initSession(input);
    expect(result).toEqual({ ok: true, sessionKey: 'cs_test_abc', gatewayUrl: 'https://checkout.stripe.com/c/pay/cs_test_abc' });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${TEST_KEY}`);
    expect(headers['Idempotency-Key']).toBe('checkout-FBDTEST123');
    const form = init.body as URLSearchParams;
    expect(form.get('mode')).toBe('payment');
    expect(form.get('line_items[0][price_data][currency]')).toBe('bdt');
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('123450');
    expect(form.get('line_items[0][quantity]')).toBe('1');
    expect(form.get('client_reference_id')).toBe('FBDTEST123');
    expect(form.get('metadata[tran_id]')).toBe('FBDTEST123');
    expect(form.get('success_url')).toBe('https://api.example.test/api/payments/stripe/return?tran_id=FBDTEST123&session_id={CHECKOUT_SESSION_ID}');
    expect(form.get('cancel_url')).toBe('https://api.example.test/api/payments/stripe/cancel?tran_id=FBDTEST123');
    expect(form.get('customer_email')).toBe('buyer@example.test');
    const expires = Number(form.get('expires_at'));
    // Stripe requires 30 min .. 24 h; we ask for 31 minutes with a 30-minute checkout.
    expect(expires - before).toBeGreaterThanOrEqual(31 * 60);
    expect(expires - before).toBeLessThanOrEqual(31 * 60 + 5);
  });

  it('keeps expires_at inside Stripe limits for any PAYMENT_EXPIRY_MINUTES', async () => {
    for (const [minutes, expected] of [[5, 31], [120, 121], [240, 241]] as const) {
      const fetchFn = mockFetch(200, { id: 'cs_test_x', url: 'https://checkout.stripe.com/x' });
      const now = Math.floor(Date.now() / 1000);
      await gateway({ PAYMENT_EXPIRY_MINUTES: minutes }).initSession(input);
      const form = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
      expect(Number(form.get('expires_at')) - now).toBeGreaterThanOrEqual(expected * 60);
      expect(Number(form.get('expires_at')) - now).toBeLessThanOrEqual(expected * 60 + 5);
    }
  });

  it('reports Stripe error messages and network failures as session failures', async () => {
    mockFetch(400, { error: { type: 'invalid_request_error', message: 'Amount must convert to at least 50 cents.' } });
    expect(await gateway().initSession(input)).toEqual({ ok: false, failureReason: 'Amount must convert to at least 50 cents.' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect(await gateway().initSession(input)).toEqual({ ok: false, failureReason: 'GATEWAY_UNREACHABLE' });
  });

  it('validate() retrieves the session server-side and maps paid -> VALID', async () => {
    const fetchFn = mockFetch(200, {
      id: 'cs_test_abc', client_reference_id: 'FBDTEST123', payment_status: 'paid', status: 'complete',
      amount_total: 123450, currency: 'bdt', payment_intent: 'pi_test_1',
    });
    const record = await gateway().validate('cs_test_abc');
    expect(String((fetchFn.mock.calls[0] as unknown as [string])[0])).toBe('https://api.stripe.com/v1/checkout/sessions/cs_test_abc');
    expect(record).toEqual({ status: 'VALID', tranId: 'FBDTEST123', valId: 'cs_test_abc', amount: '1234.50', currency: 'BDT', bankTranId: 'pi_test_1', cardType: 'STRIPE_CHECKOUT', riskLevel: 0 });
  });

  it('unpaid, unknown and malformed sessions never validate', async () => {
    expect(toStripeRecord({ id: 'cs_test_a', payment_status: 'unpaid', status: 'open' }).status).toBe('STRIPE_UNPAID');
    const fetchFn = mockFetch(404, { error: { message: 'No such checkout.session' } });
    expect((await gateway().validate('cs_test_missing'))?.status).toBe('STRIPE_HTTP_404');
    fetchFn.mockClear();
    expect((await gateway().validate('../../v1/charges'))?.status).toBe('INVALID_SESSION_ID');
    expect(fetchFn).not.toHaveBeenCalled();
    mockFetch(503, {});
    expect(await gateway().validate('cs_test_abc')).toBeNull();
  });

  it('queryByTranId() uses the stored session id', async () => {
    mockFetch(200, { id: 'cs_test_abc', client_reference_id: 'FBDTEST123', payment_status: 'paid', amount_total: 1000, currency: 'bdt' });
    expect(await gateway().queryByTranId('FBDTEST123', null)).toEqual([]);
    const records = await gateway().queryByTranId('FBDTEST123', 'cs_test_abc');
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 'VALID', amount: '10.00' });
  });

  it('converts to minor units without float drift', () => {
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(toMinorUnits(6505.63)).toBe(650563);
  });
});

describe('Stripe webhook signature', () => {
  const body = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {} } }));
  const now = 1_800_000_000;

  it('matches the documented scheme: HMAC-SHA256 hex of "<t>.<raw body>"', () => {
    const expected = createHmac('sha256', SECRET).update(`${now}.${body.toString()}`).digest('hex');
    expect(stripeSignatureHeader(SECRET, body, now)).toBe(`t=${now},v1=${expected}`);
    expect(verifyStripeWebhook(body, `t=${now},v1=${expected}`, SECRET, now)).toMatchObject({ id: 'evt_1' });
  });

  it('accepts any matching v1 (rolled secrets) and ignores v0', () => {
    const good = stripeSignatureHeader(SECRET, body, now).split('v1=')[1];
    const header = `t=${now},v0=${'0'.repeat(64)},v1=${'a'.repeat(64)},v1=${good}`;
    expect(verifyStripeWebhook(body, header, SECRET, now)).toMatchObject({ id: 'evt_1' });
  });

  it('rejects missing, malformed, wrong-secret, tampered and stale signatures', () => {
    const header = stripeSignatureHeader(SECRET, body, now);
    const cases: [Buffer | undefined, string | undefined, number][] = [
      [body, undefined, now],
      [body, 'garbage', now],
      [body, `t=${now}`, now],
      [body, stripeSignatureHeader('whsec_other', body, now), now],
      [Buffer.from(body.toString().replace('evt_1', 'evt_2')), header, now],
      [body, header, now + 301],
      [Buffer.alloc(0), header, now],
      [undefined, header, now],
    ];
    for (const [raw, sig, at] of cases) {
      expect(() => verifyStripeWebhook(raw, sig, SECRET, at)).toThrow(StripeSignatureError);
    }
    expect(() => verifyStripeWebhook(body, header, SECRET, now + 300)).not.toThrow();
  });
});

describe('Stripe event mapping', () => {
  const event = (type: string, object: Record<string, unknown>) => ({ type, data: { object } });
  const session = { id: 'cs_test_1', client_reference_id: 'FBD1', payment_status: 'paid' };

  it('maps paid completions to a VALID claim that still needs the server-side lookup', () => {
    expect(stripeEventToPayload(event('checkout.session.completed', session))).toEqual({ tran_id: 'FBD1', val_id: 'cs_test_1', status: 'VALID' });
    expect(stripeEventToPayload(event('checkout.session.async_payment_succeeded', session))?.status).toBe('VALID');
  });

  it('maps failures and expiry, and ignores pending or unrelated events', () => {
    expect(stripeEventToPayload(event('checkout.session.async_payment_failed', session))?.status).toBe('FAILED');
    expect(stripeEventToPayload(event('checkout.session.expired', { ...session, payment_status: 'unpaid' }))?.status).toBe('EXPIRED');
    expect(stripeEventToPayload(event('checkout.session.completed', { ...session, payment_status: 'unpaid' }))).toBeNull();
    expect(stripeEventToPayload(event('payment_intent.succeeded', session))).toBeNull();
    expect(stripeEventToPayload(event('checkout.session.completed', { id: 'cs_test_1' }))).toBeNull();
    expect(stripeEventToPayload(event('checkout.session.completed', { ...session, client_reference_id: null, metadata: { tran_id: 'FBD9' } }))?.tran_id).toBe('FBD9');
  });
});

describe('payment environment rules', () => {
  const base = { FRONTEND_URL: 'http://localhost:5173', DATABASE_URL: 'postgres://u@localhost/db', JWT_SECRET: 'x'.repeat(40) };
  const check = (extra: Record<string, string>) => envValidationSchema.validate({ ...base, ...extra }, { allowUnknown: true });

  it('defaults to Stripe and refuses live Stripe keys', () => {
    expect(check({}).value.PAYMENT_PROVIDER).toBe('stripe');
    expect(check({ STRIPE_SECRET_KEY: 'sk_test_abc' }).error).toBeUndefined();
    expect(check({ STRIPE_SECRET_KEY: 'sk_live_abc' }).error?.message).toMatch(/TEST key/);
    expect(check({ STRIPE_WEBHOOK_SECRET: 'not-a-secret' }).error).toBeDefined();
    expect(check({ PAYMENT_PROVIDER: 'paypal' }).error).toBeDefined();
  });

  it('needs SSLCommerz settings in production only when SSLCommerz is the provider', () => {
    expect(check({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'stripe' }).error?.message ?? '').not.toMatch(/SSLCOMMERZ/);
    expect(check({ NODE_ENV: 'production', PAYMENT_PROVIDER: 'sslcommerz' }).error?.message ?? '').toMatch(/SSLCOMMERZ/);
  });
});
