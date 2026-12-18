import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual, Not, Repository } from 'typeorm';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { paginate } from '../common/utils/pagination.js';
import { FarmersService } from '../farmers/farmers.service.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderLifecycleService } from '../orders/order-lifecycle.service.js';
import { toOrderResponse } from '../orders/order-response.js';
import { OrdersQueryService } from '../orders/orders-query.service.js';
import { FarmerOrdersQueryDto } from './dtos/farmer-orders-query.dto.js';
import { RejectOrderDto } from './dtos/reject-order.dto.js';
import { UpdateOrderStatusDto } from './dtos/update-order-status.dto.js';

@Injectable()
export class FarmerOrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly farmersService: FarmersService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly ordersQuery: OrdersQueryService,
    private readonly dataSource: DataSource,
  ) {}

  async getMyOrders(userId: string, query: FarmerOrdersQueryDto) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const fromDate = query.from ? new Date(query.from) : undefined;
    let toDate: Date | undefined;
    if (query.to) {
      toDate = new Date(query.to);
      toDate.setUTCHours(23, 59, 59, 999);
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from cannot be later than to');
    }
    // Unpaid online orders are not the farmer's business until payment succeeds.
    const where: FindOptionsWhere<Order> = {
      farmerId: profile.id,
      status:
        query.status && query.status !== OrderStatus.PAYMENT_PENDING
          ? query.status
          : Not(OrderStatus.PAYMENT_PENDING),
    };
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
      orders.map((order) => toOrderResponse(order, order.items, deliveries.get(order.id), { redactContact: true })),
      total,
      query.page,
      query.limit,
    );
  }

  acceptOrder(userId: string, orderId: string) {
    return this.move(userId, orderId, OrderStatus.ACCEPTED);
  }

  rejectOrder(userId: string, orderId: string, dto: RejectOrderDto) {
    return this.move(userId, orderId, OrderStatus.REJECTED, dto.reason);
  }

  updateStatus(userId: string, orderId: string, dto: UpdateOrderStatusDto) {
    return this.move(userId, orderId, dto.status);
  }

  private async move(userId: string, orderId: string, to: OrderStatus, reason?: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      const order = await this.lifecycle.lockOrder(manager, orderId);
      if (order.farmerId !== profile.id || order.status === OrderStatus.PAYMENT_PENDING) {
        throw new NotFoundException('Order not found');
      }
      const saved = await this.lifecycle.transition(manager, order, to, { kind: 'FARMER', userId }, { reason });
      return {
        id: saved.id,
        orderNumber: saved.orderNumber,
        status: saved.status,
        paymentStatus: saved.paymentStatus,
        rejectionReason: saved.rejectionReason,
        updatedAt: new Date(),
      };
    });
  }
}
