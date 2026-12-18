import { Injectable, Logger, type Type } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModuleRef } from '@nestjs/core';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CheckoutService } from '../buyer-orders/checkout.service.js';
import { withAdvisoryLock } from '../common/database/advisory-lock.js';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { OrderLifecycleService, SYSTEM_ACTOR } from '../orders/order-lifecycle.service.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';

/** pg advisory lock keys: one per job, so two instances never run the same job at once. */
export const JOB_LOCKS = {
  PAYMENT_EXPIRY: 7_201_001,
  SUBSCRIPTION_SWEEP: 7_201_002,
  SUBSCRIPTION_REMINDER: 7_201_003,
  ORDER_AUTO_COMPLETE: 7_201_004,
} as const;

const BATCH = 100;

/**
 * Background jobs (Stage 2 section 13.2) with @nestjs/schedule. None of them
 * is the only safeguard: checkout groups also expire lazily when read, and
 * premium access is decided by dates. So Render's free-tier sleep only delays
 * housekeeping, it never grants or keeps something wrongly.
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private enabled() {
    const value = this.config.get<boolean | string>('JOBS_ENABLED');
    return value === undefined || value === true || value === 'true';
  }

  private svc<T>(type: Type<T>): T {
    return this.moduleRef.get(type, { strict: false });
  }

  private async guarded(key: number, name: string, work: () => Promise<string>) {
    if (!this.enabled()) return;
    try {
      const ran = await withAdvisoryLock(this.dataSource, key, async () => {
        const summary = await work();
        if (summary) this.logger.log(`${name}: ${summary}`);
      });
      if (!ran) this.logger.debug(`${name}: another instance holds the lock`);
    } catch (error) {
      this.logger.error(`${name} failed: ${(error as Error).message}`);
    }
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: 'payment-expiry' })
  expirePayments() {
    return this.guarded(JOB_LOCKS.PAYMENT_EXPIRY, 'payment-expiry', () => this.runPaymentExpiry());
  }

  /** Overdue online checkouts (not on hold): reconcile, then cancel and restore stock. */
  async runPaymentExpiry(): Promise<string> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT g.id FROM checkout_groups g
        WHERE g.payment_status = 'PENDING' AND g.expires_at <= now()
          AND NOT EXISTS (SELECT 1 FROM payment_transactions t WHERE t.checkout_group_id = g.id AND t.on_hold = true)
        ORDER BY g.expires_at LIMIT ${BATCH}`,
    );
    const counts: Record<string, number> = {};
    for (const row of rows) {
      try {
        const result = await this.svc(CheckoutService).expireGroup(row.id);
        counts[result] = (counts[result] ?? 0) + 1;
      } catch (error) {
        counts.ERROR = (counts.ERROR ?? 0) + 1;
        this.logger.error(`expireGroup ${row.id}: ${(error as Error).message}`);
      }
    }
    return rows.length ? JSON.stringify(counts) : '';
  }

  @Cron(CronExpression.EVERY_HOUR, { name: 'subscription-sweep' })
  sweepSubscriptions() {
    return this.guarded(JOB_LOCKS.SUBSCRIPTION_SWEEP, 'subscription-sweep', async () => {
      const result = await this.svc(SubscriptionsService).sweep(BATCH);
      return result.expired || result.stalePending ? JSON.stringify(result) : '';
    });
  }

  @Cron('0 10 * * *', { name: 'subscription-reminder', timeZone: 'Asia/Dhaka' })
  remindSubscriptions() {
    return this.guarded(JOB_LOCKS.SUBSCRIPTION_REMINDER, 'subscription-reminder', async () => {
      const result = await this.svc(SubscriptionsService).sendReminders(BATCH);
      return result.sent ? JSON.stringify(result) : '';
    });
  }

  @Cron(CronExpression.EVERY_HOUR, { name: 'order-auto-complete' })
  autoCompleteOrders() {
    return this.guarded(JOB_LOCKS.ORDER_AUTO_COMPLETE, 'order-auto-complete', () => this.runAutoComplete());
  }

  /** DELIVERED for longer than ORDER_AUTO_COMPLETE_HOURS (default 72) -> COMPLETED (decision D8). */
  async runAutoComplete(): Promise<string> {
    const hours = Number(this.config.get('ORDER_AUTO_COMPLETE_HOURS') ?? 72);
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM orders WHERE status = 'DELIVERED' AND delivered_at <= now() - make_interval(hours => $1)
        ORDER BY delivered_at LIMIT ${BATCH}`,
      [hours],
    );
    let completed = 0;
    const lifecycle = this.svc(OrderLifecycleService);
    for (const row of rows) {
      try {
        await this.dataSource.transaction(async (manager) => {
          const order = await lifecycle.lockOrder(manager, row.id);
          if (order.status !== OrderStatus.DELIVERED) return;
          await lifecycle.transition(manager, order, OrderStatus.COMPLETED, SYSTEM_ACTOR, {
            reason: `Auto-completed ${hours}h after delivery`,
          });
          completed += 1;
        });
      } catch (error) {
        this.logger.error(`auto-complete ${row.id}: ${(error as Error).message}`);
      }
    }
    return completed ? `completed=${completed}` : '';
  }
}
