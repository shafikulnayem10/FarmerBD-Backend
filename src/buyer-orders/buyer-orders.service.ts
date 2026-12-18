import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { BuyersService } from '../buyers/buyers.service.js';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { paginate } from '../common/utils/pagination.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderLifecycleService } from '../orders/order-lifecycle.service.js';
import { toOrderResponse } from '../orders/order-response.js';
import { OrdersQueryService } from '../orders/orders-query.service.js';
import { BuyerOrdersQueryDto } from './dtos/buyer-orders-query.dto.js';
import { CancelOrderDto } from './dtos/cancel-order.dto.js';

@Injectable()
export class BuyerOrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly dataSource: DataSource,
    private readonly buyersService: BuyersService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly ordersQuery: OrdersQueryService,
  ) {}

  async getMyOrders(userId: string, query: BuyerOrdersQueryDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const fromDate = query.from ? new Date(query.from) : undefined;
    let toDate: Date | undefined;
    if (query.to) {
      toDate = new Date(query.to);
      toDate.setUTCHours(23, 59, 59, 999);
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from cannot be later than to');
    }
    const where: FindOptionsWhere<Order> = { buyerId: profile.id };
    if (query.status) where.status = query.status;
    if (fromDate && toDate) where.createdAt = Between(fromDate, toDate);
    else if (fromDate) where.createdAt = MoreThanOrEqual(fromDate);
    else if (toDate) where.createdAt = LessThanOrEqual(toDate);

    const [orders, total] = await this.orderRepo.findAndCount({
      where,
      relations: { items: true, farmer: true },
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    const deliveries = await this.ordersQuery.latestDeliveries(orders.map((order) => order.id));
    return paginate(
      orders.map((order) => toOrderResponse(order, order.items, deliveries.get(order.id))),
      total,
      query.page,
      query.limit,
    );
  }

  /** Buyer may cancel only while PENDING; a paid order becomes REFUND_PENDING. */
  async cancelOrder(userId: string, orderId: string, dto: CancelOrderDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      const order = await this.lifecycle.lockOrder(manager, orderId);
      if (order.buyerId !== profile.id) {
        throw new NotFoundException('Order not found');
      }
      const saved = await this.lifecycle.transition(manager, order, OrderStatus.CANCELLED, { kind: 'BUYER', userId }, { reason: dto.reason });
      return this.toOrderSummary(saved);
    });
  }

  async confirmDelivery(userId: string, orderId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      const order = await this.lifecycle.lockOrder(manager, orderId);
      if (order.buyerId !== profile.id) {
        throw new NotFoundException('Order not found');
      }
      const saved = await this.lifecycle.transition(manager, order, OrderStatus.COMPLETED, { kind: 'BUYER', userId });
      return this.toOrderSummary(saved);
    });
  }

  private toOrderSummary(order: Order) {
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      cancellationReason: order.cancellationReason,
      completedAt: order.completedAt,
    };
  }
}
