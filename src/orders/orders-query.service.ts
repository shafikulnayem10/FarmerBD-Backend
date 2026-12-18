import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { Role } from '../common/enums/role.enum.js';
import { Delivery } from '../deliveries/entities/delivery.entity.js';
import { Order } from './entities/order.entity.js';
import { type DeliverySummary, toOrderResponse } from './order-response.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';

/** Read side for orders shared by buyer, farmer and admin endpoints. */
@Injectable()
export class OrdersQueryService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly lifecycle: OrderLifecycleService,
  ) {}

  /** Loads an order the caller may see; others get 404 (never 403, to not leak ids). */
  async findAccessible(userId: string, role: Role, orderId: string, manager?: EntityManager) {
    const m = manager ?? this.dataSource.manager;
    const order = await m.findOne(Order, {
      where: { id: orderId },
      relations: { items: true, farmer: true, buyer: true },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    let allowed = role === Role.ADMIN;
    if (role === Role.BUYER) allowed = order.buyer.userId === userId;
    if (role === Role.FARMER) allowed = order.farmer.userId === userId;
    if (role === Role.TRANSPORTER) {
      const [row] = await m.query(
        `SELECT 1 FROM deliveries d JOIN transporter_profiles t ON t.id = d.transporter_id
          WHERE d.order_id = $1 AND t.user_id = $2 LIMIT 1`,
        [orderId, userId],
      );
      allowed = Boolean(row);
    }
    if (!allowed) {
      throw new NotFoundException('Order not found');
    }
    return order;
  }

  async getOrder(userId: string, role: Role, orderId: string) {
    const order = await this.findAccessible(userId, role, orderId);
    const deliveries = await this.latestDeliveries([order.id]);
    return toOrderResponse(order, order.items, deliveries.get(order.id), { redactContact: role === Role.FARMER });
  }

  async getTimeline(userId: string, role: Role, orderId: string) {
    const order = await this.findAccessible(userId, role, orderId);
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      events: await this.lifecycle.timeline(this.dataSource.manager, order.id),
    };
  }

  /** Most recent delivery per order (for list/detail responses). */
  async latestDeliveries(orderIds: string[]): Promise<Map<string, DeliverySummary>> {
    const result = new Map<string, DeliverySummary>();
    if (orderIds.length === 0) return result;
    const rows = await this.dataSource.getRepository(Delivery).find({
      where: { orderId: In(orderIds) },
      relations: { transporter: { user: true } },
      order: { assignedAt: 'DESC' },
    });
    for (const row of rows) {
      if (result.has(row.orderId)) continue;
      result.set(row.orderId, {
        id: row.id,
        status: row.status,
        transporterName: row.transporter?.user?.fullName ?? null,
        vehicleType: row.transporter?.vehicleType ?? null,
        assignedAt: row.assignedAt,
        pickedUpAt: row.pickedUpAt,
        deliveredAt: row.deliveredAt,
        failureReason: row.failureReason,
      });
    }
    return result;
  }
}
