import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { CategoriesService } from '../categories/categories.service.js';
import { ModerationStatus } from '../common/enums/moderation.enums.js';
import { ProductStatus } from '../common/enums/product-status.enum.js';
import { StockChangeReason } from '../common/enums/stock-change-reason.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { containsPattern } from '../common/utils/escape-like.js';
import { roundQuantity } from '../common/utils/money.js';
import { paginate } from '../common/utils/pagination.js';
import { FarmersService } from '../farmers/farmers.service.js';
import { CreateProductDto } from './dtos/create-product.dto.js';
import { MyProductsQueryDto } from './dtos/my-products-query.dto.js';
import { UpdateProductDto } from './dtos/update-product.dto.js';
import { UpdateStatusDto } from './dtos/update-status.dto.js';
import { UpdateStockDto } from './dtos/update-stock.dto.js';
import { ProductImage } from './entities/product-image.entity.js';
import { Product } from './entities/product.entity.js';
import { StockAdjustment } from './entities/stock-adjustment.entity.js';
import type { StockItem, StockReference } from './interfaces/stock-item.interface.js';
import { PublicProductScope, publicBlockers } from './public-product-scope.js';

const EDITABLE_FIELDS = [
  'name',
  'description',
  'categoryId',
  'unit',
  'pricePerUnit',
  'minOrderQuantity',
  'lowStockThreshold',
  'harvestDate',
  'availableFrom',
] as const;

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly categoriesService: CategoriesService,
    private readonly farmersService: FarmersService,
    private readonly scope: PublicProductScope,
  ) {}

  async createProduct(userId: string, dto: CreateProductDto) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    await this.checkCategory(dto.categoryId);

    const product = this.productRepo.create({
      farmerId: profile.id,
      categoryId: dto.categoryId,
      name: dto.name,
      description: dto.description ?? null,
      unit: dto.unit,
      pricePerUnit: dto.pricePerUnit,
      availableQuantity: dto.availableQuantity,
      minOrderQuantity: dto.minOrderQuantity ?? 1,
      lowStockThreshold: dto.lowStockThreshold ?? null,
      harvestDate: dto.harvestDate ?? null,
      availableFrom: dto.availableFrom ?? null,
    });
    const saved = await this.productRepo.save(product);
    return this.getMyProduct(userId, saved.id);
  }

  async getMyProducts(userId: string, query: MyProductsQueryDto) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const qb = this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndMapOne(
        'product.primaryImage',
        ProductImage,
        'primaryImage',
        'primaryImage.productId = product.id AND primaryImage.isPrimary = true',
      )
      .where('product.farmerId = :farmerId', { farmerId: profile.id });
    if (query.status) {
      qb.andWhere('product.status = :status', { status: query.status });
    }
    if (query.search) {
      qb.andWhere('product.name ILIKE :search', { search: containsPattern(query.search) });
    }
    qb.orderBy('product.createdAt', 'DESC')
      .addOrderBy('product.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    const [products, total] = await qb.getManyAndCount();
    const visibility = this.farmerVisibility(profile.verificationStatus);
    return paginate(
      products.map((product) => this.toProductResponse(product, visibility)),
      total,
      query.page,
      query.limit,
    );
  }

  async getMyProduct(userId: string, productId: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const product = await this.productRepo
      .createQueryBuilder('product')
      .leftJoinAndMapMany('product.images', ProductImage, 'image', 'image.productId = product.id')
      .where('product.id = :productId AND product.farmerId = :farmerId', {
        productId,
        farmerId: profile.id,
      })
      .orderBy('image.isPrimary', 'DESC')
      .addOrderBy('image.sortOrder', 'ASC')
      .getOne();
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return this.toProductResponse(product, this.farmerVisibility(profile.verificationStatus));
  }

  async updateProduct(userId: string, productId: string, dto: UpdateProductDto) {
    const product = await this.findOwnProduct(userId, productId);
    if (dto.categoryId !== undefined) {
      await this.checkCategory(dto.categoryId);
    }
    const changes: Partial<Product> = {};
    for (const field of EDITABLE_FIELDS) {
      if (dto[field] !== undefined) {
        (changes as Record<string, unknown>)[field] = dto[field];
      }
    }
    
    if (Object.keys(changes).length > 0) {
      await this.productRepo.update({ id: product.id }, changes);
    }
    return this.getMyProduct(userId, productId);
  }

  async updateStock(userId: string, productId: string, dto: UpdateStockDto) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    await this.productRepo.manager.transaction(async (manager) => {
      const product = await manager.findOne(Product, {
        where: { id: productId, farmerId: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      const oldQuantity = product.availableQuantity;
      product.availableQuantity = roundQuantity(dto.availableQuantity);
      this.syncStockStatus(product);
      await manager.save(product);
      await this.logStockChange(manager, product, oldQuantity, userId, StockChangeReason.MANUAL_UPDATE, {
        type: 'MANUAL',
        id: null,
      });
    });
    return this.getMyProduct(userId, productId);
  }

  /** Farmer status change. Admin moderation is a separate field the farmer cannot touch. */
  async updateStatus(userId: string, productId: string, dto: UpdateStatusDto) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    await this.productRepo.manager.transaction(async (manager) => {
     
      const product = await manager.findOne(Product, {
        where: { id: productId, farmerId: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      if (dto.status === ProductStatus.ACTIVE) {
        if (!this.farmersService.isProfileComplete(profile)) {
          throw new BadRequestException(
            'Complete your farm profile including farm name and district before publishing a product',
          );
        }
        if (product.availableQuantity <= 0) {
          throw new BadRequestException('Add stock before publishing a product');
        }
      }
      // Only the status column is written.
      await manager.update(Product, product.id, { status: dto.status });
    });
    return this.getMyProduct(userId, productId);
  }

  async deleteProduct(userId: string, productId: string) {
    const product = await this.findOwnProduct(userId, productId);
    await this.productRepo.softRemove(product);
    return { message: 'Product deleted successfully' };
  }

 
  async reserveStock(
    manager: EntityManager,
    items: StockItem[],
    changedBy: string,
    reference: StockReference,
  ): Promise<Map<string, Product>> {
    const merged = this.mergeItems(items);
    const ids = [...merged.keys()].sort();
    const locked = await manager
      .createQueryBuilder(Product, 'product')
      .setLock('pessimistic_write')
      .where({ id: In(ids) })
      .orderBy('product.id', 'ASC')
      .getMany();
    const byId = new Map(locked.map((product) => [product.id, product]));
    const visible = await this.scope.visibleIds(manager, ids);

    for (const id of ids) {
      const product = byId.get(id);
      const quantity = merged.get(id)!;
      if (!product || !visible.has(id)) {
        throw new ConflictException({
          message: product
            ? `Product "${product.name}" is no longer available`
            : 'Product not found or no longer available',
          code: 'PRODUCT_UNAVAILABLE',
          productId: id,
        });
      }
      if (product.status !== ProductStatus.ACTIVE) {
        throw new ConflictException({
          message: `Product "${product.name}" is out of stock`,
          code: 'OUT_OF_STOCK',
          productId: id,
        });
      }
      if (quantity < product.minOrderQuantity) {
        throw new ConflictException({
          message: `Minimum order for "${product.name}" is ${product.minOrderQuantity}`,
          code: 'BELOW_MIN_ORDER',
          productId: id,
        });
      }
      if (quantity > product.availableQuantity) {
        throw new ConflictException({
          message: `Not enough stock for "${product.name}". Available: ${product.availableQuantity}`,
          code: 'INSUFFICIENT_STOCK',
          productId: id,
          available: product.availableQuantity,
        });
      }
    }

    for (const id of ids) {
      const product = byId.get(id)!;
      const oldQuantity = product.availableQuantity;
      product.availableQuantity = roundQuantity(oldQuantity - merged.get(id)!);
      this.syncStockStatus(product);
      await manager.update(Product, product.id, {
        availableQuantity: product.availableQuantity,
        status: product.status,
      });
      await this.logStockChange(manager, product, oldQuantity, changedBy, StockChangeReason.ORDER_RESERVED, reference);
    }
    return byId;
  }

  /** Puts stock back (cancel, reject, expiry). Same lock order as reserveStock. */
  async restoreStock(
    manager: EntityManager,
    items: StockItem[],
    changedBy: string | null,
    reference: StockReference,
  ) {
    const merged = this.mergeItems(items);
    const ids = [...merged.keys()].sort();
    if (ids.length === 0) {
      return;
    }
    const locked = await manager
      .createQueryBuilder(Product, 'product')
      .withDeleted()
      .setLock('pessimistic_write')
      .where({ id: In(ids) })
      .orderBy('product.id', 'ASC')
      .getMany();
    for (const product of locked) {
      const oldQuantity = product.availableQuantity;
      product.availableQuantity = roundQuantity(oldQuantity + merged.get(product.id)!);
      if (product.status === ProductStatus.OUT_OF_STOCK && product.availableQuantity > 0) {
        product.status = ProductStatus.ACTIVE;
      }
      await manager.update(Product, product.id, {
        availableQuantity: product.availableQuantity,
        status: product.status,
      });
      await this.logStockChange(manager, product, oldQuantity, changedBy, StockChangeReason.ORDER_RESTORED, reference);
    }
  }

  private syncStockStatus(product: Product) {
    if (product.status === ProductStatus.ACTIVE && product.availableQuantity <= 0) {
      product.status = ProductStatus.OUT_OF_STOCK;
    } else if (product.status === ProductStatus.OUT_OF_STOCK && product.availableQuantity > 0) {
      product.status = ProductStatus.ACTIVE;
    }
  }

  private mergeItems(items: StockItem[]) {
    const merged = new Map<string, number>();
    for (const item of items) {
      merged.set(item.productId, roundQuantity((merged.get(item.productId) ?? 0) + item.quantity));
    }
    return merged;
  }

  private async logStockChange(
    manager: EntityManager,
    product: Product,
    oldQuantity: number,
    changedBy: string | null,
    reason: StockChangeReason,
    reference: StockReference,
  ) {
    await manager.insert(StockAdjustment, {
      productId: product.id,
      changedBy,
      oldQuantity,
      newQuantity: product.availableQuantity,
      reason,
      referenceType: reference.type,
      referenceId: reference.id,
    });
  }

  private async findOwnProduct(userId: string, productId: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const product = await this.productRepo.findOne({ where: { id: productId, farmerId: profile.id } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return product;
  }

  private async checkCategory(categoryId: string) {
    const category = await this.categoriesService.findActiveById(categoryId);
    if (!category) {
      throw new BadRequestException('Category not found');
    }
  }

  /** The farmer is calling with a valid token, so their account is ACTIVE. */
  private farmerVisibility(verificationStatus: VerificationStatus) {
    return { farmerVerification: verificationStatus, farmerUserStatus: UserStatus.ACTIVE };
  }

  private toProductResponse(
    product: Product & { images?: ProductImage[]; primaryImage?: ProductImage | null },
    farmer: { farmerVerification: VerificationStatus; farmerUserStatus: UserStatus },
  ) {
    const blockers = publicBlockers({
      status: product.status,
      moderationStatus: product.moderationStatus,
      deletedAt: product.deletedAt,
      farmerVerification: farmer.farmerVerification,
      farmerUserStatus: farmer.farmerUserStatus,
    });
    const lowStock =
      product.lowStockThreshold !== null && product.availableQuantity <= product.lowStockThreshold;
    return {
      id: product.id,
      name: product.name,
      description: product.description,
      categoryId: product.categoryId,
      unit: product.unit,
      pricePerUnit: product.pricePerUnit,
      availableQuantity: product.availableQuantity,
      minOrderQuantity: product.minOrderQuantity,
      lowStockThreshold: product.lowStockThreshold,
      lowStock,
      harvestDate: product.harvestDate,
      availableFrom: product.availableFrom,
      status: product.status,
      moderationStatus: product.moderationStatus,
      moderationReason:
        product.moderationStatus === ModerationStatus.BLOCKED ? product.moderationReason : null,
      ratingAvg: product.ratingAvg,
      ratingCount: product.ratingCount,
      visibility: { isPublic: blockers.length === 0, blockers },
      primaryImageUrl: product.primaryImage?.url ?? product.images?.find((image) => image.isPrimary)?.url ?? null,
      images: product.images?.map((image) => ({
        id: image.id,
        url: image.url,
        isPrimary: image.isPrimary,
        sortOrder: image.sortOrder,
      })),
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }
}