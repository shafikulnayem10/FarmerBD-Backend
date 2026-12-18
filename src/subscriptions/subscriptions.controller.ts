import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AdminReasonDto } from '../admin/dtos/admin-reason.dto.js';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { PAYMENT_INIT_LIMIT } from '../common/throttle/limits.js';
import { AdminSubscriptionsQueryDto, CreatePlanDto, GrantSubscriptionDto, SubscribeDto, UpdatePlanDto } from './dtos/subscription.dtos.js';
import { SubscriptionsService } from './subscriptions.service.js';

@Controller()
export class SubscriptionsController {
  constructor(private readonly subscriptions: SubscriptionsService) {}

  @Get('subscriptions/plans')
  plans() {
    return this.subscriptions.listPlans();
  }

  @Get('subscriptions/me')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.FARMER)
  me(@CurrentUser('id') userId: string) {
    return this.subscriptions.me(userId);
  }

  @Get('subscriptions/me/history')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.FARMER)
  history(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.subscriptions.history(userId, query.page, query.limit);
  }

  @Post('subscriptions')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.FARMER)
  @Throttle(PAYMENT_INIT_LIMIT)
  subscribe(@CurrentUser('id') userId: string, @Body() dto: SubscribeDto) {
    return this.subscriptions.subscribe(userId, dto.planId);
  }

  @Get('admin/subscription-plans')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminPlans() {
    return this.subscriptions.adminPlans();
  }

  @Post('admin/subscription-plans')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  createPlan(@CurrentUser('id') adminId: string, @Body() dto: CreatePlanDto) {
    return this.subscriptions.createPlan(adminId, dto);
  }

  @Patch('admin/subscription-plans/:id')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  updatePlan(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePlanDto) {
    return this.subscriptions.updatePlan(adminId, id, dto);
  }

  @Get('admin/subscriptions')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminList(@Query() query: AdminSubscriptionsQueryDto) {
    return this.subscriptions.adminList(query);
  }

  @Post('admin/subscriptions/grant')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  grant(@CurrentUser('id') adminId: string, @Body() dto: GrantSubscriptionDto) {
    return this.subscriptions.grant(adminId, dto);
  }

  @Patch('admin/subscriptions/:id/revoke')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  revoke(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto) {
    return this.subscriptions.revoke(adminId, id, dto.reason);
  }
}
