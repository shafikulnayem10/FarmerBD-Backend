import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { BuyersService } from '../buyers/buyers.service.js';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { ModerationStatus, ProductReportAction, ProductReportStatus } from '../common/enums/moderation.enums.js';
import { paginate } from '../common/utils/pagination.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ProductModerationService } from '../products/product-moderation.service.js';
import { PublicProductScope } from '../products/public-product-scope.js';
import { AdminProductReportsQueryDto, CreateProductReportDto, UpdateProductReportStatusDto } from './dtos/product-report.dtos.js';
import { ProductReport } from './entities/product-report.entity.js';

const S = ProductReportStatus;
const REPORT_TRANSITIONS: Record<string, ProductReportStatus[]> = {
  [S.PENDING]: [S.UNDER_REVIEW, S.RESOLVED, S.REJECTED],
  [S.UNDER_REVIEW]: [S.RESOLVED, S.REJECTED],
};

@Injectable()
export class ProductReportsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly buyersService: BuyersService,
    private readonly scope: PublicProductScope,
    private readonly moderation: ProductModerationService,
    private readonly adminLogs: AdminLogsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** A report never hides a product by itself; an admin decides. */
  async create(userId: string, productId: string, dto: CreateProductReportDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    if (!(await this.scope.isPublic(this.dataSource.manager, productId))) {
      throw new NotFoundException('Product not found');
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        const report = await manager.save(
          manager.create(ProductReport, {
            productId,
            reporterBuyerId: profile.id,
            reason: dto.reason,
            description: dto.description ?? null,
            status: ProductReportStatus.PENDING,
          }),
        );
        await this.notifications.notifyAdmins(manager, {
          type: NotificationType.PRODUCT_REPORT,
          title: 'New product report',
          message: `A product was reported (${dto.reason}).`,
          resourceType: 'PRODUCT_REPORT',
          resourceId: report.id,
        });
        return { id: report.id, status: report.status };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ message: 'You already have an open report for this product', code: 'REPORT_EXISTS' });
      }
      throw error;
    }
  }

  async mine(userId: string, page: number, limit: number) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const [rows, total] = await this.dataSource.getRepository(ProductReport).findAndCount({
      where: { reporterBuyerId: profile.id },
      relations: { product: true },
      withDeleted: true,
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return paginate(
      rows.map((row) => ({
        id: row.id,
        productId: row.productId,
        productName: row.product?.name ?? null,
        reason: row.reason,
        description: row.description,
        status: row.status,
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt,
      })),
      total,
      page,
      limit,
    );
  }

  async adminList(query: AdminProductReportsQueryDto) {
    const qb = this.dataSource
      .getRepository(ProductReport)
      .createQueryBuilder('report')
      .withDeleted()
      .leftJoinAndSelect('report.product', 'product')
      .leftJoinAndSelect('product.farmer', 'farmer')
      .orderBy('report.createdAt', 'DESC')
      .addOrderBy('report.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.status) qb.andWhere('report.status = :status', { status: query.status });
    if (query.reason) qb.andWhere('report.reason = :reason', { reason: query.reason });
    if (query.productId) qb.andWhere('report.productId = :productId', { productId: query.productId });
    const [rows, total] = await qb.getManyAndCount();
    return paginate(
      rows.map((row) => ({
        id: row.id,
        reason: row.reason,
        status: row.status,
        actionTaken: row.actionTaken,
        createdAt: row.createdAt,
        product: row.product
          ? { id: row.product.id, name: row.product.name, moderationStatus: row.product.moderationStatus }
          : null,
        farmer: row.product?.farmer ? { id: row.product.farmer.id, farmName: row.product.farmer.farmName } : null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async adminDetail(id: string) {
    const report = await this.dataSource.getRepository(ProductReport).findOne({
      where: { id },
      relations: { product: { farmer: true }, reporter: { user: true } },
      withDeleted: true,
    });
    if (!report) throw new NotFoundException('Report not found');
    const openForProduct = await this.dataSource.getRepository(ProductReport).count({
      where: [
        { productId: report.productId, status: ProductReportStatus.PENDING },
        { productId: report.productId, status: ProductReportStatus.UNDER_REVIEW },
      ],
    });
    return {
      id: report.id,
      reason: report.reason,
      description: report.description,
      status: report.status,
      adminNote: report.adminNote,
      actionTaken: report.actionTaken,
      reviewedAt: report.reviewedAt,
      createdAt: report.createdAt,
      product: report.product
        ? {
            id: report.product.id,
            name: report.product.name,
            status: report.product.status,
            moderationStatus: report.product.moderationStatus,
            farmer: report.product.farmer ? { id: report.product.farmer.id, farmName: report.product.farmer.farmName } : null,
          }
        : null,
      // Admin-only: the farmer never learns who reported.
      reporter: report.reporter?.user
        ? { buyerId: report.reporterBuyerId, fullName: report.reporter.user.fullName, email: report.reporter.user.email }
        : { buyerId: report.reporterBuyerId },
      openReportsForProduct: openForProduct,
    };
  }

  async updateStatus(adminId: string, id: string, dto: UpdateProductReportStatusDto) {
    if (dto.action === 'BLOCK_PRODUCT' && dto.status !== ProductReportStatus.RESOLVED) {
      throw new BadRequestException('BLOCK_PRODUCT is only allowed when resolving a report');
    }
    return this.dataSource.transaction(async (manager) => {
      const report = await manager.findOne(ProductReport, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!report) throw new NotFoundException('Report not found');
      if (!(REPORT_TRANSITIONS[report.status] ?? []).includes(dto.status)) {
        throw new ConflictException(`Report cannot move from ${report.status} to ${dto.status}`);
      }
      let actionTaken = ProductReportAction.NONE;
      if (dto.action === 'BLOCK_PRODUCT') {
        const [product] = await manager.query(`SELECT moderation_status FROM products WHERE id = $1`, [report.productId]);
        if (product && product.moderation_status !== ModerationStatus.BLOCKED) {
          await this.moderation.apply(manager, adminId, report.productId, ModerationStatus.BLOCKED, dto.adminNote);
        }
        actionTaken = ProductReportAction.PRODUCT_BLOCKED;
      }
      const changes = {
        status: dto.status,
        adminNote: dto.adminNote,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        actionTaken,
      };
      await manager.update(ProductReport, report.id, changes);
      Object.assign(report, changes);
      await this.adminLogs.log(manager, adminId, AdminAction.RESOLVE_PRODUCT_REPORT, 'PRODUCT_REPORT', report.id, `${dto.status}: ${dto.adminNote}`);
      return {
        id: report.id,
        status: report.status,
        adminNote: report.adminNote,
        actionTaken: report.actionTaken,
        reviewedAt: report.reviewedAt,
      };
    });
  }
}
