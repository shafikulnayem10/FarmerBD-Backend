import { buildAnalyticsConfig } from './analytics.config.js';
import {
  bucketVisible,
  buildRecommendations,
  classifyDemand,
  classifyInventory,
  classifyPrice,
  classifySatisfaction,
  classifyTrend,
  median,
  percentChange,
  type ProductSignals,
  seasonalityIndex,
} from './analytics-rules.js';

const cfg = buildAnalyticsConfig({});

const product = (overrides: Partial<ProductSignals>): ProductSignals => ({
  productId: 'p1',
  productName: 'Potato',
  status: 'ACTIVE',
  trend: 'STABLE',
  changePct: 0,
  daysOfCover: 30,
  inventoryFlags: [],
  pricePosition: 'IN_RANGE',
  priceDiffPct: 0,
  demandClass: 'MODERATE',
  ordersLast30: 5,
  demandLast30: 50,
  stock: 100,
  reviewCount: 0,
  negativePct: null,
  ...overrides,
});

describe('analytics config', () => {
  it('uses the Stage 2 defaults and env overrides', () => {
    expect(cfg.minFarmersPerBucket).toBe(3);
    expect(cfg.minOrdersPerBucket).toBe(5);
    expect(cfg.windowDays).toBe(30);
    expect(buildAnalyticsConfig({ ANALYTICS_MIN_FARMERS_PER_BUCKET: '5' }).minFarmersPerBucket).toBe(5);
    expect(buildAnalyticsConfig({ ANALYTICS_MIN_FARMERS_PER_BUCKET: 'abc' }).minFarmersPerBucket).toBe(3);
  });
});

describe('median / percentChange', () => {
  it('computes medians', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
  it('returns null without a previous value', () => {
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(12, 10)).toBe(20);
  });
});

describe('classifyDemand', () => {
  it('HIGH needs >=3 orders and >=1.5x median', () => {
    expect(classifyDemand(3, 15, 10, cfg)).toBe('HIGH');
    expect(classifyDemand(2, 50, 10, cfg)).toBe('MODERATE');
  });
  it('LOW for <=1 order or <=0.5x median', () => {
    expect(classifyDemand(1, 100, 10, cfg)).toBe('LOW');
    expect(classifyDemand(4, 5, 10, cfg)).toBe('LOW');
  });
  it('MODERATE otherwise or without benchmark', () => {
    expect(classifyDemand(3, 10, 10, cfg)).toBe('MODERATE');
    expect(classifyDemand(5, 10, null, cfg)).toBe('MODERATE');
  });
});

describe('classifyTrend', () => {
  it('needs at least 3 previous orders', () => {
    expect(classifyTrend(100, 10, 2, cfg).trend).toBe('INSUFFICIENT_DATA');
  });
  it('RISING at +20%, FALLING at -20%, else STABLE', () => {
    expect(classifyTrend(120, 100, 3, cfg)).toEqual({ trend: 'RISING', changePct: 20 });
    expect(classifyTrend(80, 100, 3, cfg)).toEqual({ trend: 'FALLING', changePct: -20 });
    expect(classifyTrend(110, 100, 3, cfg).trend).toBe('STABLE');
  });
});

describe('classifyPrice', () => {
  it('uses a +-10% band around the median', () => {
    expect(classifyPrice(111, 100, cfg).position).toBe('ABOVE');
    expect(classifyPrice(110, 100, cfg).position).toBe('IN_RANGE');
    expect(classifyPrice(89, 100, cfg).position).toBe('BELOW');
    expect(classifyPrice(50, null, cfg).position).toBe('NO_BENCHMARK');
  });
});

describe('classifyInventory', () => {
  const base = { stock: 10, lowStockThreshold: null, soldLast30: 0, ordersLast30: 0, demandLast30: 0, windowDays: 30 };
  it('LOW_STOCK by threshold or cover < 7 days', () => {
    expect(classifyInventory({ ...base, lowStockThreshold: 10 }, cfg).flags).toContain('LOW_STOCK');
    const fast = classifyInventory({ ...base, soldLast30: 60, ordersLast30: 10 }, cfg); // 2/day -> 5 days
    expect(fast.daysOfCover).toBe(5);
    expect(fast.flags).toContain('LOW_STOCK');
  });
  it('OVERSTOCK when cover > 90 days and <=1 order', () => {
    expect(classifyInventory({ ...base, stock: 1000, soldLast30: 3, ordersLast30: 1 }, cfg).flags).toContain('OVERSTOCK');
    expect(classifyInventory({ ...base, stock: 1000, soldLast30: 3, ordersLast30: 2 }, cfg).flags).not.toContain('OVERSTOCK');
  });
  it('OUT_OF_STOCK_WITH_DEMAND when stock is 0 and demand exists', () => {
    const result = classifyInventory({ ...base, stock: 0, demandLast30: 5 }, cfg);
    expect(result.flags).toEqual(['OUT_OF_STOCK_WITH_DEMAND']);
  });
});

describe('classifySatisfaction', () => {
  it('needs 5 reviews', () => {
    expect(classifySatisfaction(5, 4, cfg)).toBe('INSUFFICIENT_DATA');
    expect(classifySatisfaction(4, 5, cfg)).toBe('HIGH');
    expect(classifySatisfaction(3.5, 5, cfg)).toBe('MEDIUM');
    expect(classifySatisfaction(2.9, 5, cfg)).toBe('LOW');
  });
});

describe('seasonalityIndex', () => {
  it('needs 12 months of history', () => {
    const months = Array.from({ length: 11 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, '0')}`, value: 10 }));
    expect(seasonalityIndex(months, cfg).status).toBe('INSUFFICIENT_HISTORY');
  });
  it('index = month / mean of all months', () => {
    const months = Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, '0')}`, value: i === 0 ? 30 : 10 }));
    const result = seasonalityIndex(months, cfg);
    expect(result.status).toBe('OK');
    // mean = (30 + 110) / 12 = 11.67; Jan = 30 / 11.67 = 2.57
    expect(result.index![0]).toEqual({ month: 1, index: 2.57 });
  });
});

describe('bucketVisible (privacy rule 9.5.3)', () => {
  it('hides buckets with fewer than 3 farmers or 5 orders', () => {
    expect(bucketVisible(2, 100, cfg)).toBe(false);
    expect(bucketVisible(3, 4, cfg)).toBe(false);
    expect(bucketVisible(3, 5, cfg)).toBe(true);
  });
});

describe('buildRecommendations R1-R6', () => {
  it('fires each rule on its exact condition, with evidence and a caution', () => {
    const recs = buildRecommendations(
      [
        product({ productId: 'r1', trend: 'RISING', changePct: 40, daysOfCover: 10 }),
        product({ productId: 'r2', stock: 0, inventoryFlags: ['OUT_OF_STOCK_WITH_DEMAND'] }),
        product({ productId: 'r3', pricePosition: 'ABOVE', priceDiffPct: 25, demandClass: 'LOW' }),
        product({ productId: 'r4', reviewCount: 5, negativePct: 40 }),
        product({ productId: 'r5', ordersLast30: 0 }),
        product({ productId: 'r6', inventoryFlags: ['OVERSTOCK'] }),
      ],
      cfg,
    );
    const ids = recs.map((r) => `${r.productId}:${r.ruleId}`);
    expect(ids).toEqual(expect.arrayContaining(['r1:R1', 'r2:R2', 'r3:R3', 'r4:R4', 'r5:R5', 'r6:R6']));
    for (const rec of recs) {
      expect(rec.caution).toMatch(/not a guarantee/);
      expect(Object.keys(rec.evidence).length).toBeGreaterThan(0);
    }
  });
  it('fires nothing for a healthy product and is deterministic', () => {
    const input = [product({})];
    expect(buildRecommendations(input, cfg)).toEqual([]);
    const risky = [product({ trend: 'RISING', changePct: 50, daysOfCover: 3 })];
    expect(buildRecommendations(risky, cfg)).toEqual(buildRecommendations(risky, cfg));
  });
  it('R4 needs at least 5 reviews', () => {
    expect(buildRecommendations([product({ reviewCount: 4, negativePct: 100 })], cfg)).toEqual([]);
  });
});
