import { Injectable } from '@nestjs/common';
import { EntityManager, In, type SelectQueryBuilder } from 'typeorm';
import { ModerationStatus } from '../common/enums/moderation.enums.js';
import { ProductStatus } from '../common/enums/product-status.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { Product } from './entities/product.entity.js';

export const PUBLIC_PRODUCT_STATUSES = [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK];

export interface ScopeAliases {
  product?: string;
  farmer?: string;
  farmerUser?: string;
  /** Also select the farmer columns (catalog needs them). */
  selectFarmer?: boolean;
}

/**
 * THE visibility rule (Stage 2 section 7). A product is public only when:
 *   status IN (ACTIVE, OUT_OF_STOCK), moderation_status = VISIBLE,
 *   deleted_at IS NULL, farmer VERIFIED and the farmer's user ACTIVE.
 * Catalog, detail, related, compare, wishlist, farmer profile, cart,
 * reserveStock and the chatbot all go through this one function.
 */
export function applyPublicProductScope<T extends object>(
  qb: SelectQueryBuilder<T>,
  aliases: ScopeAliases = {},
): SelectQueryBuilder<T> {
  const p = aliases.product ?? 'product';
  const f = aliases.farmer ?? 'farmer';
  const u = aliases.farmerUser ?? 'farmerUser';
  if (aliases.selectFarmer) {
    qb.innerJoinAndSelect(`${p}.farmer`, f);
  } else {
    qb.innerJoin(`${p}.farmer`, f);
  }
  qb.innerJoin(`${f}.user`, u)
    .andWhere(`${p}.status IN (:...publicStatuses)`, { publicStatuses: PUBLIC_PRODUCT_STATUSES })
    .andWhere(`${p}.moderationStatus = :visibleModeration`, { visibleModeration: ModerationStatus.VISIBLE })
    .andWhere(`${p}.deletedAt IS NULL`)
    .andWhere(`${f}.verificationStatus = :verifiedFarmer`, { verifiedFarmer: VerificationStatus.VERIFIED })
    .andWhere(`${u}.status = :activeFarmerUser`, { activeFarmerUser: UserStatus.ACTIVE });
  return qb;
}

/** The same rule as a raw SQL condition for hand-written aggregate queries. */
export function publicProductSql(p = 'p', f = 'f', u = 'fu'): string {
  return `${p}.status IN ('ACTIVE','OUT_OF_STOCK')
    AND ${p}.moderation_status = 'VISIBLE'
    AND ${p}.deleted_at IS NULL
    AND ${f}.verification_status = 'VERIFIED'
    AND ${u}.status = 'ACTIVE'`;
}

/** Product id -> reason it is not public (null when it is public). */
export function publicBlockers(product: {
  status: ProductStatus;
  moderationStatus: ModerationStatus;
  deletedAt: Date | null;
  farmerVerification?: VerificationStatus | null;
  farmerUserStatus?: UserStatus | null;
}): string[] {
  const blockers: string[] = [];
  if (!PUBLIC_PRODUCT_STATUSES.includes(product.status)) blockers.push(`status is ${product.status}`);
  if (product.moderationStatus !== ModerationStatus.VISIBLE) blockers.push('blocked by an admin');
  if (product.deletedAt) blockers.push('deleted');
  if (product.farmerVerification !== VerificationStatus.VERIFIED) blockers.push('farm is not verified yet');
  if (product.farmerUserStatus !== UserStatus.ACTIVE) blockers.push('farmer account is not active');
  return blockers;
}

@Injectable()
export class PublicProductScope {
  apply<T extends object>(qb: SelectQueryBuilder<T>, aliases?: ScopeAliases) {
    return applyPublicProductScope(qb, aliases);
  }

  /** Which of the given product ids are public right now. */
  async visibleIds(manager: EntityManager, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set();
    }
    const rows = await applyPublicProductScope(
      manager.createQueryBuilder(Product, 'product').select('product.id', 'id'),
    )
      .andWhere({ id: In(ids) })
      .getRawMany<{ id: string }>();
    return new Set(rows.map((row) => row.id));
  }

  async isPublic(manager: EntityManager, id: string): Promise<boolean> {
    return (await this.visibleIds(manager, [id])).has(id);
  }
}
