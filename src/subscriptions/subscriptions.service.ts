import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, LessThan, LessThanOrEqual } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { PaymentPurpose } from '../common/enums/payment.enums.js';
import { SubscriptionSource, SubscriptionStatus, SubscriptionTier } from '../common/enums/subscription.enums.js';
import { addDays, addMinutes } from '../common/utils/dhaka-time.js';
import { paginate } from '../common/utils/pagination.js';
import { FarmersService } from '../farmers/farmers.service.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { MIN_ONLINE_AMOUNT, PaymentsService } from '../payments/payments.service.js';
import { Users } from '../users/entities/users.entity.js';
import { AdminSubscriptionsQueryDto, CreatePlanDto, GrantSubscriptionDto, UpdatePlanDto } from './dtos/subscription.dtos.js';
import { EntitlementService } from './entitlement.service.js';
import { FarmerSubscription } from './entities/farmer-subscription.entity.js';
import { SubscriptionPlan } from './entities/subscription-plan.entity.js';

export const PENDING_REUSE_MINUTES = 30;
export const MAX_PREPAID_DAYS = 365;
export const REMINDER_DAYS_BEFORE = 3;

/** starts_at = max(now, end of the farmer's current coverage). Pure for tests. */
export function nextStartDate(now: Date, coverageEnds: Date | null): Date {
  return coverageEnds && coverageEnds > now ? coverageEnds : now;
}

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly farmersService: FarmersService,
    private readonly payments: PaymentsService,
    private readonly entitlement: EntitlementService,
    private readonly notifications: NotificationsService,
    private readonly adminLogs: AdminLogsService,
  ) {}

  // ---------- farmer ----------

  async listPlans() {
    const plans = await this.dataSource.getRepository(SubscriptionPlan).find({
      where: { isActive: true },
      order: { priceBdt: 'ASC' },
    });
    return plans.map((plan) => this.toPlan(plan));
  }

  async me(userId: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const rows = await this.dataSource.getRepository(FarmerSubscription).find({
      where: { farmerId: profile.id, status: SubscriptionStatus.ACTIVE },
      relations: { plan: true },
      order: { startsAt: 'ASC' },
    });
    const now = new Date();
    const current = rows.find((row) => row.startsAt! <= now && row.expiresAt! > now) ?? null;
    const upcoming = rows.filter((row) => row.startsAt! > now);
    const premium = await this.entitlement.isPremium(profile.id);
    return {
      tier: premium ? SubscriptionTier.PREMIUM : SubscriptionTier.FREE,
      current: current ? this.toSubscription(current) : null,
      upcoming: upcoming.map((row) => this.toSubscription(row)),
    };
  }

  async history(userId: string, page: number, limit: number) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const [rows, total] = await this.dataSource.getRepository(FarmerSubscription).findAndCount({
      where: { farmerId: profile.id },
      relations: { plan: true },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return paginate(rows.map((row) => this.toSubscription(row)), total, page, limit);
  }

  /** POST /subscriptions — Stage 2 section 8.2 step 1. No card is stored; no auto-renew. */
  async subscribe(userId: string, planId: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const plan = await this.dataSource.getRepository(SubscriptionPlan).findOne({ where: { id: planId, isActive: true } });
    if (!plan) throw new NotFoundException('Plan not found');
    if (plan.tier !== SubscriptionTier.PREMIUM || !plan.durationDays) {
      throw new BadRequestException('Only PREMIUM plans can be bought');
    }
    if (plan.priceBdt < MIN_ONLINE_AMOUNT) {
      throw new ConflictException('This plan is mispriced; please contact support');
    }

    const subscription = await this.dataSource.transaction(async (manager) => {
      // Lock order everywhere: payment transaction, then farmer, then subscription.
      // A payment callback locks in this order too, so the two cannot deadlock.
      const open = await manager.findOne(FarmerSubscription, {
        where: { farmerId: profile.id, status: SubscriptionStatus.PENDING_PAYMENT },
        select: { id: true },
      });
      if (open) await this.payments.lockOpenTransactions(manager, { farmerSubscriptionId: open.id });
      // Serialise per farmer so two clicks cannot create two pending rows.
      await manager.query(`SELECT id FROM farmer_profiles WHERE id = $1 FOR UPDATE`, [profile.id]);
      const coverageEnds = await this.coverageEnds(manager, profile.id);
      if (coverageEnds && coverageEnds > addDays(new Date(), MAX_PREPAID_DAYS)) {
        throw new ConflictException({
          message: `You can buy at most ${MAX_PREPAID_DAYS} days in advance`,
          code: 'PREPAID_LIMIT',
        });
      }
      const pending = await manager.findOne(FarmerSubscription, {
        where: { farmerId: profile.id, status: SubscriptionStatus.PENDING_PAYMENT },
        lock: { mode: 'pessimistic_write' },
      });
      if (pending) {
        if (pending.planId === plan.id && pending.createdAt > addMinutes(new Date(), -PENDING_REUSE_MINUTES)) {
          return pending;
        }
        await manager.update(FarmerSubscription, pending.id, { status: SubscriptionStatus.PAYMENT_FAILED, note: 'Replaced by a newer purchase' });
        await this.payments.expireOpenTransactions(manager, { farmerSubscriptionId: pending.id });
      }
      return manager.save(
        manager.create(FarmerSubscription, {
          farmerId: profile.id,
          planId: plan.id,
          status: SubscriptionStatus.PENDING_PAYMENT,
          priceSnapshot: plan.priceBdt,
          durationDaysSnapshot: plan.durationDays!,
          source: SubscriptionSource.PAYMENT,
        }),
      );
    });

    const user = await this.dataSource.getRepository(Users).findOneByOrFail({ id: userId });
    const payment = await this.payments.initiate({
      purpose: PaymentPurpose.SUBSCRIPTION,
      farmerSubscriptionId: subscription.id,
      userId,
      amount: subscription.priceSnapshot,
      productName: `FarmerBD ${plan.name}`,
      productCategory: 'Subscription',
      numItems: 1,
      customer: {
        name: user.fullName,
        email: user.email,
        phone: user.phone,
        address: profile.addressLine ?? profile.upazila ?? '',
        city: profile.district ?? '',
      },
    });
    subscription.plan = plan;
    return {
      subscription: this.toSubscription(subscription),
      payment: { tranId: payment.tranId, status: payment.status, gatewayUrl: payment.gatewayUrl, failureReason: payment.failureReason },
    };
  }

  /** Called by SubscriptionPaymentHandler inside the payment transaction. */
  async activate(manager: EntityManager, subscriptionId: string): Promise<{ accepted: boolean; note?: string }> {
    const found = await manager.findOne(FarmerSubscription, { where: { id: subscriptionId }, select: { id: true, farmerId: true } });
    if (!found) return { accepted: false, note: 'subscription not found' };
    // The payment transaction is already locked by the caller: farmer next, subscription last.
    await manager.query(`SELECT id FROM farmer_profiles WHERE id = $1 FOR UPDATE`, [found.farmerId]);
    const sub = await manager.findOne(FarmerSubscription, { where: { id: subscriptionId }, lock: { mode: 'pessimistic_write' } });
    if (!sub) return { accepted: false, note: 'subscription not found' };
    if (sub.status === SubscriptionStatus.ACTIVE) return { accepted: false, note: 'subscription already active' };
    if (sub.status === SubscriptionStatus.CANCELLED) return { accepted: false, note: 'subscription was cancelled' };
    // PENDING_PAYMENT, or PAYMENT_FAILED/EXPIRED reached by a late but valid payment: the farmer paid, so activate.
    const startsAt = nextStartDate(new Date(), await this.coverageEnds(manager, sub.farmerId));
    const expiresAt = addDays(startsAt, sub.durationDaysSnapshot);
    await manager.update(FarmerSubscription, sub.id, { status: SubscriptionStatus.ACTIVE, startsAt, expiresAt });
    await this.entitlement.invalidate(sub.farmerId);
    await this.notifyFarmer(manager, sub.farmerId, NotificationType.SUBSCRIPTION_ACTIVE, 'Premium activated',
      `Your FarmerBD Premium runs from ${startsAt.toISOString().slice(0, 10)} to ${expiresAt.toISOString().slice(0, 10)}.`, sub.id);
    return { accepted: true };
  }

  async markPaymentFailed(manager: EntityManager, subscriptionId: string) {
    await manager.update(
      FarmerSubscription,
      { id: subscriptionId, status: SubscriptionStatus.PENDING_PAYMENT },
      { status: SubscriptionStatus.PAYMENT_FAILED },
    );
  }

  // ---------- admin ----------

  async adminPlans() {
    const plans = await this.dataSource.getRepository(SubscriptionPlan).find({ order: { createdAt: 'ASC' } });
    return plans.map((plan) => this.toPlan(plan));
  }

  async createPlan(adminId: string, dto: CreatePlanDto) {
    this.assertPlanPrice(dto.tier, dto.priceBdt, dto.durationDays ?? null);
    return this.dataSource.transaction(async (manager) => {
      const plan = await manager.save(
        manager.create(SubscriptionPlan, {
          code: dto.code,
          name: dto.name,
          tier: dto.tier,
          priceBdt: dto.priceBdt,
          durationDays: dto.tier === SubscriptionTier.FREE ? null : dto.durationDays!,
          features: dto.features ?? [],
          isActive: true,
        }),
      );
      await this.adminLogs.log(manager, adminId, AdminAction.UPDATE_SUBSCRIPTION_PLAN, 'SUBSCRIPTION_PLAN', plan.id, `created ${plan.code}`);
      return this.toPlan(plan);
    });
  }

  /** Plans in use are never deleted, only deactivated. Price changes affect new purchases only. */
  async updatePlan(adminId: string, planId: string, dto: UpdatePlanDto) {
    return this.dataSource.transaction(async (manager) => {
      const plan = await manager.findOne(SubscriptionPlan, { where: { id: planId }, lock: { mode: 'pessimistic_write' } });
      if (!plan) throw new NotFoundException('Plan not found');
      Object.assign(plan, Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)));
      this.assertPlanPrice(plan.tier, plan.priceBdt, plan.durationDays);
      await manager.save(plan);
      await this.adminLogs.log(manager, adminId, AdminAction.UPDATE_SUBSCRIPTION_PLAN, 'SUBSCRIPTION_PLAN', plan.id, JSON.stringify(dto).slice(0, 500));
      return this.toPlan(plan);
    });
  }

  async adminList(query: AdminSubscriptionsQueryDto) {
    const [rows, total] = await this.dataSource.getRepository(FarmerSubscription).findAndCount({
      where: { ...(query.status ? { status: query.status } : {}), ...(query.farmerId ? { farmerId: query.farmerId } : {}) },
      relations: { plan: true, farmer: true },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(
      rows.map((row) => ({ ...this.toSubscription(row), farmerId: row.farmerId, farmName: row.farmer?.farmName ?? null })),
      total,
      query.page,
      query.limit,
    );
  }

  /** Free premium days granted by an admin (no payment). */
  async grant(adminId: string, dto: GrantSubscriptionDto) {
    return this.dataSource.transaction(async (manager) => {
      const farmer = await manager.query(`SELECT id FROM farmer_profiles WHERE id = $1 FOR UPDATE`, [dto.farmerId]);
      if (!farmer.length) throw new NotFoundException('Farmer not found');
      const plan = await manager.findOne(SubscriptionPlan, {
        where: { tier: SubscriptionTier.PREMIUM },
        order: { isActive: 'DESC', durationDays: 'ASC' },
      });
      if (!plan) throw new ConflictException('No PREMIUM plan exists to attach the grant to');
      const startsAt = nextStartDate(new Date(), await this.coverageEnds(manager, dto.farmerId));
      const sub = await manager.save(
        manager.create(FarmerSubscription, {
          farmerId: dto.farmerId,
          planId: plan.id,
          status: SubscriptionStatus.ACTIVE,
          startsAt,
          expiresAt: addDays(startsAt, dto.days),
          priceSnapshot: 0,
          durationDaysSnapshot: dto.days,
          source: SubscriptionSource.ADMIN_GRANT,
          grantedBy: adminId,
          note: dto.reason,
        }),
      );
      await this.adminLogs.log(manager, adminId, AdminAction.GRANT_SUBSCRIPTION, 'SUBSCRIPTION', sub.id, `${dto.days} days: ${dto.reason}`);
      await this.entitlement.invalidate(dto.farmerId);
      await this.notifyFarmer(manager, dto.farmerId, NotificationType.SUBSCRIPTION_ACTIVE, 'Premium granted',
        `FarmerBD granted you ${dto.days} days of Premium.`, sub.id);
      sub.plan = plan;
      return this.toSubscription(sub);
    });
  }

  async revoke(adminId: string, subscriptionId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const sub = await manager.findOne(FarmerSubscription, { where: { id: subscriptionId }, lock: { mode: 'pessimistic_write' } });
      if (!sub) throw new NotFoundException('Subscription not found');
      if (sub.status !== SubscriptionStatus.ACTIVE) {
        throw new ConflictException(`Only an ACTIVE subscription can be revoked (this one is ${sub.status})`);
      }
      const cancelledAt = new Date();
      await manager.update(FarmerSubscription, sub.id, { status: SubscriptionStatus.CANCELLED, cancelledAt, note: reason });
      Object.assign(sub, { status: SubscriptionStatus.CANCELLED, cancelledAt, note: reason });
      await this.adminLogs.log(manager, adminId, AdminAction.REVOKE_SUBSCRIPTION, 'SUBSCRIPTION', sub.id, reason);
      await this.entitlement.invalidate(sub.farmerId);
      await this.notifyFarmer(manager, sub.farmerId, NotificationType.SUBSCRIPTION_EXPIRED, 'Premium revoked', `Your Premium subscription was revoked: ${reason}`, sub.id);
      return this.toSubscription(sub);
    });
  }

  // ---------- jobs ----------

  /** Hourly: ACTIVE past expiry -> EXPIRED; stale PENDING_PAYMENT -> PAYMENT_FAILED (after a gateway check). */
  async sweep(batchSize = 100) {
    const now = new Date();
    const expired = await this.dataSource.getRepository(FarmerSubscription).find({
      where: { status: SubscriptionStatus.ACTIVE, expiresAt: LessThanOrEqual(now) },
      take: batchSize,
    });
    for (const sub of expired) {
      await this.dataSource.transaction(async (manager) => {
        const result = await manager.update(
          FarmerSubscription,
          { id: sub.id, status: SubscriptionStatus.ACTIVE },
          { status: SubscriptionStatus.EXPIRED },
        );
        if (result.affected) {
          await this.entitlement.invalidate(sub.farmerId);
          const stillCovered = await this.coverageEnds(manager, sub.farmerId);
          if (!stillCovered || stillCovered <= now) {
            await this.notifyFarmer(manager, sub.farmerId, NotificationType.SUBSCRIPTION_EXPIRED, 'Premium ended',
              'Your FarmerBD Premium has ended. Renew any time from the subscription page.', sub.id);
          }
        }
      });
    }

    const stale = await this.dataSource.getRepository(FarmerSubscription).find({
      where: { status: SubscriptionStatus.PENDING_PAYMENT, createdAt: LessThan(addMinutes(now, -PENDING_REUSE_MINUTES)) },
      take: batchSize,
    });
    let failed = 0;
    for (const sub of stale) {
      try {
        for (const tx of await this.payments.openTransactions({ farmerSubscriptionId: sub.id })) {
          await this.payments.reconcile(tx);
        }
        await this.dataSource.transaction(async (manager) => {
          await this.payments.lockOpenTransactions(manager, { farmerSubscriptionId: sub.id });
          await this.markPaymentFailed(manager, sub.id);
          await this.payments.expireOpenTransactions(manager, { farmerSubscriptionId: sub.id });
        });
      } catch (error) {
        // For example the gateway cannot be asked: leave this one pending for the next run and go on.
        failed += 1;
        this.logger.warn(`Stale subscription ${sub.id} left pending: ${(error as Error).message}`);
      }
    }
    return { expired: expired.length, stalePending: stale.length - failed };
  }

  /** Daily at 10:00 Asia/Dhaka: one reminder 3 days before the end of coverage. */
  async sendReminders(batchSize = 100) {
    const now = new Date();
    const rows = await this.dataSource.getRepository(FarmerSubscription).find({
      where: {
        status: SubscriptionStatus.ACTIVE,
        expiresAt: LessThanOrEqual(addDays(now, REMINDER_DAYS_BEFORE)),
        reminderSentAt: IsNull(),
      },
      take: batchSize,
    });
    let sent = 0;
    for (const sub of rows) {
      if (sub.reminderSentAt || !sub.expiresAt || sub.expiresAt <= now) continue;
      await this.dataSource.transaction(async (manager) => {
        const end = await this.coverageEnds(manager, sub.farmerId);
        // A renewal already queued after this one: no reminder needed.
        if (end && end > sub.expiresAt!) {
          await manager.update(FarmerSubscription, sub.id, { reminderSentAt: now });
          return;
        }
        await manager.update(FarmerSubscription, sub.id, { reminderSentAt: now });
        await this.notifyFarmer(manager, sub.farmerId, NotificationType.SUBSCRIPTION_EXPIRING, 'Premium ending soon',
          `Your FarmerBD Premium ends on ${sub.expiresAt!.toISOString().slice(0, 10)}. Renew to keep premium analytics.`, sub.id);
        sent += 1;
      });
    }
    return { sent };
  }

  // ---------- helpers ----------

  private async coverageEnds(manager: EntityManager, farmerId: string): Promise<Date | null> {
    const [row] = await manager.query(
      `SELECT MAX(expires_at) AS ends FROM farmer_subscriptions WHERE farmer_id = $1 AND status = 'ACTIVE' AND expires_at > now()`,
      [farmerId],
    );
    return row?.ends ? new Date(row.ends) : null;
  }

  private assertPlanPrice(tier: SubscriptionTier, price: number, durationDays: number | null) {
    if (tier === SubscriptionTier.PREMIUM) {
      if (price < MIN_ONLINE_AMOUNT) {
        throw new BadRequestException(`A PREMIUM plan must cost at least ৳${MIN_ONLINE_AMOUNT} (online payment minimum)`);
      }
      if (!durationDays) throw new BadRequestException('A PREMIUM plan needs durationDays');
    }
  }

  private async notifyFarmer(manager: EntityManager, farmerId: string, type: string, title: string, message: string, subscriptionId: string) {
    const [farmer] = await manager.query(`SELECT user_id FROM farmer_profiles WHERE id = $1`, [farmerId]);
    if (farmer) {
      await this.notifications.notify(manager, { userId: farmer.user_id, type, title, message, resourceType: 'SUBSCRIPTION', resourceId: subscriptionId });
    }
  }

  toPlan(plan: SubscriptionPlan) {
    return {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      tier: plan.tier,
      priceBdt: plan.priceBdt,
      durationDays: plan.durationDays,
      features: plan.features,
      isActive: plan.isActive,
    };
  }

  toSubscription(sub: FarmerSubscription) {
    return {
      id: sub.id,
      plan: sub.plan ? { id: sub.plan.id, code: sub.plan.code, name: sub.plan.name } : { id: sub.planId },
      status: sub.status,
      source: sub.source,
      startsAt: sub.startsAt,
      expiresAt: sub.expiresAt,
      price: sub.priceSnapshot,
      durationDays: sub.durationDaysSnapshot,
      cancelledAt: sub.cancelledAt,
      createdAt: sub.createdAt,
    };
  }
}