import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { AdminReasonDto } from '../admin/dtos/admin-reason.dto.js';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { DeliveriesService } from './deliveries.service.js';
import { AdminDeliveriesQueryDto, DeclineDeliveryDto, UpdateDeliveryStatusDto } from './dtos/delivery.dtos.js';

@Controller()
@UseGuards(JwtGuard, RolesGuard)
export class DeliveriesController {
  constructor(private readonly deliveries: DeliveriesService) {}

  @Get('deliveries/:id')
  @Roles(Role.TRANSPORTER, Role.ADMIN)
  getOne(@CurrentUser('id') userId: string, @CurrentUser('role') role: Role, @Param('id', ParseUUIDPipe) id: string) {
    return this.deliveries.getDelivery(userId, role, id);
  }

  @Patch('deliveries/:id/status')
  @Roles(Role.TRANSPORTER)
  updateStatus(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeliveryStatusDto) {
    return this.deliveries.updateStatus(userId, id, dto.status, dto.reason);
  }

  @Patch('deliveries/:id/decline')
  @Roles(Role.TRANSPORTER)
  decline(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeclineDeliveryDto) {
    return this.deliveries.decline(userId, id, dto.reason);
  }

  @Get('admin/deliveries')
  @Roles(Role.ADMIN)
  adminList(@Query() query: AdminDeliveriesQueryDto) {
    return this.deliveries.adminList({
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      status: query.status,
      transporterId: query.transporterId,
      orderId: query.orderId,
    });
  }

  @Patch('admin/deliveries/:id/cancel')
  @Roles(Role.ADMIN)
  adminCancel(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto) {
    return this.deliveries.adminCancel(adminId, id, dto.reason);
  }
}
