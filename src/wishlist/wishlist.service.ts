import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BuyersService } from '../buyers/buyers.service.js';
import { paginate } from '../common/utils/pagination.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../media/storage-provider.interface.js';
import { PublicProductScope, publicProductSql } from '../products/public-product-scope.js';
import { WishlistItem } from './entities/wishlist-item.entity.js';

export const MAX_WISHLIST_ITEMS = 200;

@Injectable()
export class WishlistService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly buyersService: BuyersService,
    private readonly scope: PublicProductScope,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /** Idempotent: saving twice returns the same row (created=false the second time). */
  async add(userId: string, productId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    if (!(await this.scope.isPublic(this.dataSource.manager, productId))) {
      throw new NotFoundException('Product not found');
    }
    const repo = this.dataSource.getRepository(WishlistItem);
    const existing = await repo.findOne({ where: { buyerId: profile.id, productId } });
    if (existing) {
      return { created: false, productId, savedAt: existing.createdAt };
    }
    if ((await repo.count({ where: { buyerId: profile.id } })) >= MAX_WISHLIST_ITEMS) {
      throw new BadRequestException(`A wishlist can hold at most ${MAX_WISHLIST_ITEMS} products`);
    }
    await repo
      .createQueryBuilder()
      .insert()
      .values({ buyerId: profile.id, productId })
      .orIgnore()
      .execute();
    const saved = await repo.findOneByOrFail({ buyerId: profile.id, productId });
    return { created: true, productId, savedAt: saved.createdAt };
  }

  async remove(userId: string, productId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    await this.dataSource.getRepository(WishlistItem).delete({ buyerId: profile.id, productId });
  }

  async status(userId: string, productId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const saved = await this.dataSource.getRepository(WishlistItem).exists({ where: { buyerId: profile.id, productId } });
    return { productId, saved };
  }

  /** One query: product, primary image, farmer district, and whether it is still public. */
  async list(userId: string, page: number, limit: number) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const [{ total }] = await this.dataSource.query(`SELECT COUNT(*)::int AS total FROM wishlist_items WHERE buyer_id = $1`, [profile.id]);
    const rows = await this.dataSource.query(
      `SELECT w.product_id AS "productId", w.created_at AS "savedAt", p.name, p.unit, p.price_per_unit AS "pricePerUnit",
              p.status, p.rating_avg AS "ratingAvg", p.rating_count AS "ratingCount",
              f.id AS "farmerId", f.farm_name AS "farmName", f.district, img.url AS "imageUrl",
              (${publicProductSql('p', 'f', 'fu')}) AS "isPublic"
         FROM wishlist_items w
         JOIN products p ON p.id = w.product_id
         JOIN farmer_profiles f ON f.id = p.farmer_id
         JOIN users fu ON fu.id = f.user_id
         LEFT JOIN product_images img ON img.product_id = p.id AND img.is_primary = true
        WHERE w.buyer_id = $1
        ORDER BY w.created_at DESC, w.id
        LIMIT $2 OFFSET $3`,
      [profile.id, limit, (page - 1) * limit],
    );
    return paginate(
      rows.map((row: Record<string, unknown>) =>
        row.isPublic
          ? {
              productId: row.productId,
              savedAt: row.savedAt,
              available: true,
              product: {
                name: row.name,
                unit: row.unit,
                pricePerUnit: Number(row.pricePerUnit),
                inStock: row.status === 'ACTIVE',
                ratingAvg: Number(row.ratingAvg),
                ratingCount: Number(row.ratingCount),
                primaryImageUrl: typeof row.imageUrl === 'string' && row.imageUrl ? this.storage.thumbnailUrl(row.imageUrl) : null,
                farmer: { id: row.farmerId, farmName: row.farmName, district: row.district },
              },
            }
          : {
              // No price or stock for products that are no longer public.
              productId: row.productId,
              savedAt: row.savedAt,
              available: false,
              product: { name: row.name },
              message: 'This product is no longer available',
            },
      ),
      Number(total),
      page,
      limit,
    );
  }
}
