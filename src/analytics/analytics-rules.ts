import type { AnalyticsConfig } from './analytics.config.js';
import { RECOMMENDATION_CAUTION } from './analytics.config.js';

export type DemandClass = 'HIGH' | 'MODERATE' | 'LOW';
export type TrendClass = 'RISING' | 'STABLE' | 'FALLING' | 'INSUFFICIENT_DATA';
export type PriceClass = 'ABOVE' | 'IN_RANGE' | 'BELOW' | 'NO_BENCHMARK';
export type InventoryFlag = 'LOW_STOCK' | 'OVERSTOCK' | 'OUT_OF_STOCK_WITH_DEMAND';
export type Satisfaction = 'HIGH' | 'MEDIUM' | 'LOW' | 'INSUFFICIENT_DATA';

const round = (value: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** % change; null when there is no previous value to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return round(((current - previous) / previous) * 100, 1);
}

export function classifyDemand(orders: number, quantity: number, benchmarkMedian: number | null, cfg: AnalyticsConfig): DemandClass {
  const d = cfg.demand;
  if (orders <= d.lowMaxOrders) return 'LOW';
  if (benchmarkMedian === null || benchmarkMedian <= 0) return 'MODERATE';
  if (quantity <= d.lowFactor * benchmarkMedian) return 'LOW';
  if (orders >= d.highMinOrders && quantity >= d.highFactor * benchmarkMedian) return 'HIGH';
  return 'MODERATE';
}

export function classifyTrend(current: number, previous: number, previousOrders: number, cfg: AnalyticsConfig) {
  if (previousOrders < cfg.trend.minPreviousOrders || previous <= 0) {
    return { trend: 'INSUFFICIENT_DATA' as TrendClass, changePct: null };
  }
  const changePct = round(((current - previous) / previous) * 100, 1);
  const trend: TrendClass = changePct >= cfg.trend.risingPct ? 'RISING' : changePct <= cfg.trend.fallingPct ? 'FALLING' : 'STABLE';
  return { trend, changePct };
}

export function classifyPrice(price: number, benchmarkMedian: number | null, cfg: AnalyticsConfig) {
  if (benchmarkMedian === null || benchmarkMedian <= 0) return { position: 'NO_BENCHMARK' as PriceClass, diffPct: null };
  const diffPct = round(((price - benchmarkMedian) / benchmarkMedian) * 100, 1);
  const position: PriceClass = diffPct > cfg.price.bandPct ? 'ABOVE' : diffPct < -cfg.price.bandPct ? 'BELOW' : 'IN_RANGE';
  return { position, diffPct };
}

export interface InventoryInput {
  stock: number;
  lowStockThreshold: number | null;
  soldLast30: number;
  ordersLast30: number;
  demandLast30: number;
  windowDays: number;
}

export function classifyInventory(input: InventoryInput, cfg: AnalyticsConfig) {
  const avgDailySold = input.soldLast30 / input.windowDays;
  const daysOfCover = avgDailySold > 0 ? round(input.stock / avgDailySold, 1) : null;
  const flags: InventoryFlag[] = [];
  const belowThreshold = input.lowStockThreshold !== null && input.stock <= input.lowStockThreshold;
  if (input.stock > 0 && (belowThreshold || (daysOfCover !== null && daysOfCover < cfg.inventory.lowCoverDays))) {
    flags.push('LOW_STOCK');
  }
  const coverIsLong = daysOfCover === null ? input.stock > 0 : daysOfCover > cfg.inventory.overstockCoverDays;
  if (coverIsLong && input.ordersLast30 <= cfg.inventory.overstockMaxOrders) {
    flags.push('OVERSTOCK');
  }
  if (input.stock <= 0 && input.demandLast30 > 0) {
    flags.push('OUT_OF_STOCK_WITH_DEMAND');
  }
  return { avgDailySold: round(avgDailySold, 3), daysOfCover, flags };
}

export function classifySatisfaction(average: number | null, count: number, cfg: AnalyticsConfig): Satisfaction {
  if (average === null || count < cfg.reviews.minReviews) return 'INSUFFICIENT_DATA';
  if (average >= cfg.reviews.highAvg) return 'HIGH';
  if (average >= cfg.reviews.mediumAvg) return 'MEDIUM';
  return 'LOW';
}

/** month (1-12) -> index = that month's average sales / mean of all months. Needs >= minMonths of history. */
export function seasonalityIndex(monthly: { month: string; value: number }[], cfg: AnalyticsConfig) {
  if (monthly.length < cfg.seasonality.minMonths) {
    return { status: 'INSUFFICIENT_HISTORY' as const, monthsOfData: monthly.length, index: null };
  }
  const byCalendarMonth = new Map<number, number[]>();
  for (const row of monthly) {
    const m = Number(row.month.slice(5, 7));
    byCalendarMonth.set(m, [...(byCalendarMonth.get(m) ?? []), row.value]);
  }
  const mean = monthly.reduce((sum, row) => sum + row.value, 0) / monthly.length;
  const index = [...byCalendarMonth.entries()]
    .sort(([a], [b]) => a - b)
    .map(([month, values]) => ({
      month,
      index: mean > 0 ? round(values.reduce((s, v) => s + v, 0) / values.length / mean, 2) : null,
    }));
  return { status: 'OK' as const, monthsOfData: monthly.length, index };
}

export interface ProductSignals {
  productId: string;
  productName: string;
  status: string;
  trend: TrendClass;
  changePct: number | null;
  daysOfCover: number | null;
  inventoryFlags: InventoryFlag[];
  pricePosition: PriceClass;
  priceDiffPct: number | null;
  demandClass: DemandClass;
  ordersLast30: number;
  demandLast30: number;
  stock: number;
  reviewCount: number;
  negativePct: number | null;
}

export interface Recommendation {
  ruleId: 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6';
  productId: string;
  productName: string;
  message: string;
  messageBn: string;
  evidence: Record<string, unknown>;
  caution: string;
}

/** Stage 2 section 9.3, R1–R6. Deterministic: same input, same output. */
export function buildRecommendations(products: ProductSignals[], cfg: AnalyticsConfig): Recommendation[] {
  const out: Recommendation[] = [];
  const add = (p: ProductSignals, ruleId: Recommendation['ruleId'], message: string, messageBn: string, evidence: Record<string, unknown>) =>
    out.push({ ruleId, productId: p.productId, productName: p.productName, message, messageBn, evidence, caution: RECOMMENDATION_CAUTION });

  for (const p of products) {
    if (p.trend === 'RISING' && p.daysOfCover !== null && p.daysOfCover < cfg.recommendations.restockCoverDays) {
      add(p, 'R1', 'Consider restocking', 'Restock বিবেচনা করুন', { demandChangePct: p.changePct, daysOfCover: p.daysOfCover });
    }
    if (p.inventoryFlags.includes('OUT_OF_STOCK_WITH_DEMAND')) {
      add(p, 'R2', 'Adding stock could capture ongoing demand', 'Stock যোগ করলে চলমান demand ধরা যেতে পারে', { stock: p.stock, demandLast30: p.demandLast30 });
    }
    if (p.pricePosition === 'ABOVE' && p.demandClass === 'LOW') {
      add(p, 'R3', 'Review your price', 'দাম পুনর্বিবেচনা করুন', { priceAboveMedianPct: p.priceDiffPct, demandClass: p.demandClass });
    }
    if (p.reviewCount >= cfg.reviews.minReviews && p.negativePct !== null && p.negativePct >= cfg.recommendations.negativePct) {
      add(p, 'R4', 'Check product quality or description', 'পণ্যের মান বা বর্ণনা যাচাই করুন', { negativePct: p.negativePct, reviewCount: p.reviewCount });
    }
    if (p.status === 'ACTIVE' && p.ordersLast30 === 0) {
      add(p, 'R5', 'Check photos, description or price', 'ছবি, বর্ণনা বা দাম দেখুন', { ordersLast30: 0 });
    }
    if (p.inventoryFlags.includes('OVERSTOCK')) {
      add(p, 'R6', 'Consider a smaller minimum order or price', 'ছোট minimum order বা দাম বিবেচনা করুন', { daysOfCover: p.daysOfCover, ordersLast30: p.ordersLast30 });
    }
  }
  return out;
}

/** True when a cross-farmer bucket is large enough to show (privacy rule 9.5.3). */
export function bucketVisible(farmers: number, orders: number, cfg: AnalyticsConfig): boolean {
  return farmers >= cfg.minFarmersPerBucket && orders >= cfg.minOrdersPerBucket;
}
