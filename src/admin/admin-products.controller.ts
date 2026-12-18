import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { AdminProductsService } from './admin-products.service.js';
import { AdminProductsQueryDto, ModerateProductDto } from './dtos/moderate-product.dto.js';

/**
 * The old PATCH /admin/products/:id/status was removed (Stage 2 section 14.1):
 * it overwrote the farmer's status. Moderation is now a separate field.
 */
@Controller('admin/products')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
export class AdminProductsController {
  constructor(private readonly adminProductsService: AdminProductsService) {}

  @Get()
  list(@Query() query: AdminProductsQueryDto) {
    return this.adminProductsService.list(query);
  }

  @Patch(':id/moderation')
  moderate(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ModerateProductDto) {
    return this.adminProductsService.moderate(adminId, id, dto);
  }

  @Get(':id/stock-logs')
  getStockLogs(@Param('id', ParseUUIDPipe) id: string, @Query() query: PaginationQueryDto) {
    return this.adminProductsService.getStockLogs(id, query);
  }
}
