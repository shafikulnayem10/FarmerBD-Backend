import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { DataSource } from 'typeorm';

const TTL_MS = 60_000;

/**
 * Premium access is decided by dates, not by the status sweep: a row with
 * status ACTIVE and starts_at <= now < expires_at (Stage 2 section 8.3).
 * So premium ends on time even if the hourly job did not run (Render sleep).
 */
@Injectable()
export class EntitlementService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  async isPremium(farmerId: string): Promise<boolean> {
    const key = `premium:${farmerId}`;
    const cached = await this.cache.get<{ until: number | null }>(key);
    if (cached !== undefined && cached !== null) {
      return cached.until !== null && cached.until > Date.now();
    }
    const [row] = await this.dataSource.query(
      `SELECT MAX(expires_at) AS until FROM farmer_subscriptions
        WHERE farmer_id = $1 AND status = 'ACTIVE' AND starts_at <= now() AND expires_at > now()`,
      [farmerId],
    );
    const until = row?.until ? new Date(row.until).getTime() : null;
    await this.cache.set(key, { until }, TTL_MS);
    return until !== null && until > Date.now();
  }

  async farmerIdForUser(userId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(`SELECT id FROM farmer_profiles WHERE user_id = $1`, [userId]);
    return row?.id ?? null;
  }

  async isPremiumUser(userId: string): Promise<boolean> {
    const farmerId = await this.farmerIdForUser(userId);
    return farmerId ? this.isPremium(farmerId) : false;
  }

  async invalidate(farmerId: string) {
    await this.cache.del(`premium:${farmerId}`).catch(() => undefined);
  }
}
