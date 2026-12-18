import { Injectable, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AdminUsersService } from '../../admin/admin-users.service.js';
import { AnalyticsService } from '../../analytics/analytics.service.js';
import { BuyerOrdersService } from '../../buyer-orders/buyer-orders.service.js';
import { OrderStatus } from '../../common/enums/order-status.enum.js';
import { Role } from '../../common/enums/role.enum.js';
import { DeliveriesService } from '../../deliveries/deliveries.service.js';
import { FarmerOrdersService } from '../../farmer-orders/farmer-orders.service.js';
import { OrdersQueryService } from '../../orders/orders-query.service.js';
import { CatalogService } from '../../products/catalog.service.js';
import { ProductsService } from '../../products/products.service.js';
import { PublicFarmersController } from '../../products/public-farmers.controller.js';
import { ProductReportsService } from '../../product-reports/product-reports.service.js';
import { reportPeriod } from '../../reports/dtos/report-period.dto.js';
import { ReportsService } from '../../reports/reports.service.js';
import { ReviewsService } from '../../reviews/reviews.service.js';
import { EntitlementService } from '../../subscriptions/entitlement.service.js';
import { SubscriptionsService } from '../../subscriptions/subscriptions.service.js';
import { WishlistService } from '../../wishlist/wishlist.service.js';
import type { ToolParameters, ToolSpec } from '../llm/llm-provider.interface.js';

/** Built from the JWT only; no tool argument can name a user, farmer or buyer. */
export interface ToolContext {
  userId: string;
  role: Role;
  premium: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: ToolParameters;
  roles: Role[];
  premium: boolean;
  /** Public marketplace data only; allowed on the Gemini fallback (D6). */
  publicData: boolean;
  handler: (ctx: ToolContext, args: Record<string, unknown>) => Promise<unknown>;
}

const NO_ARGS: ToolParameters = { type: 'object', properties: {} };
const PRODUCT_ID: ToolParameters = {
  type: 'object',
  properties: { productId: { type: 'string', format: 'uuid', description: 'Product id' } },
  required: ['productId'],
};
const ORDER_ID: ToolParameters = {
  type: 'object',
  properties: { orderId: { type: 'string', format: 'uuid', description: 'Order id' } },
  required: ['orderId'],
};
const ORDER_STATUS = Object.values(OrderStatus) as string[];

/**
 * Every chatbot tool is a fixed, read-only call into an existing service,
 * with the same ownership rules as the REST API. No SQL is generated.
 */
@Injectable()
export class ToolRegistry {
  private readonly tools: ToolDefinition[];

  constructor(
    private readonly moduleRef: ModuleRef,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {
    this.tools = this.define();
  }

  private svc<T>(type: Type<T>): T {
    return this.moduleRef.get(type, { strict: false });
  }

  private async farmerId(userId: string): Promise<string> {
    const id = await this.svc(EntitlementService).farmerIdForUser(userId);
    if (!id) throw new Error('No farmer profile yet');
    return id;
  }

  /** Tools this user may use (role, premium, and provider restriction). */
  available(ctx: Pick<ToolContext, 'role' | 'premium'>, publicDataOnly = false): ToolDefinition[] {
    return this.tools.filter(
      (tool) => tool.roles.includes(ctx.role) && (!tool.premium || ctx.premium) && (!publicDataOnly || tool.publicData),
    );
  }

  specs(tools: ToolDefinition[]): ToolSpec[] {
    return tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
  }

  allNames(): string[] {
    return [...new Set(this.tools.map((tool) => tool.name))];
  }

  private define(): ToolDefinition[] {
    const B = [Role.BUYER];
    const F = [Role.FARMER];
    const T = [Role.TRANSPORTER];
    const A = [Role.ADMIN];
    const ANY = [Role.BUYER, Role.FARMER, Role.TRANSPORTER, Role.ADMIN];
    const tool = (def: Omit<ToolDefinition, 'premium' | 'publicData'> & Partial<Pick<ToolDefinition, 'premium' | 'publicData'>>): ToolDefinition => ({
      premium: false,
      publicData: false,
      ...def,
    });

    return [
      // ---- public marketplace data (buyers; farmers may also browse) ----
      tool({
        name: 'searchProducts',
        description: 'Search products currently for sale on FarmerBD.',
        roles: [...B, Role.FARMER],
        publicData: true,
        parameters: {
          type: 'object',
          properties: {
            search: { type: 'string', maxLength: 100, description: 'Words to search for, e.g. potato' },
            categoryId: { type: 'string', format: 'uuid' },
            district: { type: 'string', maxLength: 50, description: 'Farmer district' },
            maxPrice: { type: 'number', minimum: 0 },
            sort: { type: 'string', enum: ['newest', 'price_asc', 'price_desc', 'rating'] },
          },
        },
        handler: (_ctx, a) =>
          this.svc(CatalogService).findAll({
            page: 1,
            limit: 10,
            search: a.search as string | undefined,
            categoryId: a.categoryId as string | undefined,
            district: a.district as string | undefined,
            maxPrice: a.maxPrice as number | undefined,
            sort: (a.sort as 'newest') ?? 'newest',
          }),
      }),
      tool({
        name: 'getProductDetails',
        description: 'Details of one product for sale.',
        roles: [...B, Role.FARMER],
        publicData: true,
        parameters: PRODUCT_ID,
        handler: (_ctx, a) => this.svc(CatalogService).findOne(a.productId as string),
      }),
      tool({
        name: 'checkProductAvailability',
        description: 'Whether a product is in stock, how much, and its minimum order.',
        roles: B,
        publicData: true,
        parameters: PRODUCT_ID,
        handler: async (_ctx, a) => {
          const p = (await this.svc(CatalogService).findOne(a.productId as string)) as Record<string, unknown>;
          return {
            id: p.id,
            name: p.name,
            status: p.status,
            availableQuantity: p.availableQuantity,
            minOrderQuantity: p.minOrderQuantity,
            unit: p.unit,
            pricePerUnit: p.pricePerUnit,
          };
        },
      }),
      tool({
        name: 'getRelatedProducts',
        description: 'Products similar to a given product.',
        roles: B,
        publicData: true,
        parameters: PRODUCT_ID,
        handler: (_ctx, a) => this.svc(CatalogService).related(a.productId as string, 5),
      }),
      tool({
        name: 'compareProducts',
        description: 'Compare 2 to 4 products side by side.',
        roles: B,
        publicData: true,
        parameters: {
          type: 'object',
          properties: { productIds: { type: 'string', maxLength: 160, description: 'Comma-separated product ids (2-4)' } },
          required: ['productIds'],
        },
        handler: (_ctx, a) => {
          const ids = [...new Set(String(a.productIds).split(',').map((id) => id.trim()).filter(Boolean))];
          if (ids.length < 2 || ids.length > 4 || ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
            throw new Error('Give 2 to 4 valid product ids');
          }
          return this.svc(CatalogService).compare(ids);
        },
      }),
      tool({
        name: 'getProductReviewSummary',
        description: 'Average rating and rating counts of a product.',
        roles: [...B, Role.FARMER],
        publicData: true,
        parameters: PRODUCT_ID,
        handler: (_ctx, a) => this.svc(ReviewsService).summary(a.productId as string),
      }),
      tool({
        name: 'getFarmerPublicProfile',
        description: 'Public profile of a verified farmer (farm name, district, rating).',
        roles: B,
        publicData: true,
        parameters: {
          type: 'object',
          properties: { farmerId: { type: 'string', format: 'uuid', description: 'Farmer profile id shown on a product' } },
          required: ['farmerId'],
        },
        handler: (_ctx, a) => this.svc(PublicFarmersController).profile(a.farmerId as string),
      }),
      // ---- buyer, own data ----
      tool({
        name: 'getMyWishlist',
        description: 'Products in my wishlist.',
        roles: B,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(WishlistService).list(ctx.userId, 1, 20),
      }),
      tool({
        name: 'getMyOrders',
        description: 'My recent orders, optionally by status.',
        roles: B,
        parameters: { type: 'object', properties: { status: { type: 'string', enum: ORDER_STATUS } } },
        handler: (ctx, a) =>
          this.svc(BuyerOrdersService).getMyOrders(ctx.userId, { page: 1, limit: 10, status: a.status as OrderStatus | undefined }),
      }),
      tool({
        name: 'getMyOrderStatus',
        description: 'Status and timeline of one of my orders.',
        roles: B,
        parameters: ORDER_ID,
        handler: async (ctx, a) => {
          const order = await this.svc(OrdersQueryService).getOrder(ctx.userId, ctx.role, a.orderId as string);
          const timeline = await this.svc(OrdersQueryService).getTimeline(ctx.userId, ctx.role, a.orderId as string);
          return { order, timeline };
        },
      }),
      tool({
        name: 'getMyDeliveryStatus',
        description: 'Delivery progress of one of my orders.',
        roles: B,
        parameters: ORDER_ID,
        handler: async (ctx, a) => {
          const order = (await this.svc(OrdersQueryService).getOrder(ctx.userId, ctx.role, a.orderId as string)) as Record<string, unknown>;
          return { orderNumber: order.orderNumber, status: order.status, delivery: order.delivery ?? null };
        },
      }),
      // ---- farmer (FREE) ----
      tool({
        name: 'getMyProducts',
        description: 'My product listings with stock and visibility.',
        roles: F,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(ProductsService).getMyProducts(ctx.userId, { page: 1, limit: 20 }),
      }),
      tool({
        name: 'getMyInventory',
        description: 'My low-stock products (premium: days of cover, overstock).',
        roles: F,
        parameters: NO_ARGS,
        handler: async (ctx) => this.svc(AnalyticsService).inventory(await this.farmerId(ctx.userId), ctx.premium),
      }),
      tool({
        name: 'getMyOrders',
        description: 'Orders I have received, optionally by status.',
        roles: F,
        parameters: { type: 'object', properties: { status: { type: 'string', enum: ORDER_STATUS } } },
        handler: (ctx, a) =>
          this.svc(FarmerOrdersService).getMyOrders(ctx.userId, { page: 1, limit: 10, status: a.status as OrderStatus | undefined }),
      }),
      tool({
        name: 'getMySalesSummary',
        description: 'My sales in the last 30 days, top products, low stock and rating.',
        roles: F,
        parameters: NO_ARGS,
        handler: async (ctx) => this.svc(AnalyticsService).overview(await this.farmerId(ctx.userId), ctx.premium),
      }),
      tool({
        name: 'getMyReviewSummary',
        description: 'Summary of reviews buyers gave my products.',
        roles: F,
        parameters: NO_ARGS,
        handler: async (ctx) => this.svc(AnalyticsService).reviews(await this.farmerId(ctx.userId), ctx.premium),
      }),
      tool({
        name: 'getMySubscription',
        description: 'My FarmerBD plan (FREE or PREMIUM) and its dates.',
        roles: F,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(SubscriptionsService).me(ctx.userId),
      }),
      // ---- farmer (PREMIUM) ----
      tool({
        name: 'getMyProductPerformance',
        description: 'Revenue, quantity, sell-through, rating and demand class of each of my products.',
        roles: F,
        premium: true,
        parameters: { type: 'object', properties: { sort: { type: 'string', enum: ['revenue', 'quantity', 'sellThrough', 'rating', 'demand', 'name'] } } },
        handler: async (ctx, a) => this.svc(AnalyticsService).products(await this.farmerId(ctx.userId), (a.sort as string) ?? 'revenue'),
      }),
      tool({
        name: 'getMyDemandAnalysis',
        description: 'Demand class and trend of my products versus the previous period.',
        roles: F,
        premium: true,
        parameters: NO_ARGS,
        handler: async (ctx) => this.svc(AnalyticsService).demand(await this.farmerId(ctx.userId)),
      }),
      tool({
        name: 'getMyPriceTrend',
        description: 'Weekly FarmerBD median price for a category and unit, and where my price sits.',
        roles: F,
        premium: true,
        parameters: {
          type: 'object',
          properties: {
            categoryId: { type: 'string', format: 'uuid' },
            unit: { type: 'string', maxLength: 20, description: 'Unit, e.g. KG' },
          },
          required: ['categoryId', 'unit'],
        },
        handler: async (ctx, a) =>
          this.svc(AnalyticsService).priceTrends(await this.farmerId(ctx.userId), a.categoryId as string, a.unit as string),
      }),
      tool({
        name: 'getMyRecommendations',
        description: 'Rule-based suggestions (R1-R6) for my products, with evidence.',
        roles: F,
        premium: true,
        parameters: NO_ARGS,
        handler: async (ctx) => this.svc(AnalyticsService).recommendations(await this.farmerId(ctx.userId)),
      }),
      // ---- transporter ----
      tool({
        name: 'getMyAssignedDeliveries',
        description: 'My deliveries that are assigned or in progress.',
        roles: T,
        parameters: NO_ARGS,
        handler: async (ctx) => {
          const result = (await this.svc(DeliveriesService).myDeliveries(ctx.userId, 1, 50)) as { data?: { status: string }[] };
          return (result.data ?? []).filter((d) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(d.status));
        },
      }),
      tool({
        name: 'getMyDeliveryHistory',
        description: 'My recent deliveries.',
        roles: T,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(DeliveriesService).myDeliveries(ctx.userId, 1, 20),
      }),
      tool({
        name: 'getMyDeliveryStatistics',
        description: 'My delivery counts and earnings by month.',
        roles: T,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(DeliveriesService).earnings(ctx.userId),
      }),
      tool({
        name: 'getAvailableJobs',
        description: 'Delivery jobs I can claim in my service districts.',
        roles: T,
        parameters: NO_ARGS,
        handler: (ctx) => this.svc(DeliveriesService).availableJobs(ctx.userId, 1, 10),
      }),
      // ---- admin (aggregates) ----
      tool({
        name: 'getPlatformOverview',
        description: 'Platform dashboard counts.',
        roles: A,
        parameters: NO_ARGS,
        handler: () => this.svc(AdminUsersService).getDashboard(),
      }),
      tool({
        name: 'getUserStatistics',
        description: 'Users by role, total and new in the last 30 days.',
        roles: A,
        parameters: NO_ARGS,
        handler: async () => ((await this.svc(AnalyticsService).platform()) as { users: unknown }).users,
      }),
      tool({
        name: 'getOrderStatistics',
        description: 'Order counts and totals by status for a period.',
        roles: A,
        parameters: {
          type: 'object',
          properties: { preset: { type: 'string', enum: ['THIS_WEEK', 'LAST_WEEK', 'THIS_MONTH', 'LAST_MONTH'] } },
        },
        handler: async (_ctx, a) =>
          (await this.svc(ReportsService).orders(reportPeriod({ preset: (a.preset as 'THIS_MONTH') ?? 'THIS_MONTH' }), {})).summary,
      }),
      tool({
        name: 'getPlatformSalesSummary',
        description: 'Completed sales, subscription revenue and top categories (last 30 days).',
        roles: A,
        parameters: NO_ARGS,
        handler: () => this.svc(AnalyticsService).platform(),
      }),
      tool({
        name: 'getProductReports',
        description: 'Pending product reports from buyers.',
        roles: A,
        parameters: NO_ARGS,
        handler: () => this.svc(ProductReportsService).adminList({ page: 1, limit: 10, status: 'PENDING' } as never),
      }),
      tool({
        name: 'getModerationStatistics',
        description: 'Counts of blocked products, hidden reviews and pending reports.',
        roles: A,
        parameters: NO_ARGS,
        handler: async () => {
          const [row] = await this.dataSource.query(
            `SELECT (SELECT COUNT(*) FROM products WHERE moderation_status = 'BLOCKED' AND deleted_at IS NULL)::int AS blocked_products,
                    (SELECT COUNT(*) FROM reviews WHERE status = 'HIDDEN')::int AS hidden_reviews,
                    (SELECT COUNT(*) FROM product_reports WHERE status = 'PENDING')::int AS pending_reports,
                    (SELECT COUNT(*) FROM product_reports WHERE status = 'UNDER_REVIEW')::int AS reports_under_review`,
          );
          return row;
        },
      }),
      tool({
        name: 'getPaymentSummary',
        description: 'Payments by purpose and status this month, refunds pending, on hold.',
        roles: A,
        parameters: NO_ARGS,
        handler: async () => {
          const r = await this.svc(ReportsService).payments(reportPeriod({ preset: 'THIS_MONTH' }));
          return { summary: r.summary, byPurposeAndStatus: r.rows };
        },
      }),
    ].filter((t) => t.roles.every((role) => ANY.includes(role)));
  }
}
