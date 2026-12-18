import { Controller, ForbiddenException, Get, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import { REPORT_LIMIT } from '../common/throttle/limits.js';
import { autoColumns, toCsv } from '../common/utils/csv.js';
import { EntitlementService } from '../subscriptions/entitlement.service.js';
import { AdminReportQueryDto, ReportPeriodDto, reportPeriod } from './dtos/report-period.dto.js';
import { type ReportResult, ReportsService } from './reports.service.js';

/** JSON by default; `?format=csv` streams the report's rows table as a CSV file. */
function respond(result: ReportResult, format: string | undefined, res: Response): ReportResult | StreamableFile {
  if (format !== 'csv') return result;
  const csv = toCsv(result.rows, autoColumns(result.rows));
  const name = `farmerbd-${result.report}-${result.window ? `${result.window.from}_${result.window.to}` : 'current'}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  return new StreamableFile(Buffer.from(csv, 'utf8'));
}

@Controller('reports/me')
@UseGuards(JwtGuard, RolesGuard)
@Throttle(REPORT_LIMIT)
export class MyReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly entitlement: EntitlementService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Farmer id from the JWT; CSV export is a PREMIUM feature for farmers. */
  private async farmerScope(userId: string, format?: string) {
    const farmerId = await this.entitlement.farmerIdForUser(userId);
    if (!farmerId) throw new ForbiddenException('Create your farmer profile first');
    if (format === 'csv' && !(await this.entitlement.isPremium(farmerId))) {
      throw new ForbiddenException({ message: 'CSV export needs FarmerBD Premium', code: 'PREMIUM_REQUIRED' });
    }
    return { farmerId };
  }

  private async profileId(table: 'buyer_profiles' | 'transporter_profiles', userId: string) {
    const [row] = await this.dataSource.query(`SELECT id FROM ${table} WHERE user_id = $1`, [userId]);
    if (!row) throw new ForbiddenException('Create your profile first');
    return row.id as string;
  }

  @Get('sales')
  @Roles(Role.FARMER)
  async sales(@CurrentUser('id') userId: string, @Query() q: ReportPeriodDto, @Res({ passthrough: true }) res: Response) {
    const scope = await this.farmerScope(userId, q.format);
    return respond(await this.reports.sales(reportPeriod(q), scope), q.format, res);
  }

  @Get('inventory')
  @Roles(Role.FARMER)
  async inventory(@CurrentUser('id') userId: string, @Query() q: ReportPeriodDto, @Res({ passthrough: true }) res: Response) {
    const scope = await this.farmerScope(userId, q.format);
    return respond(await this.reports.inventory(scope), q.format, res);
  }

  @Get('stock-adjustments')
  @Roles(Role.FARMER)
  async stockAdjustments(@CurrentUser('id') userId: string, @Query() q: ReportPeriodDto, @Res({ passthrough: true }) res: Response) {
    const scope = await this.farmerScope(userId, q.format);
    return respond(await this.reports.stockAdjustments(reportPeriod(q), scope), q.format, res);
  }

  @Get('purchases')
  @Roles(Role.BUYER)
  async purchases(@CurrentUser('id') userId: string, @Query() q: ReportPeriodDto, @Res({ passthrough: true }) res: Response) {
    const buyerId = await this.profileId('buyer_profiles', userId);
    return respond(await this.reports.orders(reportPeriod(q), { buyerId }, 'purchases'), q.format, res);
  }

  @Get('deliveries')
  @Roles(Role.TRANSPORTER)
  async deliveries(@CurrentUser('id') userId: string, @Query() q: ReportPeriodDto, @Res({ passthrough: true }) res: Response) {
    const transporterId = await this.profileId('transporter_profiles', userId);
    return respond(await this.reports.deliveries(reportPeriod(q), { transporterId }), q.format, res);
  }
}

@Controller('admin/reports')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.ADMIN)
@Throttle(REPORT_LIMIT)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('sales')
  async sales(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.sales(reportPeriod(q), { farmerId: q.farmerId }), q.format, res);
  }

  @Get('orders')
  async orders(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.orders(reportPeriod(q), { farmerId: q.farmerId, buyerId: q.buyerId }), q.format, res);
  }

  @Get('inventory')
  async inventory(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.inventory({ farmerId: q.farmerId }), q.format, res);
  }

  @Get('stock-adjustments')
  async stockAdjustments(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.stockAdjustments(reportPeriod(q), { farmerId: q.farmerId }), q.format, res);
  }

  @Get('deliveries')
  async deliveries(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.deliveries(reportPeriod(q), { transporterId: q.transporterId }), q.format, res);
  }

  @Get('district-supply')
  async districtSupply(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.districtSupply(reportPeriod(q)), q.format, res);
  }

  @Get('platform-revenue')
  async platformRevenue(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.platformRevenue(reportPeriod(q)), q.format, res);
  }

  @Get('subscriptions')
  async subscriptions(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.subscriptions(reportPeriod(q)), q.format, res);
  }

  @Get('payments')
  async payments(@Query() q: AdminReportQueryDto, @Res({ passthrough: true }) res: Response) {
    return respond(await this.reports.payments(reportPeriod(q)), q.format, res);
  }
}
