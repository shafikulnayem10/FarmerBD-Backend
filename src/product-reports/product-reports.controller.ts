import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { PRODUCT_REPORT_LIMIT } from '../common/throttle/limits.js';
import { AdminProductReportsQueryDto, CreateProductReportDto, UpdateProductReportStatusDto } from './dtos/product-report.dtos.js';
import { ProductReportsService } from './product-reports.service.js';

@Controller()
@UseGuards(JwtGuard, RolesGuard)
export class ProductReportsController {
  constructor(private readonly reports: ProductReportsService) {}

  @Post('products/:productId/reports')
  @Roles(Role.BUYER)
  @Throttle(PRODUCT_REPORT_LIMIT)
  create(@CurrentUser('id') userId: string, @Param('productId', ParseUUIDPipe) productId: string, @Body() dto: CreateProductReportDto) {
    return this.reports.create(userId, productId, dto);
  }

  @Get('buyers/me/product-reports')
  @Roles(Role.BUYER)
  mine(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.reports.mine(userId, query.page, query.limit);
  }

  @Get('admin/product-reports')
  @Roles(Role.ADMIN)
  adminList(@Query() query: AdminProductReportsQueryDto) {
    return this.reports.adminList(query);
  }

  @Get('admin/product-reports/:id')
  @Roles(Role.ADMIN)
  adminDetail(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.adminDetail(id);
  }

  @Patch('admin/product-reports/:id/status')
  @Roles(Role.ADMIN)
  updateStatus(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductReportStatusDto) {
    return this.reports.updateStatus(adminId, id, dto);
  }
}
