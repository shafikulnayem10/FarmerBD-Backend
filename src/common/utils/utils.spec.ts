import { detectImageKind } from '../../media/image-validation.js';
import { computeDeliveryFee, haversineKm } from '../../pricing/pricing-math.js';
import { presetRange, reportPeriod } from '../../reports/dtos/report-period.dto.js';
import { summarizeRatings } from '../../reviews/rating-summary.js';
import { isStrongPassword, isWithinBcryptLimit } from '../validators/password.decorator.js';
import { toCsv } from './csv.js';
import { containsPattern, escapeLike } from './escape-like.js';
import { maskName } from './mask-name.js';
import { roundMoney, sameMoney, toPaisa } from './money.js';
import { isPaginated, paginate } from './pagination.js';
import { previousPeriod, resolvePeriod, shiftDate } from './period.js';
import { isBdPhone, normalizeBdPhone } from './phone.js';

describe('money', () => {
  it('rounds to paisa and compares exactly', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(toPaisa('299.00')).toBe(29900);
    expect(sameMoney('299', 299.0)).toBe(true);
    expect(sameMoney(299.01, 299)).toBe(false);
  });
});

describe('delivery fee formula (one formula everywhere)', () => {
  const settings = { mileageKmPerLiter: 8, operatingFactor: 2.5, baseFare: 150, minFare: 300, roadDistanceFactor: 1.3 };
  it('never goes below the minimum fare', () => {
    expect(computeDeliveryFee(0, 110, settings).fee).toBe(300);
  });
  it('applies road factor, mileage, diesel price and operating factor', () => {
    // 100 km straight -> 130 road km; 130/8*110 = 1787.5 fuel; 150 + 1787.5*2.5 = 4618.75
    expect(computeDeliveryFee(100, 110, settings)).toEqual({ fee: 4618.75, distanceKm: 130 });
  });
  it('haversine is symmetric and zero for the same point', () => {
    const dhaka = { latitude: 23.81, longitude: 90.41 };
    const ctg = { latitude: 22.36, longitude: 91.78 };
    expect(haversineKm(dhaka, dhaka)).toBe(0);
    expect(haversineKm(dhaka, ctg)).toBeCloseTo(haversineKm(ctg, dhaka), 6);
    expect(haversineKm(dhaka, ctg)).toBeGreaterThan(200);
    expect(haversineKm(dhaka, ctg)).toBeLessThan(230);
  });
});

describe('phone and password rules', () => {
  it('normalises +880 numbers and validates BD mobiles', () => {
    expect(normalizeBdPhone('+880 1712-345678')).toBe('01712345678');
    expect(isBdPhone('01712345678')).toBe(true);
    expect(isBdPhone('01212345678')).toBe(false);
    expect(isBdPhone('0171234567')).toBe(false);
  });
  it('requires a strong password within the bcrypt limit', () => {
    expect(isStrongPassword('Weakpass')).toBe(false);
    expect(isStrongPassword('Str0ng!Pass')).toBe(true);
    expect(isWithinBcryptLimit('a'.repeat(73))).toBe(false);
  });
});

describe('text helpers', () => {
  it('escapes LIKE wildcards', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
    expect(containsPattern('a_b')).toBe('%a\\_b%');
  });
  it('masks reviewer names', () => {
    expect(maskName('Rahim Uddin Khan')).toBe('Rahim K.');
    expect(maskName('Rahim')).toBe('Rahim');
    expect(maskName('  ')).toBe('FarmerBD buyer');
  });
  it('writes safe CSV (quotes and formula injection)', () => {
    const csv = toCsv([{ a: 'x,y', b: '=SUM(A1)' }], [
      { header: 'a', value: (r) => r.a },
      { header: 'b', value: (r) => r.b },
    ]);
    expect(csv.startsWith('﻿a,b\r\n')).toBe(true);
    expect(csv).toContain('"x,y"');
    expect(csv).toContain("'=SUM(A1)");
  });
});

describe('pagination', () => {
  it('builds meta and is detectable', () => {
    const page = paginate([1, 2], 5, 1, 2);
    expect(page.meta).toMatchObject({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect(isPaginated(page)).toBe(true);
    expect(isPaginated({ data: [] })).toBe(false);
  });
});

describe('image validation by magic bytes', () => {
  it('detects real types and rejects disguised files', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
    expect(detectImageKind(jpeg)).toBe('jpeg');
    expect(detectImageKind(png)).toBe('png');
    expect(detectImageKind(webp)).toBe('webp');
    expect(detectImageKind(Buffer.from('<?php echo 1; ?>....'))).toBeNull();
    expect(detectImageKind(null)).toBeNull();
  });
});

describe('rating summary', () => {
  it('splits positive / neutral / negative deterministically', () => {
    const s = summarizeRatings({ 5: 2, 4: 1, 3: 1, 1: 1 });
    expect(s.total).toBe(5);
    expect(s.average).toBe(3.6);
    expect(s.positivePct).toBe(60);
    expect(s.neutralPct).toBe(20);
    expect(s.negativePct).toBe(20);
    expect(summarizeRatings({}).average).toBeNull();
  });
});

describe('report periods (Asia/Dhaka)', () => {
  it('starts days at Dhaka midnight', () => {
    const p = resolvePeriod('2026-01-01', '2026-01-31', 30);
    expect(p.start.toISOString()).toBe('2025-12-31T18:00:00.000Z');
    expect(p.end.toISOString()).toBe('2026-01-31T18:00:00.000Z');
    expect(p.days).toBe(31);
  });
  it('rejects reversed and over-long ranges', () => {
    expect(() => resolvePeriod('2026-02-01', '2026-01-01', 30)).toThrow();
    expect(() => resolvePeriod('2020-01-01', '2026-01-01', 30)).toThrow(/24 months/);
  });
  it('previous period has the same length and ends the day before', () => {
    const prev = previousPeriod(resolvePeriod('2026-03-01', '2026-03-10', 30));
    expect(prev).toMatchObject({ from: '2026-02-19', to: '2026-02-28', days: 10 });
    expect(shiftDate('2024-02-28', 1)).toBe('2024-02-29');
  });
  it('resolves presets with ISO weeks', () => {
    // 2026-12-17 is a Thursday
    expect(presetRange('THIS_WEEK', '2026-12-17')).toEqual({ from: '2026-12-14', to: '2026-12-17' });
    expect(presetRange('LAST_WEEK', '2026-12-17')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(presetRange('LAST_MONTH', '2026-03-05')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(reportPeriod({ from: '2025-01-01', to: '2025-12-31' }).groupBy).toBe('month');
  });
});
