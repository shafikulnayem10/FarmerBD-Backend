import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { OrderPaymentStatus, PaymentMethod } from '../common/enums/payment.enums.js';
import { Role } from '../common/enums/role.enum.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ProductsService } from '../products/products.service.js';
import { OrderItem } from './entities/order-item.entity.js';
import { OrderStatusHistory } from './entities/order-status-history.entity.js';
import { Order } from './entities/order.entity.js';
import { type ActorKind, canTransition, STOCK_HOLDING_STATUSES } from './order-transitions.js';

export interface Actor {
  kind: ActorKind;
  userId: string | null;
}

export const SYSTEM_ACTOR: Actor = { kind: 'SYSTEM', userId: null };

export interface TransitionOptions {
  reason?: string | null;
  /** Skip the order notifications (the caller sends a combined one). */
  silent?: boolean;
}

const ROLE_BY_ACTOR: Record<ActorKind, Role | null> = {
  SYSTEM: null,
  BUYER: Role.BUYER,
  FARMER: Role.FARMER,
  ADMIN: Role.ADMIN,
  TRANSPORTER: Role.TRANSPORTER,
};

const STATUS_TEXT: Record<OrderStatus, string> = {
  PAYMENT_PENDING: 'is waiting for payment',
  PENDING: 'was placed',
  ACCEPTED: 'was accepted by the farmer',
  REJECTED: 'was rejected by the farmer',
  PREPARING: 'is being prepared',
  READY_FOR_PICKUP: 'is ready for pickup',
  IN_TRANSIT: 'is on the way',
  DELIVERED: 'was delivered',
  COMPLETED: 'is completed',
  CANCELLED: 'was cancelled',
};

/**
 * The only place that changes `orders.status` (Stage 2 section 6). Callers lock
 * the order row first (lockOrder) inside their transaction; this service checks
 * the transition table, writes history and timestamps, gives stock back on
 * cancel/reject, flags refunds for paid orders and notifies both parties.
 */
@Injectable()
export class OrderLifecycleService {
  constructor(
    private readonly productsService: ProductsService,
    private readonly notifications: NotificationsService,
  ) {}

  async lockOrder(manager: EntityManager, orderId: string): Promise<Order> {
    const order = await manager.findOne(Order, {
      where: { id: orderId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  async transition(
    manager: EntityManager,
    order: Order,
    to: OrderStatus,
    actor: Actor,
    options: TransitionOptions = {},
  ): Promise<Order> {
    const from = order.status;
    if (!canTransition(from, to, actor.kind)) {
      throw new ConflictException({
        message: `Order ${order.orderNumber} cannot move from ${from} to ${to}`,
        code: 'INVALID_ORDER_TRANSITION',
        from,
        to,
      });
    }
    const now = new Date();
    const changes: Partial<Order> = { status: to };

    if (to === OrderStatus.CANCELLED || to === OrderStatus.REJECTED) {
      if (to === OrderStatus.REJECTED) changes.rejectionReason = options.reason ?? null;
      else changes.cancellationReason = options.reason ?? null;
      if (STOCK_HOLDING_STATUSES.includes(from)) {
        await this.restoreOrderStock(manager, order, actor.userId);
      }
      if (order.paymentStatus === OrderPaymentStatus.PAID) {
        changes.paymentStatus = OrderPaymentStatus.REFUND_PENDING;
      } else if (order.paymentStatus === OrderPaymentStatus.PENDING) {
        changes.paymentStatus = OrderPaymentStatus.FAILED;
      }
    }
    if (to === OrderStatus.DELIVERED) {
      changes.deliveredAt = now;
      if (order.paymentMethod === PaymentMethod.CASH_ON_DELIVERY && order.paymentStatus === OrderPaymentStatus.UNPAID) {
        // The transporter collected the cash at the door.
        changes.paymentStatus = OrderPaymentStatus.PAID;
        changes.paidAt = now;
      }
    }
    if (to === OrderStatus.COMPLETED) {
      changes.completedAt = now;
    }

    await manager.update(Order, order.id, changes);
    Object.assign(order, changes);
    await manager.insert(OrderStatusHistory, {
      orderId: order.id,
      fromStatus: from,
      toStatus: to,
      actorUserId: actor.userId,
      actorRole: ROLE_BY_ACTOR[actor.kind],
      reason: options.reason ?? null,
    });

    if (!options.silent) {
      await this.notifyParties(manager, order, to, actor);
    }
    if (changes.paymentStatus === OrderPaymentStatus.REFUND_PENDING) {
      await this.notifications.notifyAdmins(manager, {
        type: NotificationType.REFUND_PENDING,
        title: 'Refund needed',
        message: `Paid order ${order.orderNumber} was ${to.toLowerCase()}. Refund ৳${order.totalAmount} from the payment gateway dashboard (Stripe or SSLCommerz), then mark it refunded.`,
        resourceType: 'ORDER',
        resourceId: order.id,
      });
    }
    return order;
  }

  /** First history row when an order is created. */
  async recordCreated(manager: EntityManager, order: Order, actor: Actor) {
    await manager.insert(OrderStatusHistory, {
      orderId: order.id,
      fromStatus: null,
      toStatus: order.status,
      actorUserId: actor.userId,
      actorRole: ROLE_BY_ACTOR[actor.kind],
      reason: null,
    });
  }

  async timeline(manager: EntityManager, orderId: string) {
    const rows = await manager.find(OrderStatusHistory, {
      where: { orderId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return rows.map((row) => ({
      fromStatus: row.fromStatus,
      toStatus: row.toStatus,
      actorRole: row.actorRole ?? 'SYSTEM',
      reason: row.reason,
      at: row.createdAt,
    }));
  }

  private async restoreOrderStock(manager: EntityManager, order: Order, userId: string | null) {
    const items = await manager.find(OrderItem, { where: { orderId: order.id } });
    await this.productsService.restoreStock(
      manager,
      items.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      userId,
      { type: 'ORDER', id: order.id },
    );
  }

  private async notifyParties(manager: EntityManager, order: Order, to: OrderStatus, actor: Actor) {
    const [row] = await manager.query(
      `SELECT b.user_id AS "buyerUserId", f.user_id AS "farmerUserId"
         FROM orders o
         JOIN buyer_profiles b ON b.id = o.buyer_id
         JOIN farmer_profiles f ON f.id = o.farmer_id
        WHERE o.id = $1`,
      [order.id],
    );
    if (!row) return;
    const type =
      to === OrderStatus.CANCELLED || to === OrderStatus.REJECTED
        ? NotificationType.ORDER_CANCELLED
        : NotificationType.ORDER_STATUS;
    const message = `Order ${order.orderNumber} ${STATUS_TEXT[to]}.`;
    const recipients: string[] = [];
    if (actor.kind !== 'BUYER') recipients.push(row.buyerUserId);
    if (actor.kind !== 'FARMER') recipients.push(row.farmerUserId);
    for (const userId of recipients) {
      await this.notifications.notify(manager, {
        userId,
        type,
        title: `Order ${to.replace(/_/g, ' ').toLowerCase()}`,
        message,
        resourceType: 'ORDER',
        resourceId: order.id,
      });
    }
  }
}
