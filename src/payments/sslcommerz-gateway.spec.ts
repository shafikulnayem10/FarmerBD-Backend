import { SslcommerzGateway, toGatewayRecord } from './gateway/sslcommerz.gateway.js';
import { sanitizePaymentPayload } from './payload-sanitizer.js';

/** The real SSLCommerz client, with the network replaced by a mock (no credentials, no internet). */
function gateway(env: Record<string, unknown>) {
  return new SslcommerzGateway({ get: (key: string) => env[key] } as never);
}

const input = {
  tranId: 'FBD-TEST-1',
  amount: 1234.5,
  currency: 'BDT' as const,
  customer: { name: 'Rahim', email: 'rahim@example.com', phone: '01712345678', address: 'Road 1', city: 'Dhaka' },
  numItems: 2,
  productName: 'Potato, Rice',
  productCategory: 'agriculture',
  tag: 'CHECKOUT',
};

const creds = { SSLCOMMERZ_STORE_ID: 'teststore', SSLCOMMERZ_STORE_PASSWORD: 'testpass@ssl', BACKEND_PUBLIC_URL: 'https://api.example.com/' };

afterEach(() => vi.unstubAllGlobals());

describe('toGatewayRecord', () => {
  it('prefers the merchant currency_amount/currency_type over converted values', () => {
    const rec = toGatewayRecord({ status: 'VALID', tran_id: 'T', val_id: 'V', amount: '10.5', currency: 'USD', currency_amount: '1234.50', currency_type: 'BDT', risk_level: '0' });
    expect(rec).toMatchObject({ status: 'VALID', tranId: 'T', valId: 'V', amount: '1234.50', currency: 'BDT', riskLevel: 0 });
  });

  it('never turns objects from an untrusted response into "[object Object]"', () => {
    const rec = toGatewayRecord({ status: { evil: true }, tran_id: ['T'], amount: { x: 1 } });
    expect(rec).toMatchObject({ status: '', tranId: null, amount: null });
    expect(sanitizePaymentPayload({ tran_id: { $gt: '' }, status: 'VALID' })).toEqual({ status: 'VALID' });
  });

  it('maps missing values to null', () => {
    expect(toGatewayRecord({})).toMatchObject({ status: '', tranId: null, amount: null, riskLevel: null });
  });
});

describe('SslcommerzGateway', () => {
  it('refuses to start a session without credentials and makes no network call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(gateway({}).initSession(input)).resolves.toEqual({ ok: false, failureReason: 'PAYMENT_GATEWAY_NOT_CONFIGURED' });
    await expect(gateway({}).validate('V')).resolves.toBeNull();
    await expect(gateway({}).queryByTranId('T')).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts a v4 session to the SANDBOX with derived callback URLs', async () => {
    const fetchMock = vi.fn(async () => ({ json: async () => ({ status: 'SUCCESS', GatewayPageURL: 'https://sandbox.sslcommerz.com/pay/x', sessionkey: 'S1' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await gateway(creds).initSession(input);
    expect(result).toEqual({ ok: true, sessionKey: 'S1', gatewayUrl: 'https://sandbox.sslcommerz.com/pay/x' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: URLSearchParams }];
    expect(url).toBe('https://sandbox.sslcommerz.com/gwprocess/v4/api.php');
    expect(init.body.get('total_amount')).toBe('1234.50');
    expect(init.body.get('currency')).toBe('BDT');
    expect(init.body.get('ipn_url')).toBe('https://api.example.com/api/payments/sslcommerz/ipn');
    expect(init.body.get('success_url')).toBe('https://api.example.com/api/payments/sslcommerz/success');
  });

  it('uses the live host only when SSLCOMMERZ_IS_LIVE is true', async () => {
    const fetchMock = vi.fn(async () => ({ json: async () => ({ status: 'FAILED', failedreason: 'Store inactive' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await gateway({ ...creds, SSLCOMMERZ_IS_LIVE: true }).initSession(input);
    expect(result).toEqual({ ok: false, failureReason: 'Store inactive' });
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('securepay.sslcommerz.com');
  });

  it('reports an unreachable gateway: a lookup throws so it is not read as unpaid', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('timeout'))));
    await expect(gateway(creds).initSession(input)).resolves.toEqual({ ok: false, failureReason: 'GATEWAY_UNREACHABLE' });
    await expect(gateway(creds).validate('V')).resolves.toBeNull();
    await expect(gateway(creds).queryByTranId('T')).rejects.toThrow('could not be reached');
  });

  it.each([429, 503])('treats HTTP %i as "unknown", not as a rejection', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status, json: async () => ({}) })));
    await expect(gateway(creds).validate('V')).resolves.toBeNull();
    await expect(gateway(creds).queryByTranId('T')).rejects.toThrow('could not be reached');
  });

  it('validates by val_id and queries by tran_id', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ json: async () => ({ status: 'VALID', tran_id: 'T', val_id: 'V', amount: '100.00', currency: 'BDT' }) })
      .mockResolvedValueOnce({ json: async () => ({ element: [{ status: 'VALIDATED', tran_id: 'T', amount: '100.00', currency: 'BDT' }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const gw = gateway(creds);
    await expect(gw.validate('V')).resolves.toMatchObject({ status: 'VALID', amount: '100.00' });
    await expect(gw.queryByTranId('T')).resolves.toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('validationserverAPI.php');
    expect(String(fetchMock.mock.calls[1][0])).toContain('merchantTransIDvalidationAPI.php');
  });
});