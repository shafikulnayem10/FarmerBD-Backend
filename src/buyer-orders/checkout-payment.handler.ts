import { Injectable, OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { CheckoutPaymentStatus, OrderPaymentStatus, PaymentPurpose } from '../common/enums/payment.enums.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { CheckoutGroup } from '../orders/entities/checkout-group.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderLifecycleService, SYSTEM_ACTOR } from '../orders/order-lifecycle.service.js';
import type { PaymentTransaction } from '../payments/entities/payment-transaction.entity.js';
import type { PaymentPurposeHandler, SuccessOutcome } from '../payments/payment-purpose-handler.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CheckoutService } from './checkout.service.js';

/** Applies checkout payments to the checkout group and its orders. */
@Injectable()
export class CheckoutPaymentHandler implements PaymentPurposeHandler, OnModuleInit {
  constructor(
    private readonly payments: PaymentsService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly checkout: CheckoutService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    this.payments.registerHandler(PaymentPurpose.ORDER_CHECKOUT, this);
  }

  private async lockGroup(manager: EntityManager, tx: PaymentTransaction) {
    if (!tx.checkoutGroupId) return null;
    return manager.findOne(CheckoutGroup, { where: { id: tx.checkoutGroupId }, lock: { mode: 'pessimistic_write' } });
  }

  async onSucceeded(manager: EntityManager, tx: PaymentTransaction): Promise<SuccessOutcome> {
    const group = await this.lockGroup(manager, tx);
    if (!group) return { accepted: false, note: 'checkout not found' };
    if (group.paymentStatus === CheckoutPaymentStatus.PAID) {
      return { accepted: false, note: `checkout ${group.groupNumber} was already paid by another transaction` };
    }
    if (group.paymentStatus !== CheckoutPaymentStatus.PENDING) {
      // Stock was already released when the checkout expired (Stage 2 section 5.4).
      return { accepted: false, note: `checkout ${group.groupNumber} is ${group.paymentStatus}` };
    }
    const orders = await manager.find(Order, { where: { checkoutGroupId: group.id }, order: { id: 'ASC' } });
    if (orders.some((order) => order.status !== OrderStatus.PAYMENT_PENDING)) {
      return { accepted: false, note: `checkout ${group.groupNumber} orders are no longer waiting for payment` };
    }

    const now = new Date();
    await manager.update(CheckoutGroup, group.id, { paymentStatus: CheckoutPaymentStatus.PAID, paidAt: now });
    for (const order of orders) {
      const locked = await this.lifecycle.lockOrder(manager, order.id);
      await manager.update(Order, locked.id, { paymentStatus: OrderPaymentStatus.PAID, paidAt: now });
      locked.paymentStatus = OrderPaymentStatus.PAID;
      locked.paidAt = now;
      await this.lifecycle.transition(manager, locked, OrderStatus.PENDING, SYSTEM_ACTOR, { silent: true });
      const [farmer] = await manager.query(`SELECT user_id FROM farmer_profiles WHERE id = $1`, [locked.farmerId]);
      if (farmer) await this.checkout.notifyFarmerOfNewOrder(manager, farmer.user_id, locked);
    }
    await this.notifications.notify(manager, {
      userId: tx.userId,
      type: NotificationType.PAYMENT_SUCCESS,
      title: 'Payment received',
      message: `We received ৳${tx.amount} for checkout ${group.groupNumber}. Your orders were sent to the farmers.`,
      resourceType: 'CHECKOUT_GROUP',
      resourceId: group.id,
    });
    return { accepted: true };
  }

  /** A failed or cancelled attempt: the group stays PENDING so the buyer can retry. */
  async onFailed(manager: EntityManager, tx: PaymentTransaction) {
    const group = tx.checkoutGroupId
      ? await manager.findOne(CheckoutGroup, { where: { id: tx.checkoutGroupId } })
      : null;
    if (group?.paymentStatus === CheckoutPaymentStatus.PENDING) {
      await this.notifications.notify(manager, {
        userId: tx.userId,
        type: NotificationType.PAYMENT_FAILED,
        title: 'Payment not completed',
        message: `Payment for checkout ${group.groupNumber} did not go through. You can try again before ${group.expiresAt?.toISOString() ?? 'it expires'}.`,
        resourceType: 'CHECKOUT_GROUP',
        resourceId: group.id,
      });
    }
  }

  /** Admin rejected a held payment: cancel the unpaid checkout and release stock. */
  async onExpired(manager: EntityManager, tx: PaymentTransaction) {
    const group = await this.lockGroup(manager, tx);
    if (group?.paymentStatus === CheckoutPaymentStatus.PENDING) {
      await this.checkout.cancelUnpaidGroup(manager, group, CheckoutPaymentStatus.FAILED, 'PAYMENT_REJECTED');
    }
  }

  async resultQuery(manager: EntityManager, tx: PaymentTransaction) {
    const group = tx.checkoutGroupId
      ? await manager.findOne(CheckoutGroup, { where: { id: tx.checkoutGroupId }, select: { id: true, groupNumber: true } })
      : null;
    return group ? `group=${encodeURIComponent(group.groupNumber)}` : 'status=unknown';
  }
}
