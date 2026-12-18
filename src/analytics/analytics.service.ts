import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { DataSource } from 'typeorm';
import { roundMoney } from '../common/utils/money.js';
import { type GroupBy, type Period, previousPeriod, resolvePeriod } from '../common/utils/period.js';
import { type AnalyticsConfig, buildAnalyticsConfig, DATA_SCOPE, DATA_SCOPE_NOTE } from './analytics.config.js';
import {
  buildRecommendations,
  bucketVisible,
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

/** Orders that count as demand (Stage 2 section 9.1): paid-for or COD, incl. REJECTED. */
export const DEMAND_SQL = `o.status <> 'PAYMENT_PENDING'
  AND NOT (o.status = 'CANCELLED' AND COALESCE(o.cancellation_reason, '') IN ('PAYMENT_EXPIRED', 'PAYMENT_REJECTED'))`;
/** Orders whose stock actually left the farm (for days of cover). */
const MOVED_SQL = `o.status NOT IN ('PAYMENT_PENDING', 'CANCELLED', 'REJECTED')`;

const PRIVATE_TTL_MS = 10 * 60_000;
const BENCHMARK_TTL_MS = 60 * 60_000;
const n = (value: unknown) => Number(value ?? 0);
type Row = Record<string, unknown>;

interface ProductRow {
  id: string;
  name: string;
  status: string;
  category_id: string;
  unit: string;
  price: number;
  stock: number;
  low_stock_threshold: number | null;
}

interface Qty {
  qty: number;
  orders: number;
}

/**
 * Deterministic, rule-based farmer analytics from PostgreSQL aggregates only
 * (no ML, NLP or LLM). Every private method takes the farmer id resolved from
 * the JWT and filters with `o.farmer_id = $1` / `farmer_id = $1`.
 */
@Injectable()
export class AnalyticsService {
  readonly cfg: AnalyticsConfig;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
    config: ConfigService,
  ) {
    this.cfg = buildAnalyticsConfig({
      ANALYTICS_DEFAULT_WINDOW_DAYS: config.get('ANALYTICS_DEFAULT_WINDOW_DAYS'),
      ANALYTICS_MIN_FARMERS_PER_BUCKET: config.get('ANALYTICS_MIN_FARMERS_PER_BUCKET'),
      ANALYTICS_MIN_ORDERS_PER_BUCKET: config.get('ANALYTICS_MIN_ORDERS_PER_BUCKET'),
    });
  }

  private envelope<T extends object>(body: T, period: Period | null, ordersUsed: number) {
    return {
      ...body,
      dataScope: DATA_SCOPE,
      scopeNote: DATA_SCOPE_NOTE,
      generatedAt: new Date().toISOString(),
      window: period ? { from: period.from, to: period.to, days: period.days } : null,
      dataQuality: {
        ordersUsed,
        level: ordersUsed >= 30 ? 'GOOD' : ordersUsed >= 5 ? 'LIMITED' : 'VERY_LIMITED',
      },
    };
  }

  private async cached<T>(key: string, ttl: number, compute: () => Promise<T>): Promise<T> {
    const hit = await this.cache.get<T>(key);
    if (hit !== undefined && hit !== null) return hit;
    const value = await compute();
    await this.cache.set(key, value, ttl);
    return value;
  }

  private defaultPeriod() {
    return resolvePeriod(undefined, undefined, this.cfg.windowDays);
  }

  // ---------------- FREE (limited) / PREMIUM (full) ----------------

  async overview(farmerId: string, premium: boolean) {
    return this.cached(`analytics:${farmerId}:overview:${premium}`, PRIVATE_TTL_MS, async () => {
      const period = this.defaultPeriod();
      const sales = await this.realizedTotals(farmerId, period);
      const top: Row[] = await this.dataSource.query(
        `SELECT oi.product_id AS "productId", MAX(oi.product_name) AS name,
                SUM(oi.line_total) AS revenue, SUM(oi.quantity) AS quantity, COUNT(DISTINCT o.id)::int AS orders
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE o.farmer_id = $1 AND o.status = 'COMPLETED' AND o.completed_at >= $2 AND o.completed_at < $3
          GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 5`,
        [farmerId, period.start, period.end],
      );
      const lowStock: Row[] = await this.dataSource.query(
        `SELECT id AS "productId", name, available_quantity AS stock, low_stock_threshold AS threshold, unit
           FROM products
          WHERE farmer_id = $1 AND deleted_at IS NULL AND status IN ('ACTIVE', 'OUT_OF_STOCK')
            AND (available_quantity <= 0 OR (low_stock_threshold IS NOT NULL AND available_quantity <= low_stock_threshold))
          ORDER BY available_quantity ASC LIMIT 20`,
        [farmerId],
      );
      const [rating] = await this.dataSource.query(
        `SELECT ROUND(AVG(rating)::numeric, 2) AS avg, COUNT(*)::int AS count
           FROM reviews WHERE farmer_id = $1 AND status = 'VISIBLE'`,
        [farmerId],
      );
      const [pending] = await this.dataSource.query(
        `SELECT COUNT(*)::int AS n FROM orders WHERE farmer_id = $1 AND status = 'PENDING'`,
        [farmerId],
      );
      return this.envelope(
        {
          tier: premium ? 'PREMIUM' : 'FREE',
          sales,
          pendingOrders: n(pending?.n),
          topProducts: top.map((row) => ({
            productId: row.productId,
            name: row.name,
            revenue: roundMoney(n(row.revenue)),
            quantity: n(row.quantity),
            orders: n(row.orders),
          })),
          lowStock: lowStock.map((row) => ({
            productId: row.productId,
            name: row.name,
            unit: row.unit,
            stock: n(row.stock),
            threshold: row.threshold === null ? null : n(row.threshold),
          })),
          rating: { average: rating?.avg === null || rating?.avg === undefined ? null : n(rating.avg), count: n(rating?.count) },
        },
        period,
        sales.orders,
      );
    });
  }

  async inventory(farmerId: string, premium: boolean) {
    return this.cached(`analytics:${farmerId}:inventory:${premium}`, PRIVATE_TTL_MS, async () => {
      const period = this.defaultPeriod();
      const products = await this.farmerProducts(farmerId);
      const moved = await this.productQuantities(farmerId, period, MOVED_SQL);
      const demand = await this.productQuantities(farmerId, period, DEMAND_SQL);
      const rows = products.map((p) => {
        const inv = classifyInventory(
          {
            stock: p.stock,
            lowStockThreshold: p.low_stock_threshold,
            soldLast30: moved.get(p.id)?.qty ?? 0,
            ordersLast30: moved.get(p.id)?.orders ?? 0,
            demandLast30: demand.get(p.id)?.qty ?? 0,
            windowDays: period.days,
          },
          this.cfg,
        );
        const base = { productId: p.id, name: p.name, unit: p.unit, stock: p.stock, lowStockThreshold: p.low_stock_threshold };
        // FREE: only the low-stock list. PREMIUM: cover, overstock, out-of-stock-with-demand.
        return premium ? { ...base, ...inv } : { ...base, flags: inv.flags.filter((flag) => flag === 'LOW_STOCK') };
      });
      return this.envelope(
        {
          tier: premium ? 'PREMIUM' : 'FREE',
          products: premium ? rows : rows.filter((row) => row.flags.length > 0),
          rules: premium ? this.cfg.inventory : undefined,
        },
        period,
        [...moved.values()].reduce((sum, v) => sum + v.orders, 0),
      );
    });
  }

  async reviews(farmerId: string, premium: boolean) {
    return this.cached(`analytics:${farmerId}:reviews:${premium}`, PRIVATE_TTL_MS, async () => {
      const [all] = await this.dataSource.query(
        `SELECT ROUND(AVG(rating)::numeric, 2) AS avg, COUNT(*)::int AS count
           FROM reviews WHERE farmer_id = $1 AND status = 'VISIBLE'`,
        [farmerId],
      );
      const average = all?.avg === null || all?.avg === undefined ? null : n(all.avg);
      const total = n(all?.count);
      const base = { tier: premium ? 'PREMIUM' : 'FREE', average, total };
      if (!premium) return this.envelope(base, null, 0);

      const days = this.cfg.reviews.windowDays;
      const dist: { rating: number; n: number }[] = await this.dataSource.query(
        `SELECT rating, COUNT(*)::int AS n FROM reviews WHERE farmer_id = $1 AND status = 'VISIBLE' GROUP BY rating`,
        [farmerId],
      );
      const distribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      for (const row of dist) distribution[row.rating] = row.n;
      const pct = (x: number) => (total ? Math.round((x / total) * 1000) / 10 : 0);
      const [w] = await this.dataSource.query(
        `SELECT
           ROUND((AVG(rating) FILTER (WHERE created_at >= now() - make_interval(days => $2)))::numeric, 2) AS cur_avg,
           (COUNT(*) FILTER (WHERE created_at >= now() - make_interval(days => $2)))::int AS cur_n,
           (COUNT(*) FILTER (WHERE created_at >= now() - make_interval(days => $2) AND rating >= 4))::int AS cur_pos,
           ROUND((AVG(rating) FILTER (WHERE created_at < now() - make_interval(days => $2)
                                        AND created_at >= now() - make_interval(days => $2 * 2)))::numeric, 2) AS prev_avg,
           (COUNT(*) FILTER (WHERE created_at < now() - make_interval(days => $2)
                              AND created_at >= now() - make_interval(days => $2 * 2)))::int AS prev_n
         FROM reviews WHERE farmer_id = $1 AND status = 'VISIBLE'`,
        [farmerId, days],
      );
      const negatives: Row[] = await this.dataSource.query(
        `SELECT r.product_id AS "productId", p.name, COUNT(*)::int AS negative
           FROM reviews r JOIN products p ON p.id = r.product_id
          WHERE r.farmer_id = $1 AND r.status = 'VISIBLE' AND r.rating <= 2
          GROUP BY r.product_id, p.name ORDER BY negative DESC, p.name LIMIT 3`,
        [farmerId],
      );
      const curN = n(w?.cur_n);
      const curPosPct = curN ? Math.round((n(w?.cur_pos) / curN) * 100) : 0;
      return this.envelope(
        {
          ...base,
          distribution,
          positivePct: pct(distribution[4] + distribution[5]),
          neutralPct: pct(distribution[3]),
          negativePct: pct(distribution[1] + distribution[2]),
          satisfaction: classifySatisfaction(average, total, this.cfg),
          trend: {
            windowDays: days,
            currentAverage: w?.cur_avg === null ? null : n(w?.cur_avg),
            currentCount: curN,
            previousAverage: w?.prev_avg === null ? null : n(w?.prev_avg),
            previousCount: n(w?.prev_n),
          },
          // Template sentence built from counts only; comment text is never interpreted.
          feedbackSummary: curN
            ? `In the last ${days} days you received ${curN} review${curN === 1 ? '' : 's'}; ${curPosPct}% were positive (4-5 stars).`
            : `No reviews in the last ${days} days.`,
          mostNegativeProducts: negatives.map((row) => ({ productId: row.productId, name: row.name, negativeReviews: n(row.negative) })),
        },
        null,
        0,
      );
    });
  }

  // ---------------- PREMIUM ----------------

  async sales(farmerId: string, from: string | undefined, to: string | undefined, groupBy: GroupBy = 'day') {
    const period = resolvePeriod(from, to, this.cfg.windowDays, this.cfg.maxRangeMonths);
    return this.cached(`analytics:${farmerId}:sales:${period.from}:${period.to}:${groupBy}`, PRIVATE_TTL_MS, async () => {
      const current = await this.realizedTotals(farmerId, period);
      const previous = await this.realizedTotals(farmerId, previousPeriod(period));
      const series: Row[] = await this.dataSource.query(
        `SELECT to_char(date_trunc($4, o.completed_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM-DD') AS bucket,
                COALESCE(SUM(oi.line_total), 0) AS revenue, COUNT(DISTINCT o.id)::int AS orders,
                COALESCE(SUM(oi.quantity), 0) AS quantity
           FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.farmer_id = $1 AND o.status = 'COMPLETED' AND o.completed_at >= $2 AND o.completed_at < $3
          GROUP BY 1 ORDER BY 1`,
        [farmerId, period.start, period.end, groupBy],
      );
      return this.envelope(
        {
          groupBy,
          totals: current,
          previousTotals: previous,
          change: {
            revenuePct: percentChange(current.revenue, previous.revenue),
            ordersPct: percentChange(current.orders, previous.orders),
            quantityPct: percentChange(current.quantity, previous.quantity),
            averageOrderValuePct: percentChange(current.averageOrderValue, previous.averageOrderValue),
          },
          series: series.map((row) => ({
            bucket: row.bucket,
            revenue: roundMoney(n(row.revenue)),
            orders: n(row.orders),
            quantity: n(row.quantity),
          })),
        },
        period,
        current.orders,
      );
    });
  }

  async products(farmerId: string, sort = 'revenue') {
    const allowed = ['revenue', 'quantity', 'sellThrough', 'rating', 'demand', 'name'];
    if (!allowed.includes(sort)) throw new BadRequestException(`sort must be one of ${allowed.join(', ')}`);
    const signals = await this.productSignals(farmerId);
    const realized = await this.realizedByProduct(farmerId, signals.period);
    const rows = signals.list.map((s) => {
      const r = realized.get(s.productId) ?? { revenue: 0, qty: 0 };
      const sellThroughPct = r.qty + s.stock > 0 ? Math.round((r.qty / (r.qty + s.stock)) * 1000) / 10 : null;
      return {
        productId: s.productId,
        name: s.productName,
        status: s.status,
        revenue: roundMoney(r.revenue),
        quantitySold: r.qty,
        stock: s.stock,
        sellThroughPct,
        rating: signals.ratings[s.productId] ?? null,
        demandClass: s.demandClass,
        demandLast30: s.demandLast30,
      };
    });
    const keyOf: Record<string, (row: (typeof rows)[number]) => number | string> = {
      revenue: (row) => -row.revenue,
      quantity: (row) => -row.quantitySold,
      sellThrough: (row) => -(row.sellThroughPct ?? -1),
      rating: (row) => -(row.rating?.average ?? -1),
      demand: (row) => -row.demandLast30,
      name: (row) => row.name,
    };
    rows.sort((a, b) => {
      const ka = keyOf[sort](a);
      const kb = keyOf[sort](b);
      return ka < kb ? -1 : ka > kb ? 1 : a.productId.localeCompare(b.productId);
    });
    return this.envelope({ sort, products: rows, benchmark: signals.benchmarkNote }, signals.period, signals.ordersUsed);
  }

  async demand(farmerId: string, windowDays?: number) {
    const signals = await this.productSignals(farmerId, windowDays ?? this.cfg.windowDays);
    return this.envelope(
      {
        products: signals.list.map((s) => ({
          productId: s.productId,
          name: s.productName,
          demandClass: s.demandClass,
          trend: s.trend,
          changePct: s.changePct,
          orders: s.ordersLast30,
          demandQuantity: s.demandLast30,
        })),
        benchmark: signals.benchmarkNote,
        rules: { demand: this.cfg.demand, trend: this.cfg.trend },
      },
      signals.period,
      signals.ordersUsed,
    );
  }

  /** Weekly platform median transaction price for a category + unit; small buckets are hidden. */
  async priceTrends(farmerId: string, categoryId: string, unit: string) {
    const weeks = await this.cached(`benchmark:price:${categoryId}:${unit}`, BENCHMARK_TTL_MS, async () => {
      const rows: Row[] = await this.dataSource.query(
        `SELECT to_char(date_trunc('week', o.created_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM-DD') AS week,
                percentile_cont(0.5) WITHIN GROUP (ORDER BY oi.unit_price) AS median,
                COUNT(DISTINCT o.farmer_id)::int AS farmers, COUNT(DISTINCT o.id)::int AS orders
           FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
          WHERE ${DEMAND_SQL} AND o.status <> 'REJECTED' AND p.category_id = $1 AND oi.unit::text = $2
            AND o.created_at >= now() - make_interval(weeks => $3)
          GROUP BY 1 ORDER BY 1`,
        [categoryId, unit, this.cfg.price.weeks],
      );
      return rows.map((row) =>
        bucketVisible(n(row.farmers), n(row.orders), this.cfg)
          ? { week: String(row.week), medianPrice: roundMoney(n(row.median)), hidden: false }
          : { week: String(row.week), medianPrice: null, hidden: true },
      );
    });
    const own: Row[] = await this.dataSource.query(
      `SELECT id, name, price_per_unit AS price FROM products
        WHERE farmer_id = $1 AND category_id = $2 AND unit::text = $3 AND deleted_at IS NULL`,
      [farmerId, categoryId, unit],
    );
    const latest = [...weeks].reverse().find((week) => !week.hidden)?.medianPrice ?? null;
    return this.envelope(
      {
        categoryId,
        unit,
        weeks,
        hiddenWeeksNote: 'Weeks with fewer than the minimum farmers or orders are hidden so no one can infer another farmer\'s price.',
        latestMedianPrice: latest,
        yourProducts: own.map((row) => ({
          productId: row.id,
          name: row.name,
          price: n(row.price),
          ...classifyPrice(n(row.price), latest, this.cfg),
        })),
      },
      null,
      0,
    );
  }

  async seasonality(farmerId: string, categoryId?: string) {
    const ownMonthly: Row[] = await this.dataSource.query(
      `SELECT to_char(date_trunc('month', o.completed_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM') AS month,
              SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS revenue
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.farmer_id = $1 AND o.status = 'COMPLETED' AND o.completed_at >= now() - interval '24 months'
        GROUP BY 1 ORDER BY 1`,
      [farmerId],
    );
    let category: unknown = null;
    if (categoryId) {
      category = await this.cached(`benchmark:season:${categoryId}`, BENCHMARK_TTL_MS, async () => {
        const rows: Row[] = await this.dataSource.query(
          `SELECT to_char(date_trunc('month', o.completed_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM') AS month,
                  SUM(oi.quantity) AS quantity, COUNT(DISTINCT o.farmer_id)::int AS farmers, COUNT(DISTINCT o.id)::int AS orders
             FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
            WHERE o.status = 'COMPLETED' AND p.category_id = $1
            GROUP BY 1 ORDER BY 1`,
          [categoryId],
        );
        const visible = rows
          .filter((row) => bucketVisible(n(row.farmers), n(row.orders), this.cfg))
          .map((row) => ({ month: String(row.month), value: n(row.quantity) }));
        return { categoryId, ...seasonalityIndex(visible, this.cfg) };
      });
    }
    return this.envelope(
      {
        yourMonthlyHistory: ownMonthly.map((row) => ({ month: row.month, quantity: n(row.quantity), revenue: roundMoney(n(row.revenue)) })),
        category,
      },
      null,
      ownMonthly.length,
    );
  }

  async recommendations(farmerId: string) {
    const signals = await this.productSignals(farmerId);
    return this.envelope(
      { recommendations: buildRecommendations(signals.list, this.cfg), evaluatedProducts: signals.list.length },
      signals.period,
      signals.ordersUsed,
    );
  }

  // ---------------- ADMIN (platform aggregates only) ----------------

  async platform(from?: string, to?: string) {
    const period = resolvePeriod(from, to, this.cfg.windowDays, this.cfg.maxRangeMonths);
    const [orders] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS orders,
              (COUNT(*) FILTER (WHERE status = 'COMPLETED'))::int AS completed,
              (COUNT(*) FILTER (WHERE status IN ('CANCELLED', 'REJECTED')))::int AS cancelled_or_rejected,
              COALESCE(SUM(subtotal) FILTER (WHERE status = 'COMPLETED'), 0) AS gmv,
              COALESCE(SUM(delivery_fee) FILTER (WHERE status = 'COMPLETED'), 0) AS delivery_fees,
              COUNT(DISTINCT farmer_id)::int AS selling_farmers, COUNT(DISTINCT buyer_id)::int AS buying_buyers
         FROM orders WHERE created_at >= $1 AND created_at < $2 AND status <> 'PAYMENT_PENDING'`,
      [period.start, period.end],
    );
    const [subs] = await this.dataSource.query(
      `SELECT COALESCE(SUM(amount), 0) AS revenue, COUNT(*)::int AS payments
         FROM payment_transactions
        WHERE purpose = 'SUBSCRIPTION' AND status = 'SUCCESS' AND requires_refund = false
          AND validated_at >= $1 AND validated_at < $2`,
      [period.start, period.end],
    );
    const users: Row[] = await this.dataSource.query(
      `SELECT role, COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE created_at >= $1 AND created_at < $2))::int AS new
         FROM users GROUP BY role ORDER BY role`,
      [period.start, period.end],
    );
    const categories: Row[] = await this.dataSource.query(
      `SELECT c.name, SUM(oi.line_total) AS revenue, COUNT(DISTINCT o.id)::int AS orders
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
         JOIN products p ON p.id = oi.product_id JOIN categories c ON c.id = p.category_id
        WHERE o.status = 'COMPLETED' AND o.completed_at >= $1 AND o.completed_at < $2
        GROUP BY c.name ORDER BY revenue DESC LIMIT 10`,
      [period.start, period.end],
    );
    const [premium] = await this.dataSource.query(
      `SELECT COUNT(DISTINCT farmer_id)::int AS n FROM farmer_subscriptions
        WHERE status = 'ACTIVE' AND starts_at <= now() AND expires_at > now()`,
    );
    return this.envelope(
      {
        orders: {
          total: n(orders?.orders),
          completed: n(orders?.completed),
          cancelledOrRejected: n(orders?.cancelled_or_rejected),
          completedGoodsValue: roundMoney(n(orders?.gmv)),
          deliveryFeesPaidToTransporters: roundMoney(n(orders?.delivery_fees)),
          sellingFarmers: n(orders?.selling_farmers),
          buyingBuyers: n(orders?.buying_buyers),
        },
        // FarmerBD's only revenue is premium subscriptions: no marketplace or delivery commission.
        platformRevenue: { source: 'SUBSCRIPTIONS_ONLY', amount: roundMoney(n(subs?.revenue)), payments: n(subs?.payments) },
        activePremiumFarmers: n(premium?.n),
        users: users.map((row) => ({ role: row.role, total: n(row.total), new: n(row.new) })),
        topCategories: categories.map((row) => ({ name: row.name, revenue: roundMoney(n(row.revenue)), orders: n(row.orders) })),
      },
      period,
      n(orders?.orders),
    );
  }

  // ---------------- building blocks ----------------

  private async realizedTotals(farmerId: string, period: Period) {
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(SUM(oi.line_total), 0) AS revenue, COUNT(DISTINCT o.id)::int AS orders,
              COALESCE(SUM(oi.quantity), 0) AS quantity
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.farmer_id = $1 AND o.status = 'COMPLETED' AND o.completed_at >= $2 AND o.completed_at < $3`,
      [farmerId, period.start, period.end],
    );
    const revenue = roundMoney(n(row?.revenue));
    const orders = n(row?.orders);
    return { revenue, orders, quantity: n(row?.quantity), averageOrderValue: orders ? roundMoney(revenue / orders) : 0 };
  }

  private async realizedByProduct(farmerId: string, period: Period) {
    const rows: Row[] = await this.dataSource.query(
      `SELECT oi.product_id AS id, SUM(oi.line_total) AS revenue, SUM(oi.quantity) AS qty
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.farmer_id = $1 AND o.status = 'COMPLETED' AND o.completed_at >= $2 AND o.completed_at < $3
        GROUP BY 1`,
      [farmerId, period.start, period.end],
    );
    return new Map(rows.map((r) => [String(r.id), { revenue: n(r.revenue), qty: n(r.qty) }]));
  }

  private async productQuantities(farmerId: string, period: { start: Date; end: Date }, condition: string) {
    const rows: Row[] = await this.dataSource.query(
      `SELECT oi.product_id AS id, SUM(oi.quantity) AS qty, COUNT(DISTINCT o.id)::int AS orders
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
        WHERE o.farmer_id = $1 AND ${condition} AND o.created_at >= $2 AND o.created_at < $3
        GROUP BY 1`,
      [farmerId, period.start, period.end],
    );
    return new Map<string, Qty>(rows.map((r) => [String(r.id), { qty: n(r.qty), orders: n(r.orders) }]));
  }

  private async farmerProducts(farmerId: string): Promise<ProductRow[]> {
    const rows: Row[] = await this.dataSource.query(
      `SELECT id, name, status, category_id, unit::text AS unit, price_per_unit AS price,
              available_quantity AS stock, low_stock_threshold
         FROM products WHERE farmer_id = $1 AND deleted_at IS NULL AND status <> 'ARCHIVED' ORDER BY name, id`,
      [farmerId],
    );
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      status: String(r.status),
      category_id: String(r.category_id),
      unit: String(r.unit),
      price: n(r.price),
      stock: n(r.stock),
      low_stock_threshold: r.low_stock_threshold === null ? null : n(r.low_stock_threshold),
    }));
  }

  /** Platform demand benchmark per category + unit: aggregates only, same for everyone, cached 1h. */
  private async demandBenchmark(days: number) {
    return this.cached(`benchmark:demand:${days}`, BENCHMARK_TTL_MS, async () => {
      const rows: Row[] = await this.dataSource.query(
        `WITH per_listing AS (
           SELECT p.category_id, oi.unit::text AS unit, oi.product_id, o.farmer_id,
                  SUM(oi.quantity) AS qty, COUNT(DISTINCT o.id) AS orders
             FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
            WHERE ${DEMAND_SQL} AND o.created_at >= now() - make_interval(days => $1)
            GROUP BY 1, 2, 3, 4)
         SELECT category_id, unit, percentile_cont(0.5) WITHIN GROUP (ORDER BY qty) AS median,
                COUNT(DISTINCT farmer_id)::int AS farmers, SUM(orders)::int AS orders
           FROM per_listing GROUP BY 1, 2`,
        [days],
      );
      const map: Record<string, number | null> = {};
      for (const row of rows) {
        map[`${String(row.category_id)}|${String(row.unit)}`] = bucketVisible(n(row.farmers), n(row.orders), this.cfg)
          ? n(row.median)
          : null;
      }
      return map;
    });
  }

  private async priceBenchmarkLatest(categoryId: string, unit: string): Promise<number | null> {
    const value = await this.cached(`benchmark:price-latest:${categoryId}:${unit}`, BENCHMARK_TTL_MS, async () => {
      const [row] = await this.dataSource.query(
        `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY oi.unit_price) AS median,
                COUNT(DISTINCT o.farmer_id)::int AS farmers, COUNT(DISTINCT o.id)::int AS orders
           FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
          WHERE ${DEMAND_SQL} AND o.status <> 'REJECTED' AND p.category_id = $1 AND oi.unit::text = $2
            AND o.created_at >= now() - interval '28 days'`,
        [categoryId, unit],
      );
      return { median: row && bucketVisible(n(row.farmers), n(row.orders), this.cfg) ? roundMoney(n(row.median)) : null };
    });
    return value.median;
  }

  /** Everything the demand, product and recommendation endpoints need, for one farmer. */
  private async productSignals(farmerId: string, days = this.cfg.windowDays) {
    return this.cached(`analytics:${farmerId}:signals:${days}`, PRIVATE_TTL_MS, async () => {
      const period = resolvePeriod(undefined, undefined, days, 1000);
      const previous = previousPeriod(period);
      const products = await this.farmerProducts(farmerId);
      const demandNow = await this.productQuantities(farmerId, period, DEMAND_SQL);
      const demandPrev = await this.productQuantities(farmerId, previous, DEMAND_SQL);
      const moved = await this.productQuantities(farmerId, period, MOVED_SQL);
      const benchmark = await this.demandBenchmark(days);
      const ownMedian = median([...demandNow.values()].map((v) => v.qty));
      const reviewRows: Row[] = await this.dataSource.query(
        `SELECT product_id AS id, COUNT(*)::int AS total, (COUNT(*) FILTER (WHERE rating <= 2))::int AS negative,
                ROUND(AVG(rating)::numeric, 2) AS avg
           FROM reviews WHERE farmer_id = $1 AND status = 'VISIBLE' GROUP BY 1`,
        [farmerId],
      );
      const reviews = new Map(reviewRows.map((r) => [String(r.id), { total: n(r.total), negative: n(r.negative), avg: n(r.avg) }]));
      let usedOwn = false;
      const list: ProductSignals[] = [];
      for (const p of products) {
        const now = demandNow.get(p.id) ?? { qty: 0, orders: 0 };
        const prev = demandPrev.get(p.id) ?? { qty: 0, orders: 0 };
        let bench = benchmark[`${p.category_id}|${p.unit}`] ?? null;
        if (bench === null) {
          bench = ownMedian;
          usedOwn = true;
        }
        const inv = classifyInventory(
          {
            stock: p.stock,
            lowStockThreshold: p.low_stock_threshold,
            soldLast30: moved.get(p.id)?.qty ?? 0,
            ordersLast30: moved.get(p.id)?.orders ?? 0,
            demandLast30: now.qty,
            windowDays: period.days,
          },
          this.cfg,
        );
        const trend = classifyTrend(now.qty, prev.qty, prev.orders, this.cfg);
        const price = classifyPrice(p.price, await this.priceBenchmarkLatest(p.category_id, p.unit), this.cfg);
        const r = reviews.get(p.id);
        list.push({
          productId: p.id,
          productName: p.name,
          status: p.status,
          trend: trend.trend,
          changePct: trend.changePct,
          daysOfCover: inv.daysOfCover,
          inventoryFlags: inv.flags,
          pricePosition: price.position,
          priceDiffPct: price.diffPct,
          demandClass: classifyDemand(now.orders, now.qty, bench, this.cfg),
          ordersLast30: now.orders,
          demandLast30: now.qty,
          stock: p.stock,
          reviewCount: r?.total ?? 0,
          negativePct: r && r.total ? Math.round((r.negative / r.total) * 1000) / 10 : null,
        });
      }
      return {
        period,
        list,
        ratings: Object.fromEntries([...reviews.entries()].map(([id, r]) => [id, { average: r.avg, count: r.total }])) as Record<
          string,
          { average: number; count: number }
        >,
        ordersUsed: [...demandNow.values()].reduce((sum, v) => sum + v.orders, 0),
        benchmarkNote: usedOwn
          ? 'For some products too few farmers sold the same category and unit, so your own products were used as the comparison.'
          : 'Compared with the FarmerBD platform median for the same category and unit.',
      };
    });
  }
}
