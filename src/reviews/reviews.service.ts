import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { DataSource, EntityManager } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { BuyersService } from '../buyers/buyers.service.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { ReviewStatus } from '../common/enums/moderation.enums.js';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { addDays } from '../common/utils/dhaka-time.js';
import { maskName } from '../common/utils/mask-name.js';
import { paginate } from '../common/utils/pagination.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PublicProductScope } from '../products/public-product-scope.js';
import { AdminReviewsQueryDto, CreateReviewDto, ProductReviewsQueryDto, UpdateReviewDto } from './dtos/review.dtos.js';
import { Review } from './entities/review.entity.js';
import { summarizeRatings } from './rating-summary.js';

export const REVIEW_WINDOW_DAYS = 90;
export const EDIT_WINDOW_DAYS = 30;
const SUMMARY_TTL_MS = 5 * 60_000;

@Injectable()
export class ReviewsService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly buyersService: BuyersService,
    private readonly scope: PublicProductScope,
    private readonly notifications: NotificationsService,
    private readonly adminLogs: AdminLogsService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  /** Items from the buyer's COMPLETED orders, completed within 90 days, not yet reviewed. */
  async reviewableItems(userId: string, page: number, limit: number) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const params = [profile.id, `${REVIEW_WINDOW_DAYS} days`];
    const base = `FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       LEFT JOIN reviews r ON r.order_item_id = oi.id
      WHERE o.buyer_id = $1 AND o.status = 'COMPLETED'
        AND o.completed_at >= now() - $2::interval AND r.id IS NULL`;
    const [{ total }] = await this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, params);
    const rows = await this.dataSource.query(
      `SELECT oi.id AS "orderItemId", oi.product_id AS "productId", oi.product_name AS "productName",
              oi.quantity, oi.unit, o.id AS "orderId", o.order_number AS "orderNumber", o.completed_at AS "completedAt",
              o.completed_at + $2::interval AS "reviewBy"
         ${base}
        ORDER BY o.completed_at DESC, oi.id
        LIMIT $3 OFFSET $4`,
      [...params, limit, (page - 1) * limit],
    );
    return paginate(rows, Number(total), page, limit);
  }

  async create(userId: string, dto: CreateReviewDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    try {
      return await this.dataSource.transaction(async (manager) => {
        const [item] = await manager.query(
          `SELECT oi.id, oi.product_id, o.farmer_id, o.buyer_id, o.status, o.completed_at, o.order_number
             FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.id = $1`,
          [dto.orderItemId],
        );
        if (!item || item.buyer_id !== profile.id) {
          throw new NotFoundException('Order item not found');
        }
        if (item.status !== 'COMPLETED' || !item.completed_at) {
          throw new ConflictException({ message: 'You can review an item after the order is completed', code: 'REVIEW_NOT_ELIGIBLE' });
        }
        if (addDays(new Date(item.completed_at), REVIEW_WINDOW_DAYS) < new Date()) {
          throw new ConflictException({ message: `Reviews are accepted within ${REVIEW_WINDOW_DAYS} days of completion`, code: 'REVIEW_WINDOW_CLOSED' });
        }
        await this.lockProduct(manager, item.product_id);
        const review = await manager.save(
          manager.create(Review, {
            orderItemId: item.id,
            productId: item.product_id,
            farmerId: item.farmer_id,
            buyerId: profile.id,
            rating: dto.rating,
            comment: dto.comment || null,
            status: ReviewStatus.VISIBLE,
          }),
        );
        await this.recomputeRating(manager, item.product_id);
        const [farmer] = await manager.query(`SELECT user_id FROM farmer_profiles WHERE id = $1`, [item.farmer_id]);
        if (farmer) {
          await this.notifications.notify(manager, {
            userId: farmer.user_id,
            type: NotificationType.REVIEW_RECEIVED,
            title: 'New review',
            message: `A buyer rated an item from order ${item.order_number} ${dto.rating}/5.`,
            resourceType: 'REVIEW',
            resourceId: review.id,
          });
        }
        await this.invalidate(item.product_id);
        return this.toOwnView(review);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ message: 'You already reviewed this item', code: 'REVIEW_EXISTS' });
      }
      throw error;
    }
  }

  async update(userId: string, reviewId: string, dto: UpdateReviewDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      const review = await this.lockOwn(manager, reviewId, profile.id);
      if (review.status === ReviewStatus.HIDDEN) {
        throw new ConflictException({ message: 'A review hidden by an admin cannot be edited', code: 'REVIEW_HIDDEN' });
      }
      if (addDays(review.createdAt, EDIT_WINDOW_DAYS) < new Date()) {
        throw new ConflictException({ message: `Reviews can be edited for ${EDIT_WINDOW_DAYS} days`, code: 'EDIT_WINDOW_CLOSED' });
      }
      await this.lockProduct(manager, review.productId);
      if (dto.rating !== undefined) review.rating = dto.rating;
      if (dto.comment !== undefined) review.comment = dto.comment || null;
      review.editedAt = new Date();
      await manager.update(Review, review.id, { rating: review.rating, comment: review.comment, editedAt: review.editedAt });
      await this.recomputeRating(manager, review.productId);
      await this.invalidate(review.productId);
      return this.toOwnView(review);
    });
  }

  async remove(userId: string, reviewId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    await this.dataSource.transaction(async (manager) => {
      const review = await this.lockOwn(manager, reviewId, profile.id);
      await this.lockProduct(manager, review.productId);
      await manager.delete(Review, review.id);
      await this.recomputeRating(manager, review.productId);
      await this.invalidate(review.productId);
    });
  }

  async myReviews(userId: string, page: number, limit: number) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const [rows, total] = await this.dataSource.getRepository(Review).findAndCount({
      where: { buyerId: profile.id },
      relations: { product: true },
      withDeleted: true,
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return paginate(rows.map((row) => ({ ...this.toOwnView(row), productName: row.product?.name ?? null })), total, page, limit);
  }

  /** Public list: VISIBLE only, buyer name masked, "verified purchase". */
  async productReviews(productId: string, query: ProductReviewsQueryDto) {
    if (!(await this.scope.isPublic(this.dataSource.manager, productId))) {
      throw new NotFoundException('Product not found');
    }
    const qb = this.dataSource
      .getRepository(Review)
      .createQueryBuilder('review')
      .innerJoin('review.buyer', 'buyer')
      .innerJoin('buyer.user', 'user')
      .addSelect(['buyer.id', 'user.id', 'user.fullName'])
      .where('review.productId = :productId', { productId })
      .andWhere('review.status = :visible', { visible: ReviewStatus.VISIBLE })
      .orderBy('review.createdAt', 'DESC')
      .addOrderBy('review.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.rating) qb.andWhere('review.rating = :rating', { rating: query.rating });
    const [rows, total] = await qb.getManyAndCount();
    return paginate(
      rows.map((row) => ({
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        reviewer: maskName(row.buyer?.user?.fullName),
        verifiedPurchase: true,
        edited: Boolean(row.editedAt),
        createdAt: row.createdAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async summary(productId: string) {
    const key = `review-summary:${productId}`;
    const cached = await this.cache.get(key);
    if (cached) return cached;
    if (!(await this.scope.isPublic(this.dataSource.manager, productId))) {
      throw new NotFoundException('Product not found');
    }
    const rows: { rating: number; n: number }[] = await this.dataSource.query(
      `SELECT rating, COUNT(*)::int AS n FROM reviews WHERE product_id = $1 AND status = 'VISIBLE' GROUP BY rating`,
      [productId],
    );
    const result = summarizeRatings(Object.fromEntries(rows.map((row) => [row.rating, row.n])));
    await this.cache.set(key, result, SUMMARY_TTL_MS);
    return result;
  }

  // ---------- admin ----------

  async adminList(query: AdminReviewsQueryDto) {
    const qb = this.dataSource
      .getRepository(Review)
      .createQueryBuilder('review')
      .leftJoin('review.product', 'product')
      .addSelect(['product.id', 'product.name'])
      .withDeleted()
      .orderBy('review.createdAt', 'DESC')
      .addOrderBy('review.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);
    if (query.status) qb.andWhere('review.status = :status', { status: query.status });
    if (query.productId) qb.andWhere('review.productId = :productId', { productId: query.productId });
    const [rows, total] = await qb.getManyAndCount();
    return paginate(
      rows.map((row) => ({ ...this.toOwnView(row), buyerId: row.buyerId, farmerId: row.farmerId, productName: row.product?.name ?? null, hiddenReason: row.hiddenReason })),
      total,
      query.page,
      query.limit,
    );
  }

  async setVisibility(adminId: string, reviewId: string, status: ReviewStatus, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const review = await manager.findOne(Review, { where: { id: reviewId }, lock: { mode: 'pessimistic_write' } });
      if (!review) throw new NotFoundException('Review not found');
      if (review.status === status) throw new ConflictException(`Review is already ${status}`);
      await this.lockProduct(manager, review.productId);
      const hidden = status === ReviewStatus.HIDDEN;
      await manager.update(Review, review.id, {
        status,
        hiddenReason: hidden ? reason : null,
        hiddenBy: hidden ? adminId : null,
      });
      Object.assign(review, { status, hiddenReason: hidden ? reason : null });
      await this.recomputeRating(manager, review.productId);
      await this.adminLogs.log(manager, adminId, hidden ? AdminAction.HIDE_REVIEW : AdminAction.UNHIDE_REVIEW, 'REVIEW', review.id, reason);
      await this.invalidate(review.productId);
      return { ...this.toOwnView(review), hiddenReason: review.hiddenReason };
    });
  }

  // ---------- helpers ----------

  private async lockOwn(manager: EntityManager, reviewId: string, buyerId: string) {
    const review = await manager.findOne(Review, { where: { id: reviewId }, lock: { mode: 'pessimistic_write' } });
    if (!review || review.buyerId !== buyerId) {
      throw new NotFoundException('Review not found');
    }
    return review;
  }

  /** Serialises rating recomputation per product. */
  private async lockProduct(manager: EntityManager, productId: string) {
    await manager.query(`SELECT id FROM products WHERE id = $1 FOR UPDATE`, [productId]);
  }

  /** rating_avg / rating_count from VISIBLE reviews only. */
  async recomputeRating(manager: EntityManager, productId: string) {
    await manager.query(
      `UPDATE products p SET
         rating_avg = COALESCE(s.avg, 0), rating_count = COALESCE(s.n, 0)
       FROM (SELECT ROUND(AVG(rating)::numeric, 2) AS avg, COUNT(*)::int AS n
               FROM reviews WHERE product_id = $1 AND status = 'VISIBLE') s
       WHERE p.id = $1`,
      [productId],
    );
  }

  private async invalidate(productId: string) {
    await this.cache.del(`review-summary:${productId}`).catch(() => undefined);
  }

  private toOwnView(review: Review) {
    return {
      id: review.id,
      orderItemId: review.orderItemId,
      productId: review.productId,
      rating: review.rating,
      comment: review.comment,
      status: review.status,
      editedAt: review.editedAt,
      createdAt: review.createdAt,
    };
  }
}
