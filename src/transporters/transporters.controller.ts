import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { DeliveriesService } from '../deliveries/deliveries.service.js';
import { DeliveriesQueryDto, EarningsQueryDto } from '../deliveries/dtos/delivery.dtos.js';
import { UpdateAvailabilityDto, UpsertTransporterProfileDto } from './dtos/transporter-profile.dto.js';
import { TransportersService } from './transporters.service.js';

@Controller('transporters/me')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.TRANSPORTER)
export class TransportersController {
  constructor(
    private readonly transporters: TransportersService,
    private readonly deliveries: DeliveriesService,
  ) {}

  @Get()
  getMe(@CurrentUser('id') userId: string) {
    return this.transporters.getMe(userId);
  }

  @Patch()
  upsertMe(@CurrentUser('id') userId: string, @Body() dto: UpsertTransporterProfileDto) {
    return this.transporters.upsertMe(userId, dto);
  }

  @Patch('availability')
  setAvailability(@CurrentUser('id') userId: string, @Body() dto: UpdateAvailabilityDto) {
    return this.transporters.setAvailability(userId, dto.availability);
  }

  @Get('available-jobs')
  availableJobs(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.deliveries.availableJobs(userId, query.page, query.limit);
  }

  @Post('jobs/:orderId/claim')
  claim(@CurrentUser('id') userId: string, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.deliveries.claim(userId, orderId);
  }

  @Get('deliveries')
  myDeliveries(@CurrentUser('id') userId: string, @Query() query: DeliveriesQueryDto) {
    return this.deliveries.myDeliveries(userId, query.page, query.limit, query.status);
  }

  @Get('earnings')
  earnings(@CurrentUser('id') userId: string, @Query() query: EarningsQueryDto) {
    return this.deliveries.earnings(userId, query.from, query.to);
  }
}
