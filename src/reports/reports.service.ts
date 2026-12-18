import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { roundMoney } from '../common/utils/money.js';
import type { GroupBy, Period } from '../common/utils/period.js';

export type ReportRange = Period & { groupBy: GroupBy };
type Row = Record<string, unknown>;

export interface ReportResult {
  report: string;
  window: { from: string; to: string; days: number } | null;
  groupBy: GroupBy | null;
  summary: Record<string, unknown>;
  /** The table a CSV export contains. */
  rows: Row[];
  extra?: Record<string, unknown>;
  generatedAt: string;
  timezone: 'Asia/Dhaka';
}

export interface ReportScope {
  farmerId?: string;
  buyerId?: string;
  transporterId?: string;
}

const n = (value: unknown) => Number(value ?? 0);
const money = (value: unknown) => roundMoney(n(value));
const MAX_ROWS = 5000;
/** Dates are grouped in Bangladesh time, or late-night orders land on the previous day. */
const bucket = (column: string) => `to_char(date_trunc($3, ${column} AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM-DD')`;

/**
 * ERP reports (Stage 2 section 11): read-only aggregates over existing tables,
 * each in its own transaction with a 10-second statement timeout. Farmer,
 * buyer and transporter scopes always come from the JWT; only admin routes
 * accept an id filter.
 */
@Injectable()
export class ReportsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  private async run<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      await manager.query(`SET LOCAL statement_timeout = '10s'`);
      return work(manager);
    });
  }

  private result(report: string, range: ReportRange | null, summary: Record<string, unknown>, rows: Row[], extra?: Record<string, unknown>): ReportResult {
    return {
      report,
      window: range ? { from: range.from, to: range.to, days: range.days } : null,
      groupBy: range ? range.groupBy : null,
      summary,
      rows,
      extra,
      generatedAt: new Date().toISOString(),
      timezone: 'Asia/Dhaka',
    };
  }

  /** Farmer sales: realized sales are COMPLETED orders, dated completed_at (same rule as analytics). */
  async sales(range: ReportRange, scope: ReportScope): Promise<ReportResult> {
    return this.run(async (m) => {
      const args = [range.start, range.end, range.groupBy, scope.farmerId ?? null];
      const series: Row[] = await m.query(
        `SELECT ${bucket('o.completed_at')} AS period, COUNT(DISTINCT o.id)::int AS orders,
                COALESCE(SUM(oi.quantity), 0) AS quantity, COALESCE(SUM(oi.line_total), 0) AS revenue
           FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status = 'COMPLETED' AND o.completed_at >= $1 AND o.completed_at < $2
            AND ($4::uuid IS NULL OR o.farmer_id = $4)
          GROUP BY 1 ORDER BY 1`,
        args,
      );
      const byProduct: Row[] = await m.query(
        `SELECT oi.product_id AS "productId", MAX(oi.product_name) AS product, MAX(oi.unit::text) AS unit,
                COUNT(DISTINCT o.id)::int AS orders, SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS revenue
           FROM orders o JOIN order_items oi ON oi.order_id = o.id
          WHERE o.status = 'COMPLETED' AND o.completed_at >= $1 AND o.completed_at < $2
            AND ($3::uuid IS NULL OR o.farmer_id = $3)
          GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 200`,
        [range.start, range.end, scope.farmerId ?? null],
      );
      const [lost] = await m.query(
        `SELECT (COUNT(*) FILTER (WHERE status = 'REJECTED'))::int AS rejected,
                (COUNT(*) FILTER (WHERE status = 'CANCELLED'
                   AND COALESCE(cancellation_reason, '') NOT IN ('PAYMENT_EXPIRED', 'PAYMENT_REJECTED')))::int AS cancelled
           FROM orders WHERE created_at >= $1 AND created_at < $2 AND ($3::uuid IS NULL OR farmer_id = $3)`,
        [range.start, range.end, scope.farmerId ?? null],
      );
      const rows = series.map((r) => ({ period: r.period, orders: n(r.orders), quantity: n(r.quantity), revenue: money(r.revenue) }));
      const revenue = roundMoney(rows.reduce((s, r) => s + r.revenue, 0));
      const orders = rows.reduce((s, r) => s + r.orders, 0);
      return this.result(
        'sales',
        range,
        {
          revenue,
          completedOrders: orders,
          quantity: rows.reduce((s, r) => s + r.quantity, 0),
          averageOrderValue: orders ? roundMoney(revenue / orders) : 0,
          rejectedOrders: n(lost?.rejected),
          cancelledOrders: n(lost?.cancelled),
          note: 'Revenue is the goods value of completed orders; delivery fees go to transporters and are not included.',
        },
        rows,
        {
          byProduct: byProduct.map((r) => ({
            productId: r.productId,
            product: r.product,
            unit: r.unit,
            orders: n(r.orders),
            quantity: n(r.quantity),
            revenue: money(r.revenue),
          })),
        },
      );
    });
  }

  /** Buyer purchases / admin order report: orders by period and status. */
  async orders(range: ReportRange, scope: ReportScope, report = 'orders'): Promise<ReportResult> {
    return this.run(async (m) => {
      const filter = `o.created_at >= $1 AND o.created_at < $2 AND o.status <> 'PAYMENT_PENDING'
        AND ($4::uuid IS NULL OR o.buyer_id = $4) AND ($5::uuid IS NULL OR o.farmer_id = $5)`;
      const args = [range.start, range.end, range.groupBy, scope.buyerId ?? null, scope.farmerId ?? null];
      const series: Row[] = await m.query(
        `SELECT ${bucket('o.created_at')} AS period, COUNT(*)::int AS orders,
                COALESCE(SUM(o.subtotal), 0) AS goods, COALESCE(SUM(o.delivery_fee), 0) AS delivery_fees,
                COALESCE(SUM(o.total_amount), 0) AS total
           FROM orders o WHERE ${filter} GROUP BY 1 ORDER BY 1`,
        args,
      );
      const byStatus: Row[] = await m.query(
        `SELECT o.status, COUNT(*)::int AS orders, COALESCE(SUM(o.total_amount), 0) AS total
           FROM orders o WHERE ${filter} AND $3::text IS NOT NULL GROUP BY 1 ORDER BY 1`,
        args,
      );
      const rows = series.map((r) => ({
        period: r.period,
        orders: n(r.orders),
        goods: money(r.goods),
        deliveryFees: money(r.delivery_fees),
        total: money(r.total),
      }));
      return this.result(
        report,
        range,
        {
          orders: rows.reduce((s, r) => s + r.orders, 0),
          goods: roundMoney(rows.reduce((s, r) => s + r.goods, 0)),
          deliveryFees: roundMoney(rows.reduce((s, r) => s + r.deliveryFees, 0)),
          total: roundMoney(rows.reduce((s, r) => s + r.total, 0)),
          byStatus: byStatus.map((r) => ({ status: r.status, orders: n(r.orders), total: money(r.total) })),
        },
        rows,
      );
    });
  }

  /** Current inventory snapshot (no period). */
  async inventory(scope: ReportScope): Promise<ReportResult> {
    return this.run(async (m) => {
      const products: Row[] = await m.query(
        `SELECT p.id AS "productId", p.name AS product, c.name AS category, p.unit::text AS unit, p.status::text AS status,
                p.available_quantity AS stock, p.price_per_unit AS price,
                ROUND(p.available_quantity * p.price_per_unit, 2) AS stock_value, p.low_stock_threshold AS threshold,
                fp.farm_name AS farm
           FROM products p JOIN categories c ON c.id = p.category_id JOIN farmer_profiles fp ON fp.id = p.farmer_id
          WHERE p.deleted_at IS NULL AND ($1::uuid IS NULL OR p.farmer_id = $1)
          ORDER BY p.name, p.id LIMIT ${MAX_ROWS}`,
        [scope.farmerId ?? null],
      );
      const rows = products.map((r) => {
        const stock = n(r.stock);
        const threshold = r.threshold === null ? null : n(r.threshold);
        return {
          productId: r.productId,
          product: r.product,
          ...(scope.farmerId ? {} : { farm: r.farm }),
          category: r.category,
          unit: r.unit,
          status: r.status,
          stock,
          price: money(r.price),
          stockValue: money(r.stock_value),
          lowStock: stock > 0 && threshold !== null && stock <= threshold,
          outOfStock: stock <= 0,
        };
      });
      return this.result(
        'inventory',
        null,
        {
          products: rows.length,
          stockValue: roundMoney(rows.reduce((s, r) => s + r.stockValue, 0)),
          lowStock: rows.filter((r) => r.lowStock).length,
          outOfStock: rows.filter((r) => r.outOfStock).length,
        },
        rows,
      );
    });
  }

  async stockAdjustments(range: ReportRange, scope: ReportScope): Promise<ReportResult> {
    return this.run(async (m) => {
      const list: Row[] = await m.query(
        `SELECT sa.created_at AS "createdAt", p.name AS product, sa.reason::text AS reason, sa.old_quantity AS old_qty,
                sa.new_quantity AS new_qty, sa.reference_type AS "referenceType", sa.reference_id AS "referenceId"
           FROM stock_adjustments sa JOIN products p ON p.id = sa.product_id
          WHERE sa.created_at >= $1 AND sa.created_at < $2 AND ($3::uuid IS NULL OR p.farmer_id = $3)
          ORDER BY sa.created_at DESC, sa.id LIMIT ${MAX_ROWS}`,
        [range.start, range.end, scope.farmerId ?? null],
      );
      const byReason: Row[] = await m.query(
        `SELECT sa.reason::text AS reason, COUNT(*)::int AS changes, SUM(sa.new_quantity - sa.old_quantity) AS net_change
           FROM stock_adjustments sa JOIN products p ON p.id = sa.product_id
          WHERE sa.created_at >= $1 AND sa.created_at < $2 AND ($3::uuid IS NULL OR p.farmer_id = $3)
          GROUP BY 1 ORDER BY 2 DESC`,
        [range.start, range.end, scope.farmerId ?? null],
      );
      const rows = list.map((r) => ({
        createdAt: r.createdAt,
        product: r.product,
        reason: r.reason,
        oldQuantity: n(r.old_qty),
        newQuantity: n(r.new_qty),
        change: n(r.new_qty) - n(r.old_qty),
        referenceType: r.referenceType,
        referenceId: r.referenceId,
      }));
      return this.result(
        'stock-adjustments',
        range,
        { changes: rows.length, byReason: byReason.map((r) => ({ reason: r.reason, changes: n(r.changes), netChange: n(r.net_change) })) },
        rows,
      );
    });
  }

  async deliveries(range: ReportRange, scope: ReportScope): Promise<ReportResult> {
    return this.run(async (m) => {
      const args = [range.start, range.end, scope.transporterId ?? null];
      const where = `d.assigned_at >= $1 AND d.assigned_at < $2 AND ($3::uuid IS NULL OR d.transporter_id = $3)`;
      const [totals] = await m.query(
        `SELECT COUNT(*)::int AS total,
                (COUNT(*) FILTER (WHERE d.status = 'DELIVERED'))::int AS delivered,
                (COUNT(*) FILTER (WHERE d.status = 'FAILED'))::int AS failed,
                (COUNT(*) FILTER (WHERE d.status IN ('ASSIGNED', 'PICKED_UP', 'IN_TRANSIT')))::int AS active,
                ROUND((AVG(EXTRACT(EPOCH FROM (d.delivered_at - d.assigned_at)) / 3600)
                       FILTER (WHERE d.status = 'DELIVERED'))::numeric, 1) AS avg_hours,
                COALESCE(SUM(d.fare_amount) FILTER (WHERE d.status = 'DELIVERED'), 0) AS earnings
           FROM deliveries d WHERE ${where}`,
        args,
      );
      const routes: Row[] = await m.query(
        `SELECT d.pickup_district AS "from", d.drop_district AS "to", COUNT(*)::int AS deliveries,
                (COUNT(*) FILTER (WHERE d.status = 'DELIVERED'))::int AS delivered,
                COALESCE(SUM(d.fare_amount) FILTER (WHERE d.status = 'DELIVERED'), 0) AS earnings
           FROM deliveries d WHERE ${where}
          GROUP BY 1, 2 ORDER BY deliveries DESC LIMIT 500`,
        args,
      );
      const byStatus: Row[] = await m.query(
        `SELECT d.status::text AS status, COUNT(*)::int AS n FROM deliveries d WHERE ${where} GROUP BY 1 ORDER BY 1`,
        args,
      );
      const finished = n(totals?.delivered) + n(totals?.failed);
      return this.result(
        'deliveries',
        range,
        {
          total: n(totals?.total),
          delivered: n(totals?.delivered),
          failed: n(totals?.failed),
          active: n(totals?.active),
          failureRatePct: finished ? Math.round((n(totals?.failed) / finished) * 1000) / 10 : null,
          averageAssignToDeliveredHours: totals?.avg_hours === null ? null : n(totals?.avg_hours),
          earnings: money(totals?.earnings),
          byStatus: byStatus.map((r) => ({ status: r.status, deliveries: n(r.n) })),
          note: 'Earnings are delivery fees paid by buyers; FarmerBD takes no share.',
        },
        routes.map((r) => ({ from: r.from, to: r.to, deliveries: n(r.deliveries), delivered: n(r.delivered), earnings: money(r.earnings) })),
      );
    });
  }

  /** Pickup district -> drop district: quantity and goods value of orders past payment. */
  async districtSupply(range: ReportRange): Promise<ReportResult> {
    return this.run(async (m) => {
      const flows: Row[] = await m.query(
        `SELECT COALESCE(o.pickup_district, fp.district, 'UNKNOWN') AS "from", o.ship_district AS "to",
                COUNT(DISTINCT o.id)::int AS orders, SUM(oi.quantity) AS quantity, SUM(oi.line_total) AS value
           FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN farmer_profiles fp ON fp.id = o.farmer_id
          WHERE o.created_at >= $1 AND o.created_at < $2
            AND o.status NOT IN ('PAYMENT_PENDING', 'CANCELLED', 'REJECTED')
          GROUP BY 1, 2 ORDER BY value DESC LIMIT 1000`,
        [range.start, range.end],
      );
      const rows = flows.map((r) => ({ from: r.from, to: r.to, orders: n(r.orders), quantity: n(r.quantity), value: money(r.value) }));
      return this.result(
        'district-supply',
        range,
        {
          routes: rows.length,
          value: roundMoney(rows.reduce((s, r) => s + r.value, 0)),
          note: 'Quantities mix units (kg, piece, dozen...). Use the value column to compare routes.',
        },
        rows,
      );
    });
  }

  /** FarmerBD's revenue (subscriptions) kept apart from marketplace GMV. */
  async platformRevenue(range: ReportRange): Promise<ReportResult> {
    return this.run(async (m) => {
      const subs: Row[] = await m.query(
        `SELECT ${bucket('validated_at')} AS period, COALESCE(SUM(amount), 0) AS revenue, COUNT(*)::int AS payments
           FROM payment_transactions
          WHERE purpose = 'SUBSCRIPTION' AND status = 'SUCCESS' AND requires_refund = false
            AND validated_at >= $1 AND validated_at < $2
          GROUP BY 1`,
        [range.start, range.end, range.groupBy],
      );
      const gmv: Row[] = await m.query(
        `SELECT ${bucket('completed_at')} AS period, COALESCE(SUM(subtotal), 0) AS gmv,
                COALESCE(SUM(delivery_fee), 0) AS delivery_fees, COUNT(*)::int AS orders
           FROM orders WHERE status = 'COMPLETED' AND completed_at >= $1 AND completed_at < $2
          GROUP BY 1`,
        [range.start, range.end, range.groupBy],
      );
      const periods = [...new Set([...subs, ...gmv].map((r) => String(r.period)))].sort();
      const rows = periods.map((period) => {
        const s = subs.find((r) => r.period === period);
        const g = gmv.find((r) => r.period === period);
        return {
          period,
          subscriptionRevenue: money(s?.revenue),
          subscriptionPayments: n(s?.payments),
          marketplaceGmv: money(g?.gmv),
          completedOrders: n(g?.orders),
          deliveryFeesToTransporters: money(g?.delivery_fees),
        };
      });
      return this.result(
        'platform-revenue',
        range,
        {
          platformRevenue: roundMoney(rows.reduce((s, r) => s + r.subscriptionRevenue, 0)),
          marketplaceGmv: roundMoney(rows.reduce((s, r) => s + r.marketplaceGmv, 0)),
          deliveryFeesToTransporters: roundMoney(rows.reduce((s, r) => s + r.deliveryFeesToTransporters, 0)),
          note: 'Platform revenue is subscription income only. GMV is farmers\' sales and is not FarmerBD income; FarmerBD charges no commission.',
        },
        rows,
      );
    });
  }

  async subscriptions(range: ReportRange): Promise<ReportResult> {
    return this.run(async (m) => {
      const byPlan: Row[] = await m.query(
        `SELECT sp.code AS plan, fs.source::text AS source, COUNT(*)::int AS subscriptions,
                COALESCE(SUM(fs.price_snapshot), 0) AS revenue
           FROM farmer_subscriptions fs JOIN subscription_plans sp ON sp.id = fs.plan_id
          WHERE fs.status IN ('ACTIVE', 'EXPIRED', 'CANCELLED') AND fs.starts_at IS NOT NULL
            AND fs.created_at >= $1 AND fs.created_at < $2
          GROUP BY 1, 2 ORDER BY 1, 2`,
        [range.start, range.end],
      );
      const [counts] = await m.query(
        `WITH paid AS (
           SELECT fs.*, ROW_NUMBER() OVER (PARTITION BY farmer_id ORDER BY created_at) AS nth
             FROM farmer_subscriptions fs WHERE status IN ('ACTIVE', 'EXPIRED', 'CANCELLED') AND starts_at IS NOT NULL)
         SELECT (COUNT(*) FILTER (WHERE nth = 1 AND created_at >= $1 AND created_at < $2))::int AS new,
                (COUNT(*) FILTER (WHERE nth > 1 AND created_at >= $1 AND created_at < $2))::int AS renewals,
                (COUNT(*) FILTER (WHERE expires_at >= $1 AND expires_at < $2 AND expires_at <= now()))::int AS expired,
                (SELECT COUNT(DISTINCT farmer_id) FROM farmer_subscriptions
                  WHERE status = 'ACTIVE' AND starts_at <= now() AND expires_at > now())::int AS active_now
           FROM paid`,
        [range.start, range.end],
      );
      const rows = byPlan.map((r) => ({ plan: r.plan, source: r.source, subscriptions: n(r.subscriptions), revenue: money(r.revenue) }));
      return this.result(
        'subscriptions',
        range,
        {
          newSubscribers: n(counts?.new),
          renewals: n(counts?.renewals),
          expiredInPeriod: n(counts?.expired),
          activePremiumFarmersNow: n(counts?.active_now),
          revenue: roundMoney(rows.filter((r) => r.source === 'PAYMENT').reduce((s, r) => s + r.revenue, 0)),
        },
        rows,
      );
    });
  }

  async payments(range: ReportRange): Promise<ReportResult> {
    return this.run(async (m) => {
      const groups: Row[] = await m.query(
        `SELECT purpose::text AS purpose, status::text AS status, COUNT(*)::int AS transactions, COALESCE(SUM(amount), 0) AS amount
           FROM payment_transactions WHERE created_at >= $1 AND created_at < $2
          GROUP BY 1, 2 ORDER BY 1, 2`,
        [range.start, range.end],
      );
      const [attention] = await m.query(
        `SELECT (COUNT(*) FILTER (WHERE requires_refund AND COALESCE(refund_status::text, '') <> 'REFUNDED'))::int AS refund_pending,
                (COUNT(*) FILTER (WHERE on_hold))::int AS on_hold,
                (COUNT(*) FILTER (WHERE failure_reason LIKE 'AMOUNT_MISMATCH%'))::int AS amount_mismatch
           FROM payment_transactions WHERE created_at >= $1 AND created_at < $2`,
        [range.start, range.end],
      );
      const [orderRefunds] = await m.query(
        `SELECT (COUNT(*) FILTER (WHERE payment_status = 'REFUND_PENDING'))::int AS pending, (COUNT(*) FILTER (WHERE payment_status = 'REFUNDED'))::int AS refunded
           FROM orders WHERE created_at >= $1 AND created_at < $2`,
        [range.start, range.end],
      );
      return this.result(
        'payments',
        range,
        {
          refundPendingTransactions: n(attention?.refund_pending),
          onHold: n(attention?.on_hold),
          amountMismatch: n(attention?.amount_mismatch),
          ordersRefundPending: n(orderRefunds?.pending),
          ordersRefunded: n(orderRefunds?.refunded),
          note: 'Refunds are made by an admin in the payment gateway dashboard (Stripe test mode or SSLCommerz) and then recorded here; this API does not move money back.',
        },
        groups.map((r) => ({ purpose: r.purpose, status: r.status, transactions: n(r.transactions), amount: money(r.amount) })),
      );
    });
  }
}
