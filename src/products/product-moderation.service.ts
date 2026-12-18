import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Cache } from 'cache-manager';
import type { EntityManager } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { ModerationStatus } from '../common/enums/moderation.enums.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Product } from './entities/product.entity.js';

/** Admin block/unblock of a product, used by admin moderation and report resolution. */
@Injectable()
export class ProductModerationService {
  constructor(
    private readonly adminLogs: AdminLogsService,
    private readonly notifications: NotificationsService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  /** Shared with product-report resolution (BLOCK_PRODUCT) so both log and notify the same way. */
  async apply(manager: EntityManager, adminId: string, productId: string, status: ModerationStatus, reason: string) {
    const product = await manager.findOne(Product, { where: { id: productId }, withDeleted: true, lock: { mode: 'pessimistic_write' } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    if (product.moderationStatus === status) {
      throw new ConflictException(`Product is already ${status}`);
    }
    const changes = {
      moderationStatus: status,
      moderationReason: status === ModerationStatus.BLOCKED ? reason : null,
      moderatedBy: adminId,
      moderatedAt: new Date(),
    };
    await manager.update(Product, product.id, changes);
    Object.assign(product, changes);
    await this.adminLogs.log(
      manager,
      adminId,
      status === ModerationStatus.BLOCKED ? AdminAction.BLOCK_PRODUCT : AdminAction.UNBLOCK_PRODUCT,
      'PRODUCT',
      product.id,
      reason,
    );
    const [farmer] = await manager.query(`SELECT user_id FROM farmer_profiles WHERE id = $1`, [product.farmerId]);
    if (farmer) {
      // The farmer learns that and why, never who reported it.
      await this.notifications.notify(manager, {
        userId: farmer.user_id,
        type: NotificationType.PRODUCT_MODERATION,
        title: status === ModerationStatus.BLOCKED ? 'Product blocked' : 'Product unblocked',
        message:
          status === ModerationStatus.BLOCKED
            ? `"${product.name}" was blocked by FarmerBD and is hidden from buyers. Reason: ${reason}`
            : `"${product.name}" is visible to buyers again.`,
        resourceType: 'PRODUCT',
        resourceId: product.id,
      });
    }
    // Related-product lists are cached for 5 minutes; drop them so a block takes effect now.
    await this.cache.clear().catch(() => undefined);
    return {
      id: product.id,
      name: product.name,
      farmerId: product.farmerId,
      status: product.status,
      moderationStatus: product.moderationStatus,
      moderationReason: product.moderationReason,
      moderatedAt: product.moderatedAt,
    };
  }

}
