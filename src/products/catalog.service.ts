import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { DataSource, In, type SelectQueryBuilder } from 'typeorm';
import { ProductStatus } from '../common/enums/product-status.enum.js';
import { containsPattern } from '../common/utils/escape-like.js';
import { roundMoney } from '../common/utils/money.js';
import { paginate } from '../common/utils/pagination.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../media/storage-provider.interface.js';
import { ProductImage } from './entities/product-image.entity.js';
import { Product } from './entities/product.entity.js';
import type { ProductSort, PublicProductsQueryDto } from './dtos/public-products-query.dto.js';
import { type ProductWithExtras, toImageResponse, toPublicProduct } from './product-mappers.js';
import { applyPublicProductScope, publicProductSql } from './public-product-scope.js';
import { RELATED_RULES, firstWord } from './related-products.config.js';

const RELATED_TTL_MS = 5 * 60_000;

export interface CatalogFilter extends Partial<PublicProductsQueryDto> {
  page: number;
  limit: number;
  farmerId?: string;
}

@Injectable()
export class CatalogService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  /** Base public query: scope + category + primary image. */
  publicQuery(): SelectQueryBuilder<Product> {
    const qb = this.dataSource.getRepository(Product).createQueryBuilder('product');
    applyPublicProductScope(qb, { selectFarmer: true });
    return qb
      .leftJoinAndSelect('product.category', 'category')
      .leftJoinAndMapOne(
        'product.primaryImage',
        ProductImage,
        'primaryImage',
        'primaryImage.productId = product.id AND primaryImage.isPrimary = true',
      );
  }

  async findAll(query: CatalogFilter) {
    const { minPrice, maxPrice } = query;
    if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
      throw new BadRequestException('minPrice cannot be greater than maxPrice');
    }
    const qb = this.publicQuery();
    if (query.inStock === true) {
      qb.andWhere('product.status = :activeOnly', { activeOnly: ProductStatus.ACTIVE });
    }
    if (query.search) {
      qb.andWhere('product.name ILIKE :search', { search: containsPattern(query.search) });
    }
    if (query.categoryId) {
      qb.andWhere('product.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    if (query.district) {
      qb.andWhere('farmer.district = :district', { district: query.district });
    }
    if (query.farmerId) {
      qb.andWhere('product.farmerId = :farmerId', { farmerId: query.farmerId });
    }
    if (minPrice !== undefined) {
      qb.andWhere('product.pricePerUnit >= :minPrice', { minPrice });
    }
    if (maxPrice !== undefined) {
      qb.andWhere('product.pricePerUnit <= :maxPrice', { maxPrice });
    }
    this.applySort(qb, query.sort);
    qb.skip((query.page - 1) * query.limit).take(query.limit);

    const [products, total] = await qb.getManyAndCount();
    return paginate(
      products.map((product) => toPublicProduct(product as ProductWithExtras, this.storage)),
      total,
      query.page,
      query.limit,
    );
  }

  async findOne(id: string) {
    const product = (await this.publicQuery().andWhere('product.id = :id', { id }).getOne()) as
      | ProductWithExtras
      | null;
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    const images = await this.dataSource.getRepository(ProductImage).find({
      where: { productId: product.id },
      order: { isPrimary: 'DESC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
    const priceComparison = await this.getPriceComparison(product);
    return {
      ...toPublicProduct(product, this.storage),
      images: images.map((image) => toImageResponse(image, this.storage)),
      priceComparison,
    };
  }

  /** GET /products/compare?ids=a,b,c — real data only; non-public ids are listed as unavailable. */
  async compare(ids: string[]) {
    const products = (await this.publicQuery()
      .andWhere({ id: In(ids) })
      .getMany()) as ProductWithExtras[];
    const byId = new Map(products.map((product) => [product.id, product]));
    return {
      products: ids
        .filter((id) => byId.has(id))
        .map((id) => {
          const product = byId.get(id)!;
          return {
            ...toPublicProduct(product, this.storage),
            availability: product.status === ProductStatus.ACTIVE ? 'IN_STOCK' : 'OUT_OF_STOCK',
          };
        }),
      unavailable: ids.filter((id) => !byId.has(id)),
    };
  }

  /** Rule-based related products (Stage 2 section 7.4), one scored SQL query. */
  async related(id: string, limit: number) {
    const cacheKey = `related:${id}:${limit}`;
    const cached = await this.cache.get<unknown>(cacheKey);
    if (cached) {
      return cached;
    }
    const base = (await this.publicQuery().andWhere('product.id = :id', { id }).getOne()) as
      | ProductWithExtras
      | null;
    if (!base) {
      throw new NotFoundException('Product not found');
    }
    const band = RELATED_RULES.priceBand;
    const rows: { id: string; score: number }[] = await this.dataSource.query(
      `SELECT * FROM (
         SELECT p.id,
           (CASE WHEN p.category_id = $1 THEN ${RELATED_RULES.sameCategory} ELSE 0 END
          + CASE WHEN $2 <> '' AND lower(split_part(trim(p.name), ' ', 1)) = $2 THEN ${RELATED_RULES.sameFirstWord} ELSE 0 END
          + CASE WHEN $3::text IS NOT NULL AND f.district = $3 THEN ${RELATED_RULES.sameFarmerDistrict} ELSE 0 END
          + CASE WHEN p.unit::text = $4 AND p.price_per_unit BETWEEN $5 AND $6 THEN ${RELATED_RULES.priceWithinBand} ELSE 0 END
          + CASE WHEN p.status = 'ACTIVE' THEN ${RELATED_RULES.inStock} ELSE 0 END) AS score,
           p.rating_avg, p.created_at
         FROM products p
         JOIN farmer_profiles f ON f.id = p.farmer_id
         JOIN users fu ON fu.id = f.user_id
         WHERE ${publicProductSql('p', 'f', 'fu')} AND p.id <> $7
       ) scored
       WHERE score >= $8
       ORDER BY score DESC, rating_avg DESC, created_at DESC
       LIMIT $9`,
      [
        base.categoryId,
        firstWord(base.name),
        base.farmer?.district ?? null,
        base.unit,
        roundMoney(base.pricePerUnit * (1 - band)),
        roundMoney(base.pricePerUnit * (1 + band)),
        base.id,
        RELATED_RULES.minScore,
        limit,
      ],
    );
    const ids = rows.map((row) => row.id);
    const products = ids.length
      ? ((await this.publicQuery().andWhere({ id: In(ids) }).getMany()) as ProductWithExtras[])
      : [];
    const byId = new Map(products.map((product) => [product.id, product]));
    const result = rows
      .filter((row) => byId.has(row.id))
      .map((row) => ({ ...toPublicProduct(byId.get(row.id)!, this.storage), relatedScore: Number(row.score) }));
    await this.cache.set(cacheKey, result, RELATED_TTL_MS);
    return result;
  }

  /** Average price of other public ACTIVE listings with the same category and unit (one query). */
  private async getPriceComparison(product: Product) {
    const [row] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count, AVG(p.price_per_unit) AS average
         FROM products p
         JOIN farmer_profiles f ON f.id = p.farmer_id
         JOIN users fu ON fu.id = f.user_id
        WHERE ${publicProductSql('p', 'f', 'fu')}
          AND p.status = 'ACTIVE' AND p.category_id = $1 AND p.unit::text = $2`,
      [product.categoryId, product.unit],
    );
    const listingCount = Number(row?.count ?? 0);
    if (listingCount < 2 || row?.average === null) {
      return { averagePrice: null, listingCount };
    }
    return { averagePrice: roundMoney(Number(row.average)), listingCount };
  }

  private applySort(qb: SelectQueryBuilder<Product>, sort: ProductSort | undefined) {
    switch (sort) {
      case 'price_asc':
        qb.orderBy('product.pricePerUnit', 'ASC').addOrderBy('product.createdAt', 'DESC');
        break;
      case 'price_desc':
        qb.orderBy('product.pricePerUnit', 'DESC').addOrderBy('product.createdAt', 'DESC');
        break;
      case 'rating':
        qb.orderBy('product.ratingAvg', 'DESC')
          .addOrderBy('product.ratingCount', 'DESC')
          .addOrderBy('product.createdAt', 'DESC');
        break;
      default:
        qb.orderBy('product.createdAt', 'DESC');
    }
    qb.addOrderBy('product.id', 'ASC');
  }
}
