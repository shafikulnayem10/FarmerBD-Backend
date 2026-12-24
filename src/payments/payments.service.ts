import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import {
  PaymentEventSource,
  PaymentMethod,
  PaymentPurpose,
  PaymentTransactionStatus,
  RefundStatus,
} from '../common/enums/payment.enums.js';
import { addMinutes } from '../common/utils/dhaka-time.js';
import { sameMoney } from '../common/utils/money.js';
import { paginate } from '../common/utils/pagination.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PaymentEvent } from './entities/payment-event.entity.js';
import { PaymentTransaction } from './entities/payment-transaction.entity.js';
import {
  type GatewayCustomer,
  type GatewayPaymentRecord,
  PAYMENT_GATEWAY,
  type PaymentGateway,
} from './gateway/payment-gateway.interface.js';
import { sanitizePaymentPayload } from './payload-sanitizer.js';
import type { PaymentPurposeHandler } from './payment-purpose-handler.js';

export const MIN_ONLINE_AMOUNT = 10;
export const MAX_ONLINE_AMOUNT = 500_000;
const REUSE_WINDOW_MINUTES = 15;
/** Longer than the gateway timeout: a younger attempt without a URL is still being created. */
const STARTING_WINDOW_MINUTES = 1;
const VALID_STATUSES = new Set(['VALID', 'VALIDATED']);

export interface InitiateInput {
  purpose: PaymentPurpose;
  checkoutGroupId?: string;
  farmerSubscriptionId?: string;
  userId: string;
  amount: number;
  productName: string;
  productCategory: string;
  numItems: number;
  customer: GatewayCustomer;
}

export interface InitiateResult {
  transactionId: string;
  tranId: string;
  status: PaymentTransactionStatus;
  gatewayUrl: string | null;
  failureReason: string | null;
  reused: boolean;
}

export function generateTranId(): string {
  return `FBD${Date.now().toString(36).toUpperCase()}${randomBytes(6).toString('hex').toUpperCase()}`;
}

/** True when a gateway record proves this exact payment (Stage 2 section 5.3 step 6d). */
export function isMatchingPayment(record: GatewayPaymentRecord, tx: Pick<PaymentTransaction, 'tranId' | 'amount' | 'currency'>) {
  return (
    VALID_STATUSES.has(record.status) &&
    record.tranId === tx.tranId &&
    record.amount !== null &&
    sameMoney(record.amount, tx.amount) &&
    record.currency === tx.currency
  );
}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly handlers = new Map<PaymentPurpose, PaymentPurposeHandler>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly notifications: NotificationsService,
    private readonly adminLogs: AdminLogsService,
    private readonly config: ConfigService,
  ) {}

  registerHandler(purpose: PaymentPurpose, handler: PaymentPurposeHandler) {
    this.handlers.set(purpose, handler);
  }

  private handler(purpose: PaymentPurpose): PaymentPurposeHandler {
    const handler = this.handlers.get(purpose);
    if (!handler) {
      throw new Error(`No payment handler registered for ${purpose}`);
    }
    return handler;
  }

  /** Online method buyers must choose; follows PAYMENT_PROVIDER (default stripe). */
  get onlineMethod(): PaymentMethod {
    return this.config.get<string>('PAYMENT_PROVIDER') === 'sslcommerz' ? PaymentMethod.SSLCOMMERZ : PaymentMethod.STRIPE;
  }

  get gatewayLabel(): string {
    return this.onlineMethod === PaymentMethod.STRIPE ? 'Stripe' : 'SSLCommerz merchant';
  }

  /**
   * The buyer came back without paying (Stripe cancel_url). Logged only: the
   * gateway session stays payable until it expires. Returns the result query.
   */
  async recordBrowserReturn(tranId: string): Promise<string | null> {
    const tx = await this.dataSource.getRepository(PaymentTransaction).findOne({ where: { tranId: tranId.slice(0, 40) } });
    const eventRepo = this.dataSource.getRepository(PaymentEvent);
    await eventRepo.save(
      eventRepo.create({
        source: PaymentEventSource.CANCEL,
        tranId: tranId.slice(0, 40),
        paymentTransactionId: tx?.id ?? null,
        payload: { tran_id: tranId.slice(0, 200) },
        processed: true,
        processingNote: tx ? 'BUYER_LEFT_GATEWAY_PAGE' : 'UNKNOWN_TRAN_ID',
      }),
    );
    if (!tx) return null;
    try {
      return await this.handler(tx.purpose).resultQuery(this.dataSource.manager, tx);
    } catch {
      return null;
    }
  }

  get frontendUrl() {
    return (this.config.get<string>('FRONTEND_URL') ?? 'http://localhost:3001').replace(/\/$/, '');
  }

  /**
   * Starts (or reuses) an online payment. Must be called AFTER the business
   * transaction committed: the transaction row is written first so a callback
   * always finds its tran_id, then the gateway is called outside any DB lock.
   */
  async initiate(input: InitiateInput): Promise<InitiateResult> {
    if (input.amount < MIN_ONLINE_AMOUNT || input.amount > MAX_ONLINE_AMOUNT) {
      throw new BadRequestException({
        message: `Online payment must be between ৳${MIN_ONLINE_AMOUNT} and ৳${MAX_ONLINE_AMOUNT}`,
        code: 'AMOUNT_OUT_OF_RANGE',
      });
    }
    const { tx, reused } = await this.claimAttempt(input);
    if (reused) {
      return this.toInitiateResult(tx, true);
    }
    const repo = this.dataSource.getRepository(PaymentTransaction);

    const result = await this.gateway.initSession({
      tranId: tx.tranId,
      amount: input.amount,
      currency: 'BDT',
      productName: input.productName,
      productCategory: input.productCategory,
      numItems: input.numItems,
      customer: input.customer,
      tag: input.purpose,
    });
    if (result.ok) {
      tx.sessionKey = result.sessionKey;
      tx.gatewayUrl = result.gatewayUrl;
      await repo.update(tx.id, { sessionKey: tx.sessionKey, gatewayUrl: tx.gatewayUrl });
    } else {
      // Only this attempt failed; the checkout group / subscription stays pending.
      tx.status = PaymentTransactionStatus.FAILED;
      tx.failureReason = `SESSION_FAILED: ${result.failureReason}`.slice(0, 255);
      await repo.update(
        { id: tx.id, status: PaymentTransactionStatus.INITIATED },
        { status: tx.status, failureReason: tx.failureReason },
      );
    }
    return this.toInitiateResult(tx, false);
  }

  /**
   * Returns the open attempt for this checkout or subscription, or writes a new
   * one. The advisory lock makes two "Pay" requests do this one after the other;
   * it is released at commit, before the gateway is called.
   */
  private claimAttempt(input: InitiateInput): Promise<{ tx: PaymentTransaction; reused: boolean }> {
    const target = input.checkoutGroupId
      ? { checkoutGroupId: input.checkoutGroupId }
      : { farmerSubscriptionId: input.farmerSubscriptionId };
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `payment:${input.checkoutGroupId ?? input.farmerSubscriptionId}`,
      ]);
      const recent = await manager.findOne(PaymentTransaction, {
        where: { ...target, status: PaymentTransactionStatus.INITIATED },
        order: { createdAt: 'DESC' },
      });
      if (recent && recent.createdAt > addMinutes(new Date(), -REUSE_WINDOW_MINUTES) && sameMoney(recent.amount, input.amount)) {
        if (recent.gatewayUrl) {
          return { tx: recent, reused: true };
        }
        if (recent.createdAt > addMinutes(new Date(), -STARTING_WINDOW_MINUTES)) {
          throw new ConflictException({
            message: 'This payment is already being started. Try again in a few seconds.',
            code: 'PAYMENT_STARTING',
          });
        }
      }
      const tx = await manager.save(
        manager.create(PaymentTransaction, {
          tranId: generateTranId(),
          purpose: input.purpose,
          checkoutGroupId: input.checkoutGroupId ?? null,
          farmerSubscriptionId: input.farmerSubscriptionId ?? null,
          userId: input.userId,
          amount: input.amount,
          currency: 'BDT',
          status: PaymentTransactionStatus.INITIATED,
          gateway: this.gateway.name,
        }),
      );
      return { tx, reused: false };
    });
  }

  private toInitiateResult(tx: PaymentTransaction, reused: boolean): InitiateResult {
    return {
      transactionId: tx.id,
      tranId: tx.tranId,
      status: tx.status,
      gatewayUrl: tx.status === PaymentTransactionStatus.INITIATED ? tx.gatewayUrl : null,
      failureReason: tx.failureReason,
      reused,
    };
  }

  /**
   * Single entry point for success / fail / cancel / IPN (Stage 2 section 5.3
   * step 6). Never trusts the posted status: success needs the server-side
   * Validation API; fail/cancel are cross-checked with the Query API.
   * Returns the query string for the frontend result page.
   */
  async processNotification(source: PaymentEventSource, body: unknown): Promise<{ resultQuery: string | null; note: string }> {
    const payload = sanitizePaymentPayload(body);
    const tranId = payload.tran_id ?? null;
    const eventRepo = this.dataSource.getRepository(PaymentEvent);
    const tx = tranId
      ? await this.dataSource.getRepository(PaymentTransaction).findOne({ where: { tranId } })
      : null;
    const event = await eventRepo.save(
      eventRepo.create({
        source,
        tranId: tranId?.slice(0, 40) ?? null,
        paymentTransactionId: tx?.id ?? null,
        payload,
        processed: false,
      }),
    );

    let note: string;
    if (!tx) {
      note = 'UNKNOWN_TRAN_ID';
    } else {
      note = await this.processForTransaction(tx, source, payload);
    }
    await eventRepo.update(event.id, { processed: true, processingNote: note.slice(0, 255) });

    let resultQuery: string | null = null;
    if (tx) {
      try {
        resultQuery = await this.handler(tx.purpose).resultQuery(this.dataSource.manager, tx);
      } catch (error) {
        this.logger.warn(`resultQuery failed for ${tx.tranId}: ${(error as Error).message}`);
      }
    }
    return { resultQuery, note };
  }

  private async processForTransaction(
    tx: PaymentTransaction,
    source: PaymentEventSource,
    payload: Record<string, string>,
  ): Promise<string> {
    const postedStatus = (payload.status ?? '').toUpperCase();
    const claimsSuccess =
      (source === PaymentEventSource.SUCCESS || source === PaymentEventSource.IPN) &&
      VALID_STATUSES.has(postedStatus) &&
      Boolean(payload.val_id);

    if (tx.status === PaymentTransactionStatus.SUCCESS) {
      return 'DUPLICATE_ALREADY_SUCCESS';
    }
    if (tx.failureReason === 'AMOUNT_MISMATCH') {
      return 'IGNORED_AMOUNT_MISMATCH_FINAL';
    }

    if (claimsSuccess) {
      const record = await this.gateway.validate(payload.val_id);
      if (!record) {
        return 'VALIDATION_UNAVAILABLE';
      }
      return this.applyGatewayRecord(tx.id, record, source);
    }

    // Fail / cancel / non-valid IPN. Terminal transactions are left alone.
    if (tx.status !== PaymentTransactionStatus.INITIATED) {
      return `DUPLICATE_ALREADY_${tx.status}`;
    }
    // A forged "fail" must not undo a real payment: ask the gateway first.
    const reconciled = await this.reconcile(tx);
    if (reconciled) {
      return `RECONCILED_${reconciled}`;
    }
    const newStatus =
      source === PaymentEventSource.CANCEL || postedStatus === 'CANCELLED'
        ? PaymentTransactionStatus.CANCELLED
        : PaymentTransactionStatus.FAILED;
    return this.markUnsuccessful(tx.id, newStatus, postedStatus || source);
  }

  /** Query API reconciliation. Returns a note when a valid payment was found and applied. */
  async reconcile(tx: PaymentTransaction): Promise<string | null> {
    const records = await this.gateway.queryByTranId(tx.tranId, tx.sessionKey);
    const valid = records.find((record) => isMatchingPayment(record, tx));
    if (!valid) {
      const wrongAmount = records.find(
        (record) => VALID_STATUSES.has(record.status) && record.tranId === tx.tranId,
      );
      if (wrongAmount) {
        return this.applyGatewayRecord(tx.id, wrongAmount, PaymentEventSource.QUERY);
      }
      return null;
    }
    return this.applyGatewayRecord(tx.id, valid, PaymentEventSource.QUERY);
  }

  private async markUnsuccessful(txId: string, status: PaymentTransactionStatus, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const tx = await manager.findOne(PaymentTransaction, { where: { id: txId }, lock: { mode: 'pessimistic_write' } });
      if (!tx || tx.status !== PaymentTransactionStatus.INITIATED) {
        return 'RACE_ALREADY_PROCESSED';
      }
      tx.status = status;
      tx.failureReason = reason.slice(0, 255);
      await manager.update(PaymentTransaction, tx.id, { status, failureReason: tx.failureReason });
      await this.handler(tx.purpose).onFailed(manager, tx);
      return `MARKED_${status}`;
    });
  }

  /** Applies a gateway-confirmed record inside one DB transaction with the row locked. */
  private async applyGatewayRecord(txId: string, record: GatewayPaymentRecord, source: PaymentEventSource): Promise<string> {
    return this.dataSource.transaction(async (manager) => {
      const tx = await manager.findOne(PaymentTransaction, { where: { id: txId }, lock: { mode: 'pessimistic_write' } });
      if (!tx) return 'TX_DISAPPEARED';
      if (tx.status === PaymentTransactionStatus.SUCCESS) return 'RACE_ALREADY_SUCCESS';
      if (tx.failureReason === 'AMOUNT_MISMATCH') return 'IGNORED_AMOUNT_MISMATCH_FINAL';

      if (!VALID_STATUSES.has(record.status) || record.tranId !== tx.tranId) {
        // Not a real payment for this tran_id (possibly forged callback): change nothing.
        return `VALIDATION_REJECTED_${record.status || 'EMPTY'}`;
      }
      if (!isMatchingPayment(record, tx)) {
        tx.status = PaymentTransactionStatus.FAILED;
        tx.failureReason = 'AMOUNT_MISMATCH';
        tx.requiresRefund = true;
        tx.refundStatus = RefundStatus.PENDING;
        tx.valId = record.valId;
        tx.validatedAmount = record.amount === null ? null : Number(record.amount);
        await manager.update(PaymentTransaction, tx.id, {
          status: tx.status,
          failureReason: tx.failureReason,
          requiresRefund: true,
          refundStatus: RefundStatus.PENDING,
          valId: tx.valId,
          validatedAmount: tx.validatedAmount,
          validatedAt: new Date(),
        });
        await this.handler(tx.purpose).onFailed(manager, tx);
        await this.notifications.notifyAdmins(manager, {
          type: NotificationType.PAYMENT_ATTENTION,
          title: 'Payment amount mismatch',
          message: `Payment ${tx.tranId}: gateway reported ${record.amount} ${record.currency ?? ''}, expected ${tx.amount} ${tx.currency}. Refund it from the ${this.gatewayLabel} dashboard.`,
          resourceType: 'PAYMENT',
          resourceId: tx.id,
        });
        return 'AMOUNT_MISMATCH';
      }

      const wasPending = tx.status === PaymentTransactionStatus.INITIATED;
      Object.assign(tx, {
        status: PaymentTransactionStatus.SUCCESS,
        valId: record.valId,
        bankTranId: record.bankTranId,
        cardType: record.cardType,
        riskLevel: record.riskLevel,
        validatedAmount: Number(record.amount),
        validatedAt: new Date(),
        failureReason: wasPending ? null : tx.failureReason,
      });

      if (record.riskLevel === 1) {
        tx.onHold = true;
        await this.saveSuccess(manager, tx);
        await this.notifications.notifyAdmins(manager, {
          type: NotificationType.PAYMENT_ATTENTION,
          title: 'Risky payment on hold',
          message: `Payment ${tx.tranId} (৳${tx.amount}) was flagged risky by the payment gateway. Review it, then release or refund.`,
          resourceType: 'PAYMENT',
          resourceId: tx.id,
        });
        return 'SUCCESS_ON_HOLD';
      }

      await this.saveSuccess(manager, tx);
      const outcome = await this.handler(tx.purpose).onSucceeded(manager, tx);
      if (!outcome.accepted) {
        await this.flagForRefund(manager, tx, outcome.note ?? 'Paid after expiry or cancellation');
        return 'SUCCESS_REFUND_REQUIRED';
      }
      return source === PaymentEventSource.QUERY ? 'SUCCESS_VIA_QUERY' : 'SUCCESS';
    });
  }

  private async saveSuccess(manager: EntityManager, tx: PaymentTransaction) {
    await manager.update(PaymentTransaction, tx.id, {
      status: tx.status,
      valId: tx.valId,
      bankTranId: tx.bankTranId,
      cardType: tx.cardType,
      riskLevel: tx.riskLevel,
      validatedAmount: tx.validatedAmount,
      validatedAt: tx.validatedAt,
      failureReason: tx.failureReason,
      onHold: tx.onHold,
    });
  }

  private async flagForRefund(manager: EntityManager, tx: PaymentTransaction, note: string) {
    tx.requiresRefund = true;
    tx.refundStatus = RefundStatus.PENDING;
    await manager.update(PaymentTransaction, tx.id, { requiresRefund: true, refundStatus: RefundStatus.PENDING });
    await this.notifications.notifyAdmins(manager, {
      type: NotificationType.PAYMENT_ATTENTION,
      title: 'Refund needed',
      message: `Payment ${tx.tranId} (৳${tx.amount}) succeeded but cannot be used: ${note}. Refund it from the ${this.gatewayLabel} dashboard.`,
      resourceType: 'PAYMENT',
      resourceId: tx.id,
    });
  }

  /** Expiry job / lazy expiry: called by the purpose owner when its deadline passed. */
  async expireOpenTransactions(manager: EntityManager, where: { checkoutGroupId?: string; farmerSubscriptionId?: string }) {
    await manager.update(
      PaymentTransaction,
      { ...where, status: PaymentTransactionStatus.INITIATED },
      { status: PaymentTransactionStatus.EXPIRED, failureReason: 'EXPIRED' },
    );
  }

  /**
   * Locks the open transaction rows. A payment callback locks its row first and
   * then the checkout group, so expiry must lock in the same order or the two
   * can deadlock.
   */
  async lockOpenTransactions(manager: EntityManager, where: { checkoutGroupId?: string; farmerSubscriptionId?: string }) {
    await manager.find(PaymentTransaction, {
      where: { ...where, status: PaymentTransactionStatus.INITIATED },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  /** Open (INITIATED) transactions of a target, for reconciliation before expiry. */
  async openTransactions(where: { checkoutGroupId?: string; farmerSubscriptionId?: string }) {
    return this.dataSource.getRepository(PaymentTransaction).find({
      where: { ...where, status: PaymentTransactionStatus.INITIATED },
    });
  }

  async hasOnHold(manager: EntityManager, where: { checkoutGroupId?: string; farmerSubscriptionId?: string }) {
    const count = await manager.count(PaymentTransaction, {
      where: { ...where, status: PaymentTransactionStatus.SUCCESS, onHold: true },
    });
    return count > 0;
  }

  // ---------------- Admin ----------------

  async adminList(filter: { page: number; limit: number; status?: PaymentTransactionStatus; purpose?: PaymentPurpose; attention?: boolean }) {
    const qb = this.dataSource
      .getRepository(PaymentTransaction)
      .createQueryBuilder('tx')
      .orderBy('tx.createdAt', 'DESC')
      .addOrderBy('tx.id', 'ASC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit);
    if (filter.status) qb.andWhere('tx.status = :status', { status: filter.status });
    if (filter.purpose) qb.andWhere('tx.purpose = :purpose', { purpose: filter.purpose });
    if (filter.attention) {
      qb.andWhere('(tx.onHold = true OR (tx.requiresRefund = true AND tx.refundStatus = :pending))', {
        pending: RefundStatus.PENDING,
      });
    }
    const [rows, total] = await qb.getManyAndCount();
    return paginate(rows.map((row) => this.toAdminView(row)), total, filter.page, filter.limit);
  }

  async adminDetail(id: string) {
    const tx = await this.dataSource.getRepository(PaymentTransaction).findOne({ where: { id } });
    if (!tx) throw new NotFoundException('Payment not found');
    const events = await this.dataSource.getRepository(PaymentEvent).find({
      where: { paymentTransactionId: id },
      order: { createdAt: 'ASC' },
    });
    return {
      ...this.toAdminView(tx),
      events: events.map((event) => ({
        id: event.id,
        source: event.source,
        payload: event.payload,
        processingNote: event.processingNote,
        createdAt: event.createdAt,
      })),
    };
  }

  /** Admin approves a risk-held payment: the purpose handler now applies it. */
  async releaseHold(adminId: string, id: string, note?: string) {
    return this.dataSource.transaction(async (manager) => {
      const tx = await this.lockForAdmin(manager, id);
      if (tx.status !== PaymentTransactionStatus.SUCCESS || !tx.onHold) {
        throw new ConflictException('Only a successful payment on hold can be released');
      }
      tx.onHold = false;
      await manager.update(PaymentTransaction, tx.id, { onHold: false });
      const outcome = await this.handler(tx.purpose).onSucceeded(manager, tx);
      if (!outcome.accepted) {
        await this.flagForRefund(manager, tx, outcome.note ?? 'No longer payable');
      }
      await this.adminLogs.log(manager, adminId, AdminAction.RELEASE_PAYMENT, 'PAYMENT', tx.id, note ?? null);
      return this.toAdminView(tx);
    });
  }

  /** Admin refuses a risk-held payment: cancel what it paid for and track a refund. */
  async rejectHold(adminId: string, id: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const tx = await this.lockForAdmin(manager, id);
      if (tx.status !== PaymentTransactionStatus.SUCCESS || !tx.onHold) {
        throw new ConflictException('Only a successful payment on hold can be rejected');
      }
      tx.onHold = false;
      tx.requiresRefund = true;
      tx.refundStatus = RefundStatus.PENDING;
      await manager.update(PaymentTransaction, tx.id, {
        onHold: false,
        requiresRefund: true,
        refundStatus: RefundStatus.PENDING,
        failureReason: `REJECTED_BY_ADMIN: ${reason}`.slice(0, 255),
      });
      await this.handler(tx.purpose).onExpired(manager, tx);
      await this.adminLogs.log(manager, adminId, AdminAction.MARK_REFUNDED, 'PAYMENT', tx.id, `hold rejected: ${reason}`);
      return this.toAdminView(tx);
    });
  }

  /**
   * Records that the admin refunded this payment in the payment gateway (Stripe / SSLCommerz) merchant
   * panel. The backend does NOT call any refund API (Stage 2 section 5.1).
   */
  async markRefunded(adminId: string, id: string, refundRefId: string) {
    return this.dataSource.transaction(async (manager) => {
      const tx = await this.lockForAdmin(manager, id);
      if (!tx.requiresRefund || tx.refundStatus !== RefundStatus.PENDING) {
        throw new ConflictException('This payment has no pending refund');
      }
      tx.refundStatus = RefundStatus.REFUNDED;
      tx.refundRefId = refundRefId;
      await manager.update(PaymentTransaction, tx.id, { refundStatus: RefundStatus.REFUNDED, refundRefId });
      await this.adminLogs.log(manager, adminId, AdminAction.MARK_REFUNDED, 'PAYMENT', tx.id, refundRefId);
      await this.notifications.notify(manager, {
        userId: tx.userId,
        type: NotificationType.REFUNDED,
        title: 'Refund processed',
        message: `Your payment ${tx.tranId} of ৳${tx.amount} was refunded (reference ${refundRefId}).`,
        resourceType: 'PAYMENT',
        resourceId: tx.id,
      });
      return this.toAdminView(tx);
    });
  }

  async findSuccessfulFor(manager: EntityManager, checkoutGroupIds: string[]) {
    if (checkoutGroupIds.length === 0) return [];
    return manager.find(PaymentTransaction, {
      where: { checkoutGroupId: In(checkoutGroupIds), status: PaymentTransactionStatus.SUCCESS },
    });
  }

  private async lockForAdmin(manager: EntityManager, id: string) {
    const tx = await manager.findOne(PaymentTransaction, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!tx) throw new NotFoundException('Payment not found');
    return tx;
  }

  toAdminView(tx: PaymentTransaction) {
    return {
      id: tx.id,
      tranId: tx.tranId,
      purpose: tx.purpose,
      checkoutGroupId: tx.checkoutGroupId,
      farmerSubscriptionId: tx.farmerSubscriptionId,
      userId: tx.userId,
      amount: tx.amount,
      currency: tx.currency,
      status: tx.status,
      gateway: tx.gateway,
      valId: tx.valId,
      bankTranId: tx.bankTranId,
      cardType: tx.cardType,
      riskLevel: tx.riskLevel,
      onHold: tx.onHold,
      validatedAmount: tx.validatedAmount,
      failureReason: tx.failureReason,
      requiresRefund: tx.requiresRefund,
      refundStatus: tx.refundStatus,
      refundRefId: tx.refundRefId,
      validatedAt: tx.validatedAt,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt,
    };
  }
}