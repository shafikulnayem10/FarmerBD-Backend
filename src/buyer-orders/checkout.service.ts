import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { DeliveryAddress } from '../buyers/entities/delivery-address.entity.js';
import { BuyersService } from '../buyers/buyers.service.js';
import { CartItem } from '../cart/entities/cart-item.entity.js';
import { Cart } from '../cart/entities/cart.entity.js';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import {
  CheckoutPaymentStatus,
  OrderPaymentStatus,
  PaymentMethod,
  PaymentPurpose,
  PaymentTransactionStatus,
} from '../common/enums/payment.enums.js';
import { addMinutes } from '../common/utils/dhaka-time.js';
import { roundMoney } from '../common/utils/money.js';
import { paginate } from '../common/utils/pagination.js';
import { FarmerProfile } from '../farmers/entities/farmer-profile.entity.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { CheckoutGroup } from '../orders/entities/checkout-group.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderLifecycleService, SYSTEM_ACTOR } from '../orders/order-lifecycle.service.js';
import { nextCheckoutGroupNumber, nextOrderNumber } from '../orders/order-numbers.js';
import { toOrderResponse } from '../orders/order-response.js';
import { PaymentTransaction } from '../payments/entities/payment-transaction.entity.js';
import { MAX_ONLINE_AMOUNT, MIN_ONLINE_AMOUNT, PaymentsService } from '../payments/payments.service.js';
import { PricingService } from '../pricing/pricing.service.js';
import type { StockItem } from '../products/interfaces/stock-item.interface.js';
import { ProductsService } from '../products/products.service.js';
import { Users } from '../users/entities/users.entity.js';
import { BuyNowDto, CheckoutDto } from './dtos/checkout.dto.js';

interface CheckoutSource {
  kind: 'CART' | 'BUY_NOW';
  items: StockItem[];
  /** Only these rows are removed from the cart after the order is written. */
  cartItemIds?: string[];
}

/**
 * One checkout = one checkout group = at most one payment (Stage 2 section 5).
 * Stock reservation, per-farmer fee quotes, group, orders, items and history
 * are written in ONE DB transaction; the gateway is called after commit.
 */
@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly buyersService: BuyersService,
    private readonly productsService: ProductsService,
    private readonly pricing: PricingService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  async checkoutCart(userId: string, dto: CheckoutDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.checkout(userId, profile.id, dto, async (manager) => {
      // Lock the cart before reading it. A second checkout of the same cart waits
      // here and then finds it empty, so one cart cannot become two orders.
      const cart = await manager.findOne(Cart, {
        where: { buyerId: profile.id },
        lock: { mode: 'pessimistic_write' },
      });
      const cartItems = cart
        ? await manager.find(CartItem, { where: { cartId: cart.id }, order: { createdAt: 'ASC' } })
        : [];
      if (!cart || cartItems.length === 0) {
        throw new BadRequestException('Cart is empty');
      }
      return {
        kind: 'CART',
        cartItemIds: cartItems.map((item) => item.id),
        items: cartItems.map((item) => ({ productId: item.productId, quantity: item.quantity })),
      };
    });
  }

  async buyNow(userId: string, dto: BuyNowDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.checkout(userId, profile.id, dto, async () => ({
      kind: 'BUY_NOW',
      items: [{ productId: dto.productId, quantity: dto.quantity }],
    }));
  }

  private async checkout(
    userId: string,
    buyerId: string,
    dto: CheckoutDto,
    loadSource: (manager: EntityManager) => Promise<CheckoutSource>,
  ) {
    const method = dto.paymentMethod ?? PaymentMethod.CASH_ON_DELIVERY;
    const online = method !== PaymentMethod.CASH_ON_DELIVERY;
    if (online && method !== this.payments.onlineMethod) {
      throw new BadRequestException({
        message: `Online payment uses ${this.payments.onlineMethod}; ${method} is not available`,
        code: 'PAYMENT_METHOD_UNAVAILABLE',
      });
    }
    const expiryMinutes = Number(this.config.get('PAYMENT_EXPIRY_MINUTES') ?? 30);

    const created = await this.dataSource.transaction(async (manager) => {
      const address = await manager.findOne(DeliveryAddress, { where: { id: dto.addressId, buyerId } });
      if (!address) {
        throw new NotFoundException('Address not found');
      }
      const source = await loadSource(manager);
      const group = manager.create(CheckoutGroup, {
        groupNumber: await nextCheckoutGroupNumber(manager),
        buyerId,
        paymentMethod: method,
        paymentStatus: online ? CheckoutPaymentStatus.PENDING : CheckoutPaymentStatus.UNPAID,
        itemsTotal: 0,
        deliveryTotal: 0,
        grandTotal: 0,
        currency: 'BDT',
        expiresAt: online ? addMinutes(new Date(), expiryMinutes) : null,
        paidAt: null,
      });
      // Group id is needed for the stock reference, so save it first (totals updated below).
      await manager.save(group);

      const products = await this.productsService.reserveStock(manager, source.items, userId, {
        type: 'CHECKOUT_GROUP',
        id: group.id,
      });
      const farmerIds = [...new Set([...products.values()].map((product) => product.farmerId))].sort();
      const farmers = await manager.find(FarmerProfile, { where: { id: In(farmerIds) } });

      const orders: Order[] = [];
      const itemsByOrder = new Map<string, OrderItem[]>();
      let itemsTotal = 0;
      let deliveryTotal = 0;
      const quantities = new Map<string, number>();
      for (const item of source.items) {
        quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      }

      for (const farmerId of farmerIds) {
        const farmer = farmers.find((f) => f.id === farmerId);
        if (!farmer) {
          throw new ConflictException('Farmer not found');
        }
        // Same function as the cart; failure is a 409 with a reason, never a guessed fee.
        const quote = await this.pricing.quoteDeliveryFee(manager, farmer.district, address.district);
        const lines = [...products.values()]
          .filter((product) => product.farmerId === farmerId)
          .map((product) => {
            const quantity = quantities.get(product.id)!;
            return { product, quantity, lineTotal: roundMoney(product.pricePerUnit * quantity) };
          });
        const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.lineTotal, 0));
        itemsTotal = roundMoney(itemsTotal + subtotal);
        deliveryTotal = roundMoney(deliveryTotal + quote.fee);

        const order = await manager.save(
          manager.create(Order, {
            orderNumber: await nextOrderNumber(manager),
            checkoutGroupId: group.id,
            buyerId,
            farmerId,
            status: online ? OrderStatus.PAYMENT_PENDING : OrderStatus.PENDING,
            subtotal,
            deliveryFee: quote.fee,
            deliveryDistanceKm: quote.distanceKm,
            deliveryFuelPrice: quote.fuelPrice,
            pickupDistrict: quote.fromDistrict,
            totalAmount: roundMoney(subtotal + quote.fee),
            paymentMethod: method,
            paymentStatus: online ? OrderPaymentStatus.PENDING : OrderPaymentStatus.UNPAID,
            shipRecipientName: address.recipientName,
            shipPhone: address.phone,
            shipDivision: address.division,
            shipDistrict: address.district,
            shipUpazila: address.upazila,
            shipAddressLine: address.addressLine,
            note: dto.note ?? null,
          }),
        );
        const items = await manager.save(
          lines.map((line) =>
            manager.create(OrderItem, {
              orderId: order.id,
              productId: line.product.id,
              productName: line.product.name,
              unit: line.product.unit,
              unitPrice: line.product.pricePerUnit,
              quantity: line.quantity,
              lineTotal: line.lineTotal,
            }),
          ),
        );
        await this.lifecycle.recordCreated(manager, order, { kind: 'BUYER', userId });
        order.farmer = farmer;
        orders.push(order);
        itemsByOrder.set(order.id, items);
        if (!online) {
          await this.notifyFarmerOfNewOrder(manager, farmer.userId, order);
        }
      }

      const grandTotal = roundMoney(itemsTotal + deliveryTotal);
      if (online && (grandTotal < MIN_ONLINE_AMOUNT || grandTotal > MAX_ONLINE_AMOUNT)) {
        throw new BadRequestException({
          message: `Online payment must be between ৳${MIN_ONLINE_AMOUNT} and ৳${MAX_ONLINE_AMOUNT}. Use cash on delivery or change the cart.`,
          code: 'AMOUNT_OUT_OF_RANGE',
        });
      }
      Object.assign(group, { itemsTotal, deliveryTotal, grandTotal });
      await manager.update(CheckoutGroup, group.id, { itemsTotal, deliveryTotal, grandTotal });

      if (source.kind === 'CART' && source.cartItemIds) {
        // Delete what was ordered, not whatever is in the cart now.
        await manager.delete(CartItem, { id: In(source.cartItemIds) });
      }
      return { group, orders, itemsByOrder, address };
    });

    let payment = null;
    if (online) {
      payment = await this.startPayment(userId, created.group, created.address);
    }
    return {
      checkoutGroup: this.toGroupResponse(created.group),
      orders: created.orders.map((order) => toOrderResponse(order, created.itemsByOrder.get(order.id) ?? [])),
      payment,
    };
  }

  /** POST /checkout-groups/:id/pay — retry or resume an online payment. */
  async pay(userId: string, groupId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    await this.expireIfDue(groupId);
    const group = await this.dataSource.getRepository(CheckoutGroup).findOne({ where: { id: groupId, buyerId: profile.id } });
    if (!group) {
      throw new NotFoundException('Checkout not found');
    }
    if (group.paymentMethod === PaymentMethod.CASH_ON_DELIVERY) {
      throw new ConflictException('This checkout is cash on delivery');
    }
    if (group.paymentStatus !== CheckoutPaymentStatus.PENDING) {
      throw new ConflictException({
        message: `This checkout is ${group.paymentStatus.toLowerCase()} and cannot be paid`,
        code: 'CHECKOUT_NOT_PAYABLE',
      });
    }
    if (await this.payments.hasOnHold(this.dataSource.manager, { checkoutGroupId: group.id })) {
      throw new ConflictException({ message: 'A payment for this checkout is under review', code: 'PAYMENT_ON_HOLD' });
    }
    // Still PENDING past its deadline: the gateway could not say whether it was paid, so no second payment yet.
    if (group.expiresAt && group.expiresAt <= new Date()) {
      throw new ServiceUnavailableException({
        message: 'The earlier payment could not be checked yet. Please try again shortly.',
        code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
      });
    }
    const [order] = await this.dataSource.getRepository(Order).find({ where: { checkoutGroupId: group.id }, take: 1 });
    const address = order
      ? { addressLine: order.shipAddressLine, district: order.shipDistrict }
      : { addressLine: '', district: '' };
    return this.startPayment(userId, group, address);
  }

  private async startPayment(userId: string, group: CheckoutGroup, address: { addressLine: string; district: string }) {
    const user = await this.dataSource.getRepository(Users).findOneByOrFail({ id: userId });
    const orderCount = await this.dataSource.getRepository(Order).count({ where: { checkoutGroupId: group.id } });
    const result = await this.payments.initiate({
      purpose: PaymentPurpose.ORDER_CHECKOUT,
      checkoutGroupId: group.id,
      userId,
      amount: group.grandTotal,
      productName: `FarmerBD order ${group.groupNumber}`,
      productCategory: 'Agricultural produce',
      numItems: orderCount,
      customer: {
        name: user.fullName,
        email: user.email,
        phone: user.phone,
        address: address.addressLine,
        city: address.district,
      },
    });
    return {
      tranId: result.tranId,
      status: result.status,
      gatewayUrl: result.gatewayUrl,
      failureReason: result.failureReason,
      reused: result.reused,
      expiresAt: group.expiresAt,
    };
  }

  async getGroup(userId: string, groupId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    await this.expireIfDue(groupId);
    const group = await this.dataSource.getRepository(CheckoutGroup).findOne({ where: { id: groupId, buyerId: profile.id } });
    if (!group) {
      throw new NotFoundException('Checkout not found');
    }
    const orders = await this.dataSource.getRepository(Order).find({
      where: { checkoutGroupId: group.id },
      relations: { items: true, farmer: true },
      order: { createdAt: 'ASC' },
    });
    const latest = await this.dataSource.getRepository(PaymentTransaction).findOne({
      where: { checkoutGroupId: group.id },
      order: { createdAt: 'DESC' },
    });
    return {
      checkoutGroup: this.toGroupResponse(group),
      orders: orders.map((order) => toOrderResponse(order, order.items)),
      payment: latest
        ? {
            tranId: latest.tranId,
            status: latest.status,
            onHold: latest.onHold,
            gatewayUrl: latest.status === PaymentTransactionStatus.INITIATED ? latest.gatewayUrl : null,
            failureReason: latest.failureReason,
            requiresRefund: latest.requiresRefund,
            refundStatus: latest.refundStatus,
          }
        : null,
    };
  }

  async listGroups(userId: string, page: number, limit: number) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const [groups, total] = await this.dataSource.getRepository(CheckoutGroup).findAndCount({
      where: { buyerId: profile.id },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return paginate(groups.map((group) => this.toGroupResponse(group)), total, page, limit);
  }

  /** Lazy expiry: reading or paying an overdue group expires it immediately. */
  async expireIfDue(groupId: string) {
    const group = await this.dataSource.getRepository(CheckoutGroup).findOne({ where: { id: groupId } });
    if (
      group &&
      group.paymentStatus === CheckoutPaymentStatus.PENDING &&
      group.expiresAt &&
      group.expiresAt <= new Date()
    ) {
      await this.expireGroup(group.id);
    }
  }

  /**
   * Expires one overdue online checkout (Stage 2 section 5.4): reconcile first
   * with the Query API; if no valid payment, cancel its orders, give stock
   * back and expire open transactions. Payments on hold are skipped.
   */
  async expireGroup(groupId: string): Promise<'EXPIRED' | 'PAID' | 'SKIPPED'> {
    const open = await this.payments.openTransactions({ checkoutGroupId: groupId });
    let unverified = false;
    for (const tx of open) {
      try {
        await this.payments.reconcile(tx);
      } catch (error) {
        if (!(error instanceof ServiceUnavailableException)) throw error;
        // "Could not ask" is not "not paid": keep the checkout and try again on a later run.
        unverified = true;
        this.logger.warn(`Expiry of checkout ${groupId} postponed: ${error.message}`);
      }
    }
    return this.dataSource.transaction(async (manager) => {
      // Same lock order as a payment callback: transaction rows first, then the group.
      await this.payments.lockOpenTransactions(manager, { checkoutGroupId: groupId });
      const group = await manager.findOne(CheckoutGroup, { where: { id: groupId }, lock: { mode: 'pessimistic_write' } });
      if (!group || group.paymentStatus !== CheckoutPaymentStatus.PENDING) {
        return group?.paymentStatus === CheckoutPaymentStatus.PAID ? 'PAID' : 'SKIPPED';
      }
      if (!group.expiresAt || group.expiresAt > new Date() || unverified) return 'SKIPPED';
      if (await this.payments.hasOnHold(manager, { checkoutGroupId: group.id })) return 'SKIPPED';
      await this.cancelUnpaidGroup(manager, group, CheckoutPaymentStatus.EXPIRED, 'PAYMENT_EXPIRED');
      return 'EXPIRED';
    });
  }

  /** Shared by expiry and admin hold rejection. Caller holds the group lock. */
  async cancelUnpaidGroup(
    manager: EntityManager,
    group: CheckoutGroup,
    status: CheckoutPaymentStatus.EXPIRED | CheckoutPaymentStatus.FAILED,
    reason: string,
  ) {
    await manager.update(CheckoutGroup, group.id, { paymentStatus: status });
    group.paymentStatus = status;
    const orderIds = (await manager.find(Order, { where: { checkoutGroupId: group.id }, select: { id: true }, order: { id: 'ASC' } })).map((o) => o.id);
    for (const orderId of orderIds) {
      const order = await this.lifecycle.lockOrder(manager, orderId);
      if (order.status === OrderStatus.PAYMENT_PENDING) {
        await this.lifecycle.transition(manager, order, OrderStatus.CANCELLED, SYSTEM_ACTOR, { reason, silent: true });
      }
    }
    await this.payments.expireOpenTransactions(manager, { checkoutGroupId: group.id });
    const buyer = await manager.query(`SELECT user_id FROM buyer_profiles WHERE id = $1`, [group.buyerId]);
    if (buyer[0]) {
      await this.notifications.notify(manager, {
        userId: buyer[0].user_id,
        type: NotificationType.PAYMENT_FAILED,
        title: 'Checkout cancelled',
        message: `Checkout ${group.groupNumber} was cancelled because payment was not completed in time. Reserved stock was released.`,
        resourceType: 'CHECKOUT_GROUP',
        resourceId: group.id,
      });
    }
  }

  async notifyFarmerOfNewOrder(manager: EntityManager, farmerUserId: string, order: Order) {
    await this.notifications.notify(manager, {
      userId: farmerUserId,
      type: NotificationType.ORDER_PLACED,
      title: 'New order',
      message: `New order ${order.orderNumber}: ৳${order.subtotal} of produce${order.paymentMethod !== PaymentMethod.CASH_ON_DELIVERY ? ' (paid online)' : ' (cash on delivery)'}.`,
      resourceType: 'ORDER',
      resourceId: order.id,
    });
  }

  toGroupResponse(group: CheckoutGroup) {
    return {
      id: group.id,
      groupNumber: group.groupNumber,
      paymentMethod: group.paymentMethod,
      paymentStatus: group.paymentStatus,
      itemsTotal: group.itemsTotal,
      deliveryTotal: group.deliveryTotal,
      grandTotal: group.grandTotal,
      currency: group.currency,
      expiresAt: group.expiresAt,
      paidAt: group.paidAt,
      createdAt: group.createdAt,
    };
  }
}