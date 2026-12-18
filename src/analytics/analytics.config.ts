/**
 * Every analytics threshold in one place (Stage 2 section 9.2). Bucket sizes
 * and the default window can be changed with environment variables.
 */
export interface AnalyticsConfig {
  windowDays: number;
  minFarmersPerBucket: number;
  minOrdersPerBucket: number;
  demand: { highMinOrders: number; highFactor: number; lowMaxOrders: number; lowFactor: number };
  trend: { risingPct: number; fallingPct: number; minPreviousOrders: number };
  price: { bandPct: number; weeks: number };
  inventory: { lowCoverDays: number; overstockCoverDays: number; overstockMaxOrders: number };
  reviews: { highAvg: number; mediumAvg: number; minReviews: number; windowDays: number };
  seasonality: { minMonths: number };
  recommendations: { restockCoverDays: number; negativePct: number };
  maxRangeMonths: number;
}

function num(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function buildAnalyticsConfig(env: Record<string, unknown> = process.env): AnalyticsConfig {
  return {
    windowDays: num(env.ANALYTICS_DEFAULT_WINDOW_DAYS, 30),
    minFarmersPerBucket: num(env.ANALYTICS_MIN_FARMERS_PER_BUCKET, 3),
    minOrdersPerBucket: num(env.ANALYTICS_MIN_ORDERS_PER_BUCKET, 5),
    demand: { highMinOrders: 3, highFactor: 1.5, lowMaxOrders: 1, lowFactor: 0.5 },
    trend: { risingPct: 20, fallingPct: -20, minPreviousOrders: 3 },
    price: { bandPct: 10, weeks: 12 },
    inventory: { lowCoverDays: 7, overstockCoverDays: 90, overstockMaxOrders: 1 },
    reviews: { highAvg: 4, mediumAvg: 3, minReviews: 5, windowDays: 90 },
    seasonality: { minMonths: 12 },
    recommendations: { restockCoverDays: 14, negativePct: 30 },
    maxRangeMonths: 24,
  };
}

export const DATA_SCOPE = 'FARMERBD_PLATFORM_ONLY' as const;
export const DATA_SCOPE_NOTE =
  'These figures come only from transactions made on FarmerBD. They do not represent the whole Bangladesh market.';
export const RECOMMENDATION_CAUTION =
  'Suggestion based on past FarmerBD data only; it is not a guarantee of future results.';
