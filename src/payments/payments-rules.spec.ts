import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { mapDatabaseError, mapHttpException } from '../common/filters/global-exception.filter.js';
import { nextStartDate } from '../subscriptions/subscriptions.service.js';
import type { GatewayPaymentRecord } from './gateway/payment-gateway.interface.js';
import { sanitizePaymentPayload } from './payload-sanitizer.js';
import { generateTranId, isMatchingPayment } from './payments.service.js';

const tx = { tranId: 'FBDTEST1', amount: 450, currency: 'BDT' };
const record = (overrides: Partial<GatewayPaymentRecord>): GatewayPaymentRecord =>
  ({ status: 'VALID', tranId: 'FBDTEST1', amount: '450.00', currency: 'BDT', valId: 'v1', riskLevel: 0, ...overrides }) as GatewayPaymentRecord;

describe('isMatchingPayment (server-side verification)', () => {
  it('accepts VALID/VALIDATED with exact tran_id, amount and currency', () => {
    expect(isMatchingPayment(record({}), tx)).toBe(true);
    expect(isMatchingPayment(record({ status: 'VALIDATED' }), tx)).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isMatchingPayment(record({ status: 'FAILED' }), tx)).toBe(false);
    expect(isMatchingPayment(record({ tranId: 'OTHER' }), tx)).toBe(false);
    expect(isMatchingPayment(record({ amount: '449.99' }), tx)).toBe(false);
    expect(isMatchingPayment(record({ amount: null }), tx)).toBe(false);
    expect(isMatchingPayment(record({ currency: 'USD' }), tx)).toBe(false);
  });
  it('generates unique transaction ids', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateTranId()));
    expect(ids.size).toBe(200);
    expect([...ids][0]).toMatch(/^FBD[0-9A-Z]+$/);
  });
});

describe('sanitizePaymentPayload', () => {
  it('keeps only whitelisted fields', () => {
    const clean = sanitizePaymentPayload({ tran_id: 'X', status: 'VALID', card_no: '4111111111111111', cus_email: 'a@b.c', amount: 10 });
    expect(clean).toEqual({ tran_id: 'X', status: 'VALID', amount: '10' });
  });
  it('handles junk input', () => {
    expect(sanitizePaymentPayload(null)).toEqual({});
    expect(sanitizePaymentPayload('x')).toEqual({});
  });
});

describe('subscription stacking', () => {
  it('starts now, or when current coverage ends', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    const later = new Date('2027-01-10T00:00:00Z');
    expect(nextStartDate(now, null)).toBe(now);
    expect(nextStartDate(now, new Date('2026-12-01T00:00:00Z'))).toBe(now);
    expect(nextStartDate(now, later)).toBe(later);
  });
});

describe('error mapping', () => {
  it('maps PostgreSQL errors without leaking SQL', () => {
    expect(mapDatabaseError({ code: '23505', detail: 'Key (email)=(x) exists' })).toMatchObject({ status: 409, code: 'DUPLICATE' });
    expect(mapDatabaseError({ code: '57014' })).toMatchObject({ status: 503, code: 'QUERY_TIMEOUT' });
    expect(mapDatabaseError({ code: '99999' })).toBeNull();
  });
  it('keeps code and upgradeUrl from HttpExceptions', () => {
    const premium = mapHttpException(
      new ForbiddenException({ message: 'Premium needed', code: 'PREMIUM_REQUIRED', upgradeUrl: 'https://app/subscription' }),
    );
    expect(premium).toMatchObject({ status: 403, code: 'PREMIUM_REQUIRED', upgradeUrl: 'https://app/subscription' });
    expect(mapHttpException(new BadRequestException(['a must be a string']))).toMatchObject({
      message: 'Validation failed',
      details: ['a must be a string'],
    });
    expect(mapHttpException(new NotFoundException('Order not found')).message).toBe('Order not found');
  });
});
