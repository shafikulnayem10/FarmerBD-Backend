import { Controller, ForbiddenException, Get, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { EntitlementService } from '../subscriptions/entitlement.service.js';
import { PremiumGuard, RequiresPremium } from '../subscriptions/premium.guard.js';
import { AnalyticsService } from './analytics.service.js';
import {
  AnalyticsRangeDto,
  DemandQueryDto,
  PriceTrendQueryDto,
  ProductAnalyticsQueryDto,
  SalesAnalyticsQueryDto,
  SeasonalityQueryDto,
} from './dtos/analytics-query.dto.js';

/**
 * Farmer analytics. There is deliberately no farmerId parameter anywhere:
 * the farmer is always the one in the JWT (Stage 2 section 9.5).
 */
@Controller('analytics/me')
@UseGuards(JwtGuard, RolesGuard, PremiumGuard)
@Roles(Role.FARMER)
export class AnalyticsController {
  constructor(
    private readonly analytics: AnalyticsService,
    private readonly entitlement: EntitlementService,
  ) {}

  private async farmer(userId: string) {
    const farmerId = await this.entitlement.farmerIdForUser(userId);
    if (!farmerId) throw new ForbiddenException('Create your farmer profile first');
    return { farmerId, premium: await this.entitlement.isPremium(farmerId) };
  }

  @Get('overview')
  async overview(@CurrentUser('id') userId: string) {
    const { farmerId, premium } = await this.farmer(userId);
    return this.analytics.overview(farmerId, premium);
  }

  @Get('inventory')
  async inventory(@CurrentUser('id') userId: string) {
    const { farmerId, premium } = await this.farmer(userId);
    return this.analytics.inventory(farmerId, premium);
  }

  @Get('reviews')
  async reviews(@CurrentUser('id') userId: string) {
    const { farmerId, premium } = await this.farmer(userId);
    return this.analytics.reviews(farmerId, premium);
  }

  @Get('sales')
  @RequiresPremium()
  async sales(@CurrentUser('id') userId: string, @Query() q: SalesAnalyticsQueryDto) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.sales(farmerId, q.from, q.to, q.groupBy ?? 'day');
  }

  @Get('products')
  @RequiresPremium()
  async products(@CurrentUser('id') userId: string, @Query() q: ProductAnalyticsQueryDto) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.products(farmerId, q.sort ?? 'revenue');
  }

  @Get('demand')
  @RequiresPremium()
  async demand(@CurrentUser('id') userId: string, @Query() q: DemandQueryDto) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.demand(farmerId, q.window);
  }

  @Get('price-trends')
  @RequiresPremium()
  async priceTrends(@CurrentUser('id') userId: string, @Query() q: PriceTrendQueryDto) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.priceTrends(farmerId, q.categoryId, q.unit);
  }

  @Get('seasonality')
  @RequiresPremium()
  async seasonality(@CurrentUser('id') userId: string, @Query() q: SeasonalityQueryDto) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.seasonality(farmerId, q.categoryId);
  }

  @Get('recommendations')
  @RequiresPremium()
  async recommendations(@CurrentUser('id') userId: string) {
    const { farmerId } = await this.farmer(userId);
    return this.analytics.recommendations(farmerId);
  }
}

@Controller('admin/analytics')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminAnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('platform')
  platform(@Query() q: AnalyticsRangeDto) {
    return this.analytics.platform(q.from, q.to);
  }
}
