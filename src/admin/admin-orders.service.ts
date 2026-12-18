import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { OrderPaymentStatus } from '../common/enums/payment.enums.js';
import { Role } from '../common/enums/role.enum.js';
import { paginate } from '../common/utils/pagination.js';
import { DeliveriesService } from '../deliveries/deliveries.service.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { Order } from '../orders/entities/order.entity.js';
import { toOrderResponse } from '../orders/order-response.js';
import { OrdersQueryService } from '../orders/orders-query.service.js';
import { AdminLogsService } from './admin-logs.service.js';
import { AdminOrdersQueryDto } from './dtos/admin-orders-query.dto.js';
import { AdminReasonDto } from './dtos/admin-reason.dto.js';
import { AssignTransporterDto } from './dtos/assign-transporter.dto.js';

@Injectable()
export class AdminOrdersService {
  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    private readonly dataSource: DataSource,
    private readonly deliveries: DeliveriesService,
    private readonly ordersQuery: OrdersQueryService,
    private readonly adminLogsService: AdminLogsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async getOrders(query: AdminOrdersQueryDto) {
    const fromDate = query.from ? new Date(query.from) : undefined;
    let toDate: Date | undefined;
    if (query.to) {
      toDate = new Date(query.to);
      toDate.setUTCHours(23, 59, 59, 999);
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('from cannot be later than to');
    }
    const where: FindOptionsWhere<Order> = {};
    if (query.status) where.status = query.status;
    if (query.farmerId) where.farmerId = query.farmerId;
    if (query.buyerId) where.buyerId = query.buyerId;
    if (query.district) where.shipDistrict = query.district;
    if (query.paymentStatus) where.paymentStatus = query.paymentStatus;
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
      orders.map((order) => ({ ...toOrderResponse(order, order.items, deliveries.get(order.id)), buyerId: order.buyerId })),
      total,
      query.page,
      query.limit,
    );
  }

  async getOrderById(adminId: string, orderId: string) {
    const order = await this.ordersQuery.getOrder(adminId, Role.ADMIN, orderId);
    const timeline = await this.ordersQuery.getTimeline(adminId, Role.ADMIN, orderId);
    return { ...order, timeline: timeline.events };
  }

  assignTransporter(adminId: string, orderId: string, dto: AssignTransporterDto) {
    return this.deliveries.adminAssign(adminId, orderId, dto.transporterId);
  }

  cancelOrder(adminId: string, orderId: string, dto: AdminReasonDto) {
    return this.deliveries.adminCancelOrder(adminId, orderId, dto.reason);
  }

  /**
   * Records a refund the admin made in the payment gateway dashboard for one
   * order (amount = that order's total). No money moves from this backend.
   */
  async markOrderRefunded(adminId: string, orderId: string, refundRef: string) {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, { where: { id: orderId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.paymentStatus !== OrderPaymentStatus.REFUND_PENDING) {
        throw new ConflictException(`Order payment is ${order.paymentStatus}, not REFUND_PENDING`);
      }
      const refundedAt = new Date();
      await manager.update(Order, order.id, { paymentStatus: OrderPaymentStatus.REFUNDED, refundRef, refundedAt });
      await this.adminLogsService.log(manager, adminId, AdminAction.MARK_REFUNDED, 'ORDER', order.id, refundRef);
      const [buyer] = await manager.query(`SELECT user_id FROM buyer_profiles WHERE id = $1`, [order.buyerId]);
      if (buyer) {
        await this.notificationsService.notify(manager, {
          userId: buyer.user_id,
          type: NotificationType.REFUNDED,
          title: 'Refund processed',
          message: `৳${order.totalAmount} for order ${order.orderNumber} was refunded (reference ${refundRef}).`,
          resourceType: 'ORDER',
          resourceId: order.id,
        });
      }
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        paymentStatus: OrderPaymentStatus.REFUNDED,
        refundAmount: order.totalAmount,
        refundRef,
        refundedAt,
      };
    });
  }
}
