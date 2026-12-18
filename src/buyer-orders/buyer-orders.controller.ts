import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { PAYMENT_INIT_LIMIT } from '../common/throttle/limits.js';
import { BuyerOrdersService } from './buyer-orders.service.js';
import { CheckoutService } from './checkout.service.js';
import { BuyerOrdersQueryDto } from './dtos/buyer-orders-query.dto.js';
import { CancelOrderDto } from './dtos/cancel-order.dto.js';
import { BuyNowDto, CheckoutDto } from './dtos/checkout.dto.js';

@Controller()
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.BUYER)
export class BuyerOrdersController {
  constructor(
    private readonly buyerOrdersService: BuyerOrdersService,
    private readonly checkoutService: CheckoutService,
  ) {}

  @Post('orders/checkout')
  @Throttle(PAYMENT_INIT_LIMIT)
  checkout(@CurrentUser('id') userId: string, @Body() dto: CheckoutDto) {
    return this.checkoutService.checkoutCart(userId, dto);
  }

  @Post('orders/buy-now')
  @Throttle(PAYMENT_INIT_LIMIT)
  buyNow(@CurrentUser('id') userId: string, @Body() dto: BuyNowDto) {
    return this.checkoutService.buyNow(userId, dto);
  }

  @Get('buyers/me/orders')
  getMyOrders(@CurrentUser('id') userId: string, @Query() query: BuyerOrdersQueryDto) {
    return this.buyerOrdersService.getMyOrders(userId, query);
  }

  @Get('buyers/me/checkout-groups')
  listGroups(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.checkoutService.listGroups(userId, query.page, query.limit);
  }

  @Get('checkout-groups/:id')
  getGroup(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.checkoutService.getGroup(userId, id);
  }

  @Post('checkout-groups/:id/pay')
  @Throttle(PAYMENT_INIT_LIMIT)
  pay(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.checkoutService.pay(userId, id);
  }

  @Patch('orders/:id/cancel')
  cancelOrder(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelOrderDto) {
    return this.buyerOrdersService.cancelOrder(userId, id, dto);
  }

  @Patch('orders/:id/confirm-delivery')
  confirmDelivery(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.buyerOrdersService.confirmDelivery(userId, id);
  }
}
