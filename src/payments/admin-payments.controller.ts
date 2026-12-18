import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AdminReasonDto } from '../admin/dtos/admin-reason.dto.js';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { AdminPaymentsQueryDto, MarkRefundedDto, ReleasePaymentDto } from './dtos/admin-payments.dto.js';
import { PaymentsService } from './payments.service.js';

@Controller('admin/payments')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminPaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get()
  list(@Query() query: AdminPaymentsQueryDto) {
    return this.payments.adminList(query);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.payments.adminDetail(id);
  }

  @Post(':id/release')
  release(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReleasePaymentDto) {
    return this.payments.releaseHold(adminId, id, dto.note);
  }

  @Post(':id/reject-hold')
  rejectHold(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminReasonDto) {
    return this.payments.rejectHold(adminId, id, dto.reason);
  }

  @Post(':id/mark-refunded')
  markRefunded(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MarkRefundedDto) {
    return this.payments.markRefunded(adminId, id, dto.refundRef);
  }
}
