import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { AdminLogsService } from '../admin/admin-logs.service.js';
import { Availability } from '../common/enums/availability.enum.js';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { DeliveryStatus } from '../common/enums/delivery-status.enum.js';
import { OrderStatus } from '../common/enums/order-status.enum.js';
import { Role } from '../common/enums/role.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { roundMoney } from '../common/utils/money.js';
import { paginate } from '../common/utils/pagination.js';
import { FarmerProfile } from '../farmers/entities/farmer-profile.entity.js';
import { NotificationType } from '../notifications/notification-types.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrderLifecycleService } from '../orders/order-lifecycle.service.js';
import { TransporterProfile } from '../transporters/entities/transporter-profile.entity.js';
import { Delivery } from './entities/delivery.entity.js';

export const ACTIVE_DELIVERY_STATUSES = [DeliveryStatus.ASSIGNED, DeliveryStatus.PICKED_UP, DeliveryStatus.IN_TRANSIT];

const D = DeliveryStatus;
/** Stage 2 section 6.2 delivery transitions made by the assigned transporter. */
const TRANSPORTER_MOVES: Record<string, DeliveryStatus[]> = {
  [D.ASSIGNED]: [D.PICKED_UP],
  [D.PICKED_UP]: [D.IN_TRANSIT, D.DELIVERED, D.FAILED],
  [D.IN_TRANSIT]: [D.DELIVERED, D.FAILED],
};

export function canTransporterMove(from: DeliveryStatus, to: DeliveryStatus) {
  return (TRANSPORTER_MOVES[from] ?? []).includes(to);
}

@Injectable()
export class DeliveriesService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly lifecycle: OrderLifecycleService,
    private readonly notifications: NotificationsService,
    private readonly adminLogs: AdminLogsService,
  ) {}

  // ---------- assignment ----------

  /** Admin assigns or re-assigns a READY_FOR_PICKUP order (lock order, then delivery). */
  async adminAssign(adminId: string, orderId: string, transporterId: string) {
    return this.dataSource.transaction(async (manager) => {
      // Same lock order as transporter actions: delivery row, then order row.
      const active = await manager.findOne(Delivery, {
        where: { orderId, status: In(ACTIVE_DELIVERY_STATUSES) },
        lock: { mode: 'pessimistic_write' },
      });
      const order = await this.lifecycle.lockOrder(manager, orderId);
      if (order.status !== OrderStatus.READY_FOR_PICKUP) {
        throw new ConflictException(`Only a READY_FOR_PICKUP order can be assigned. Current status: ${order.status}`);
      }
      const transporter = await manager.findOne(TransporterProfile, { where: { id: transporterId }, relations: { user: true } });
      if (!transporter) throw new NotFoundException('Transporter not found');
      if (transporter.verificationStatus !== VerificationStatus.VERIFIED || transporter.user.status !== UserStatus.ACTIVE) {
        throw new ConflictException('Only a verified, active transporter can be assigned');
      }
      let previous: Delivery | null = null;
      if (active) {
        if (active.status !== DeliveryStatus.ASSIGNED) {
          throw new ConflictException(`The delivery is already ${active.status} and can't be reassigned`);
        }
        if (active.transporterId === transporter.id) {
          throw new ConflictException('The order is already assigned to this transporter');
        }
        await manager.update(Delivery, active.id, {
          status: DeliveryStatus.FAILED,
          failureReason: 'Reassigned by admin',
        });
        previous = active;
      }
      const delivery = await this.createDelivery(manager, order, transporter.id, adminId);
      await this.adminLogs.log(
        manager,
        adminId,
        AdminAction.ASSIGN_TRANSPORTER,
        'ORDER',
        order.id,
        previous ? `Reassigned from transporter ${previous.transporterId} to ${transporter.id}` : `Assigned to transporter ${transporter.id}`,
      );
      await this.notifications.notify(manager, {
        userId: transporter.userId,
        type: NotificationType.DELIVERY_ASSIGNED,
        title: 'New delivery job assigned',
        message: `Order ${order.orderNumber} from ${delivery.pickupDistrict} to ${delivery.dropDistrict} was assigned to you. Fare ৳${delivery.fareAmount}.`,
        resourceType: 'DELIVERY',
        resourceId: delivery.id,
      });
      if (previous) await this.notifyTransporterRemoved(manager, previous, order);
      return this.toDeliveryResponse(delivery, false);
    });
  }

  /** Transporter claims an available job; a concurrent second claim gets 409. */
  async claim(userId: string, orderId: string) {
    const transporter = await this.ownProfile(userId);
    if (transporter.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new ForbiddenException({ message: 'Your transporter profile is not verified yet', code: 'TRANSPORTER_NOT_VERIFIED' });
    }
    if (transporter.availability !== Availability.AVAILABLE) {
      throw new ConflictException({ message: 'Set yourself AVAILABLE before claiming jobs', code: 'TRANSPORTER_UNAVAILABLE' });
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        const order = await this.lifecycle.lockOrder(manager, orderId);
        if (order.status !== OrderStatus.READY_FOR_PICKUP) {
          throw new ConflictException({ message: 'This job is no longer available', code: 'JOB_NOT_AVAILABLE' });
        }
        const pickup = order.pickupDistrict ?? (await this.farmerDistrict(manager, order.farmerId));
        if (!pickup || !this.serves(transporter, pickup)) {
          throw new ConflictException({ message: 'This pickup district is outside your service area', code: 'OUTSIDE_SERVICE_AREA' });
        }
        const active = await manager.count(Delivery, { where: { orderId: order.id, status: In(ACTIVE_DELIVERY_STATUSES) } });
        if (active > 0) {
          throw new ConflictException({ message: 'This job was already taken', code: 'JOB_ALREADY_TAKEN' });
        }
        const delivery = await this.createDelivery(manager, order, transporter.id, null);
        await this.notifications.notifyAdmins(manager, {
          type: NotificationType.DELIVERY_ASSIGNED,
          title: 'Job claimed',
          message: `Order ${order.orderNumber} was claimed by a transporter.`,
          resourceType: 'DELIVERY',
          resourceId: delivery.id,
        });
        return this.toDeliveryResponse(delivery, true, await this.contactInfo(manager, order));
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException({ message: 'This job was already taken', code: 'JOB_ALREADY_TAKEN' });
      }
      throw error;
    }
  }

  /** The fare is the order's delivery-fee snapshot: buyer fee = transporter earning. */
  private async createDelivery(manager: EntityManager, order: Order, transporterId: string, assignedBy: string | null) {
    const pickupDistrict = order.pickupDistrict ?? (await this.farmerDistrict(manager, order.farmerId));
    if (!pickupDistrict) {
      throw new ConflictException('The farmer has no district for pickup');
    }
    return manager.save(
      manager.create(Delivery, {
        orderId: order.id,
        transporterId,
        status: DeliveryStatus.ASSIGNED,
        pickupDistrict,
        dropDistrict: order.shipDistrict,
        distanceKm: order.deliveryDistanceKm ?? 0,
        fuelPriceSnapshot: order.deliveryFuelPrice ?? 0,
        fareAmount: order.deliveryFee,
        assignedBy,
        assignedAt: new Date(),
      }),
    );
  }

  // ---------- transporter actions ----------

  async updateStatus(userId: string, deliveryId: string, to: DeliveryStatus, reason?: string) {
    const transporter = await this.ownProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      // Lock order: delivery row first, then order row (Stage 2 section 6.2).
      const delivery = await this.lockOwnDelivery(manager, deliveryId, transporter.id);
      if (!canTransporterMove(delivery.status, to)) {
        throw new ConflictException({
          message: `Delivery cannot move from ${delivery.status} to ${to}`,
          code: 'INVALID_DELIVERY_TRANSITION',
        });
      }
      if (to === DeliveryStatus.FAILED && !reason) {
        throw new BadRequestException('reason is required when a delivery fails');
      }
      const order = await this.lifecycle.lockOrder(manager, delivery.orderId);
      const actor = { kind: 'TRANSPORTER' as const, userId };
      const now = new Date();
      const changes: Partial<Delivery> = { status: to };

      if (to === DeliveryStatus.PICKED_UP) {
        changes.pickedUpAt = now;
        await this.lifecycle.transition(manager, order, OrderStatus.IN_TRANSIT, actor);
      } else if (to === DeliveryStatus.IN_TRANSIT) {
        changes.inTransitAt = now;
      } else if (to === DeliveryStatus.DELIVERED) {
        changes.deliveredAt = now;
        await this.lifecycle.transition(manager, order, OrderStatus.DELIVERED, actor);
      } else if (to === DeliveryStatus.FAILED) {
        changes.failureReason = reason ?? null;
        await this.lifecycle.transition(manager, order, OrderStatus.READY_FOR_PICKUP, actor, { reason });
        await this.notifications.notifyAdmins(manager, {
          type: NotificationType.DELIVERY_STATUS,
          title: 'Delivery failed',
          message: `Delivery of order ${order.orderNumber} failed: ${reason}. Re-assign or cancel it.`,
          resourceType: 'ORDER',
          resourceId: order.id,
        });
      }
      await manager.update(Delivery, delivery.id, changes);
      Object.assign(delivery, changes);
      const active = ACTIVE_DELIVERY_STATUSES.includes(delivery.status);
      return this.toDeliveryResponse(delivery, active, active ? await this.contactInfo(manager, order) : undefined);
    });
  }

  /** Transporter declines before pickup: order unchanged, job available again, admins told. */
  async decline(userId: string, deliveryId: string, reason?: string) {
    const transporter = await this.ownProfile(userId);
    return this.dataSource.transaction(async (manager) => {
      const delivery = await this.lockOwnDelivery(manager, deliveryId, transporter.id);
      if (delivery.status !== DeliveryStatus.ASSIGNED) {
        throw new ConflictException('Only an ASSIGNED delivery can be declined, before pickup');
      }
      await manager.update(Delivery, delivery.id, {
        status: DeliveryStatus.FAILED,
        declinedReason: reason ?? null,
        failureReason: 'DECLINED',
      });
      delivery.status = DeliveryStatus.FAILED;
      const order = await manager.findOneByOrFail(Order, { id: delivery.orderId });
      await this.notifications.notifyAdmins(manager, {
        type: NotificationType.DELIVERY_DECLINED,
        title: 'Delivery declined',
        message: `The transporter declined order ${order.orderNumber}${reason ? `: ${reason}` : ''}. It is available again.`,
        resourceType: 'ORDER',
        resourceId: order.id,
      });
      return this.toDeliveryResponse(delivery, false);
    });
  }

  /** Admin cancels an ASSIGNED delivery (no order change). */
  async adminCancel(adminId: string, deliveryId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const delivery = await manager.findOne(Delivery, { where: { id: deliveryId }, lock: { mode: 'pessimistic_write' } });
      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.status !== DeliveryStatus.ASSIGNED) {
        throw new ConflictException('Only an ASSIGNED delivery can be cancelled by an admin');
      }
      await manager.update(Delivery, delivery.id, { status: DeliveryStatus.FAILED, failureReason: `Cancelled by admin: ${reason}` });
      delivery.status = DeliveryStatus.FAILED;
      const order = await manager.findOneByOrFail(Order, { id: delivery.orderId });
      await this.adminLogs.log(manager, adminId, AdminAction.ASSIGN_TRANSPORTER, 'DELIVERY', delivery.id, `cancelled: ${reason}`);
      await this.notifyTransporterRemoved(manager, delivery, order);
      return this.toDeliveryResponse(delivery, false);
    });
  }

  /**
   * Admin cancels an order (Stage 2 section 6.1). Locks the active delivery
   * first, then the order; a picked-up order cannot be cancelled.
   */
  async adminCancelOrder(adminId: string, orderId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const active = await manager.findOne(Delivery, {
        where: { orderId, status: In(ACTIVE_DELIVERY_STATUSES) },
        lock: { mode: 'pessimistic_write' },
      });
      const order = await this.lifecycle.lockOrder(manager, orderId);
      // A job claimed or assigned while we waited for the order lock is missing from the read above.
      const current = await manager.findOne(Delivery, {
        where: { orderId, status: In(ACTIVE_DELIVERY_STATUSES) },
        select: { id: true },
      });
      if (current && current.id !== active?.id) {
        // Locking it now would reverse the delivery-then-order lock sequence, so ask for a retry.
        throw new ConflictException({
          message: 'A transporter was just put on this order. Please try cancelling again.',
          code: 'DELIVERY_CHANGED',
        });
      }
      if (active && active.status !== DeliveryStatus.ASSIGNED) {
        throw new ConflictException(`The delivery is already ${active.status}, so the order can't be cancelled`);
      }
      await this.lifecycle.transition(manager, order, OrderStatus.CANCELLED, { kind: 'ADMIN', userId: adminId }, { reason });
      if (active) {
        await manager.update(Delivery, active.id, { status: DeliveryStatus.FAILED, failureReason: `Order cancelled by admin: ${reason}` });
        await this.notifyTransporterRemoved(manager, active, order);
      }
      await this.adminLogs.log(manager, adminId, AdminAction.CANCEL_ORDER, 'ORDER', order.id, reason);
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        cancellationReason: order.cancellationReason,
      };
    });
  }

  // ---------- reads ----------

  /** Jobs in the transporter's districts: no buyer phone or address, only area, distance, fare, items. */
  async availableJobs(userId: string, page: number, limit: number) {
    const transporter = await this.ownProfile(userId);
    const districts = [...new Set([transporter.baseDistrict, ...(transporter.serviceDistricts ?? [])])];
    const qb = this.dataSource
      .getRepository(Order)
      .createQueryBuilder('o')
      .innerJoin('o.farmer', 'f')
      .where('o.status = :ready', { ready: OrderStatus.READY_FOR_PICKUP })
      .andWhere('COALESCE(o.pickupDistrict, f.district) IN (:...districts)', { districts })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT'))`,
      )
      .select(['o.id', 'o.orderNumber', 'o.pickupDistrict', 'o.shipDistrict', 'o.shipUpazila', 'o.deliveryFee', 'o.deliveryDistanceKm', 'o.updatedAt'])
      .addSelect(['f.id', 'f.district', 'f.upazila'])
      .orderBy('o.updatedAt', 'ASC')
      .addOrderBy('o.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit);
    const [orders, total] = await qb.getManyAndCount();
    const items = orders.length
      ? await this.dataSource.getRepository(OrderItem).find({ where: { orderId: In(orders.map((o) => o.id)) } })
      : [];
    return paginate(
      orders.map((order) => {
        const own = items.filter((item) => item.orderId === order.id);
        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          pickup: { district: order.pickupDistrict ?? order.farmer?.district ?? null, upazila: order.farmer?.upazila ?? null },
          drop: { district: order.shipDistrict, upazila: order.shipUpazila },
          distanceKm: order.deliveryDistanceKm,
          fare: order.deliveryFee,
          itemSummary: own.map((item) => `${item.productName} ${item.quantity} ${item.unit}`).join(', '),
          itemCount: own.length,
          readySince: order.updatedAt,
        };
      }),
      total,
      page,
      limit,
    );
  }

  async myDeliveries(userId: string, page: number, limit: number, status?: DeliveryStatus) {
    const transporter = await this.ownProfile(userId);
    const [rows, total] = await this.dataSource.getRepository(Delivery).findAndCount({
      where: { transporterId: transporter.id, ...(status ? { status } : {}) },
      relations: { order: true },
      order: { assignedAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const data = [];
    for (const row of rows) {
      const active = ACTIVE_DELIVERY_STATUSES.includes(row.status);
      data.push(this.toDeliveryResponse(row, active, active ? await this.contactInfo(this.dataSource.manager, row.order) : undefined));
    }
    return paginate(data, total, page, limit);
  }

  /** Admin delivery-management list: every delivery row (incl. declined/failed history), newest first. No contact details. */
  async adminList(query: { page: number; limit: number; status?: DeliveryStatus; transporterId?: string; orderId?: string }) {
    const [rows, total] = await this.dataSource.getRepository(Delivery).findAndCount({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.transporterId ? { transporterId: query.transporterId } : {}),
        ...(query.orderId ? { orderId: query.orderId } : {}),
      },
      relations: { order: true, transporter: { user: true } },
      order: { assignedAt: 'DESC', id: 'ASC' },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return paginate(
      rows.map((row) => this.toDeliveryResponse(row, false)),
      total,
      query.page,
      query.limit,
    );
  }

  async getDelivery(userId: string, role: Role, deliveryId: string) {
    const delivery = await this.dataSource.getRepository(Delivery).findOne({
      where: { id: deliveryId },
      relations: { order: true, transporter: { user: true } },
    });
    if (!delivery) throw new NotFoundException('Delivery not found');
    if (role === Role.TRANSPORTER) {
      const transporter = await this.ownProfile(userId);
      // Another transporter's delivery is a 404, not a 403.
      if (delivery.transporterId !== transporter.id) throw new NotFoundException('Delivery not found');
    }
    const showContact = role === Role.ADMIN || ACTIVE_DELIVERY_STATUSES.includes(delivery.status);
    return this.toDeliveryResponse(delivery, showContact, showContact ? await this.contactInfo(this.dataSource.manager, delivery.order) : undefined);
  }

  /** Earnings = fares of delivered jobs (the platform takes no cut). */
  async earnings(userId: string, from?: string, to?: string) {
    const transporter = await this.ownProfile(userId);
    const params: unknown[] = [transporter.id];
    let range = '';
    if (from) {
      params.push(from);
      range += ` AND d.delivered_at >= ($${params.length}::date AT TIME ZONE 'Asia/Dhaka')`;
    }
    if (to) {
      params.push(to);
      range += ` AND d.delivered_at < (($${params.length}::date + 1) AT TIME ZONE 'Asia/Dhaka')`;
    }
    const [totals] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS deliveries, COALESCE(SUM(d.fare_amount), 0) AS earnings,
              COALESCE(SUM(d.distance_km), 0) AS "distanceKm"
         FROM deliveries d WHERE d.transporter_id = $1 AND d.status = 'DELIVERED'${range}`,
      params,
    );
    const monthly = await this.dataSource.query(
      `SELECT to_char(date_trunc('month', d.delivered_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM') AS month,
              COUNT(*)::int AS deliveries, SUM(d.fare_amount) AS earnings
         FROM deliveries d WHERE d.transporter_id = $1 AND d.status = 'DELIVERED'${range}
        GROUP BY 1 ORDER BY 1 DESC LIMIT 24`,
      params,
    );
    return {
      deliveries: Number(totals.deliveries),
      earnings: roundMoney(Number(totals.earnings)),
      distanceKm: roundMoney(Number(totals.distanceKm)),
      monthly: monthly.map((row: { month: string; deliveries: number; earnings: string }) => ({
        month: row.month,
        deliveries: Number(row.deliveries),
        earnings: roundMoney(Number(row.earnings)),
      })),
      note: 'Earnings are the delivery fees buyers paid for your delivered jobs. FarmerBD takes no commission.',
    };
  }

  // ---------- helpers ----------

  async ownProfile(userId: string) {
    const profile = await this.dataSource.getRepository(TransporterProfile).findOne({ where: { userId } });
    if (!profile) {
      throw new NotFoundException({ message: 'Create your transporter profile first', code: 'TRANSPORTER_PROFILE_MISSING' });
    }
    return profile;
  }

  private serves(transporter: TransporterProfile, district: string) {
    return transporter.baseDistrict === district || (transporter.serviceDistricts ?? []).includes(district);
  }

  private async farmerDistrict(manager: EntityManager, farmerId: string) {
    const farmer = await manager.findOne(FarmerProfile, { where: { id: farmerId }, select: { id: true, district: true } });
    return farmer?.district ?? null;
  }

  private async lockOwnDelivery(manager: EntityManager, deliveryId: string, transporterId: string) {
    const delivery = await manager.findOne(Delivery, { where: { id: deliveryId }, lock: { mode: 'pessimistic_write' } });
    if (!delivery || delivery.transporterId !== transporterId) {
      throw new NotFoundException('Delivery not found');
    }
    return delivery;
  }

  /** Phone numbers and street addresses, shown only for the transporter's active jobs. */
  private async contactInfo(manager: EntityManager, order: Order) {
    const [farmer] = await manager.query(
      `SELECT f.farm_name AS "farmName", f.district, f.upazila, f.address_line AS "addressLine", u.full_name AS "name", u.phone
         FROM farmer_profiles f JOIN users u ON u.id = f.user_id WHERE f.id = $1`,
      [order.farmerId],
    );
    return {
      pickup: farmer ?? null,
      drop: {
        name: order.shipRecipientName,
        phone: order.shipPhone,
        district: order.shipDistrict,
        upazila: order.shipUpazila,
        addressLine: order.shipAddressLine,
      },
      cashToCollect: order.paymentMethod === 'CASH_ON_DELIVERY' && order.paymentStatus === 'UNPAID' ? order.totalAmount : 0,
    };
  }

  private async notifyTransporterRemoved(manager: EntityManager, delivery: Delivery, order: Order) {
    const transporter = await manager.findOne(TransporterProfile, { where: { id: delivery.transporterId } });
    if (!transporter) return;
    await this.notifications.notify(manager, {
      userId: transporter.userId,
      type: NotificationType.DELIVERY_STATUS,
      title: 'Delivery job cancelled',
      message: `Order ${order.orderNumber} is no longer assigned to you.`,
      resourceType: 'DELIVERY',
      resourceId: delivery.id,
    });
  }

  toDeliveryResponse(delivery: Delivery, includeContact: boolean, contact?: unknown) {
    return {
      id: delivery.id,
      orderId: delivery.orderId,
      orderNumber: delivery.order?.orderNumber,
      transporterId: delivery.transporterId,
      transporterName: delivery.transporter?.user?.fullName ?? undefined,
      status: delivery.status,
      pickupDistrict: delivery.pickupDistrict,
      dropDistrict: delivery.dropDistrict,
      distanceKm: delivery.distanceKm,
      fareAmount: delivery.fareAmount,
      assignedBy: delivery.assignedBy ? 'ADMIN' : 'CLAIM',
      failureReason: delivery.failureReason,
      declinedReason: delivery.declinedReason,
      assignedAt: delivery.assignedAt,
      pickedUpAt: delivery.pickedUpAt,
      inTransitAt: delivery.inTransitAt,
      deliveredAt: delivery.deliveredAt,
      contact: includeContact ? (contact ?? null) : null,
    };
  }
}