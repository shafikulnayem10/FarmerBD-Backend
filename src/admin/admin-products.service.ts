import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { containsPattern } from '../common/utils/escape-like.js';
import { paginate } from '../common/utils/pagination.js';
import { Product } from '../products/entities/product.entity.js';
import { StockAdjustment } from '../products/entities/stock-adjustment.entity.js';
import { ProductModerationService } from '../products/product-moderation.service.js';
import { AdminProductsQueryDto, ModerateProductDto } from './dtos/moderate-product.dto.js';

@Injectable()
export class AdminProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    @InjectRepository(StockAdjustment)
    private readonly stockRepo: Repository<StockAdjustment>,
    private readonly dataSource: DataSource,
    private readonly moderation: ProductModerationService,
  ) {}

  async list(query: AdminProductsQueryDto) {
    const qb = this.productRepo
      .createQueryBuilder('product')
      .withDeleted()
      .leftJoinAndSelect('product.farmer', 'farmer')
      .leftJoinAndSelect('product.category', 'category')
      .orderBy('product.createdAt', 'DESC')
      .addOrderBy('product.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.moderationStatus) qb.andWhere('product.moderationStatus = :m', { m: query.moderationStatus });
    if (query.status) qb.andWhere('product.status = :s', { s: query.status });
    if (query.farmerId) qb.andWhere('product.farmerId = :f', { f: query.farmerId });
    if (query.search) qb.andWhere('product.name ILIKE :q', { q: containsPattern(query.search) });
    const [entities, total] = await qb.getManyAndCount();
    const counts: { product_id: string; n: number }[] = entities.length
      ? await this.dataSource.query(
          `SELECT product_id, COUNT(*)::int AS n FROM product_reports
            WHERE product_id = ANY($1::uuid[]) AND status IN ('PENDING','UNDER_REVIEW') GROUP BY product_id`,
          [entities.map((product) => product.id)],
        )
      : [];
    return paginate(
      entities.map((product) => ({
        id: product.id,
        name: product.name,
        status: product.status,
        moderationStatus: product.moderationStatus,
        moderationReason: product.moderationReason,
        pricePerUnit: product.pricePerUnit,
        unit: product.unit,
        availableQuantity: product.availableQuantity,
        ratingAvg: product.ratingAvg,
        ratingCount: product.ratingCount,
        deleted: Boolean(product.deletedAt),
        category: product.category ? { id: product.category.id, name: product.category.name } : null,
        farmer: product.farmer
          ? { id: product.farmer.id, farmName: product.farmer.farmName, district: product.farmer.district, verificationStatus: product.farmer.verificationStatus }
          : null,
        openReportCount: counts.find((row) => row.product_id === product.id)?.n ?? 0,
        createdAt: product.createdAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async moderate(adminId: string, productId: string, dto: ModerateProductDto) {
    return this.dataSource.transaction((manager) =>
      this.moderation.apply(manager, adminId, productId, dto.moderationStatus, dto.reason),
    );
  }

  async getStockLogs(productId: string, query: PaginationQueryDto) {
    const product = await this.productRepo.findOne({ where: { id: productId }, withDeleted: true });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    const [logs, total] = await this.stockRepo.findAndCount({
      where: { productId: product.id },
      relations: { changer: true },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(
      logs.map((log) => ({
        id: log.id,
        oldQuantity: log.oldQuantity,
        newQuantity: log.newQuantity,
        change: Number((log.newQuantity - log.oldQuantity).toFixed(3)),
        reason: log.reason,
        referenceType: log.referenceType,
        referenceId: log.referenceId,
        changedBy: log.changer ? { id: log.changer.id, fullName: log.changer.fullName, role: log.changer.role } : null,
        createdAt: log.createdAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }
}
