import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { OrdersQueryService } from './orders-query.service.js';

@Controller('orders')
@UseGuards(JwtGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersQueryService) {}

  @Get(':id')
  getOrder(
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: Role,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.orders.getOrder(userId, role, id);
  }

  @Get(':id/timeline')
  getTimeline(
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: Role,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.orders.getTimeline(userId, role, id);
  }
}
