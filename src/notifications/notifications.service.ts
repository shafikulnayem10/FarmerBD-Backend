import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { Role } from '../common/enums/role.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { paginate } from '../common/utils/pagination.js';
import { Users } from '../users/entities/users.entity.js';
import { Notification } from './entities/notification.entity.js';

export interface NewNotification {
  userId: string;
  type: string;
  title: string;
  message: string;
  resourceType?: string;
  resourceId?: string;
}

@Injectable()
export class NotificationsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** The manager is passed in so the notification commits with the change it reports. */
  async notify(manager: EntityManager, data: NewNotification) {
    await manager.insert(Notification, {
      userId: data.userId,
      type: data.type,
      title: data.title.slice(0, 150),
      message: data.message,
      resourceType: data.resourceType ?? null,
      resourceId: data.resourceId ?? null,
    });
  }

  /** One notification per ACTIVE admin (payment problems, declined deliveries, reports). */
  async notifyAdmins(manager: EntityManager, data: Omit<NewNotification, 'userId'>) {
    const admins = await manager.find(Users, {
      where: { role: Role.ADMIN, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    for (const admin of admins) {
      await this.notify(manager, { ...data, userId: admin.id });
    }
  }

  async list(userId: string, page: number, limit: number, unreadOnly: boolean) {
    const where = unreadOnly ? { userId, isRead: false } : { userId };
    const repo = this.dataSource.getRepository(Notification);
    const [rows, total] = await repo.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return paginate(
      rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        message: row.message,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        isRead: row.isRead,
        createdAt: row.createdAt,
      })),
      total,
      page,
      limit,
    );
  }

  async unreadCount(userId: string) {
    const count = await this.dataSource.getRepository(Notification).count({ where: { userId, isRead: false } });
    return { unread: count };
  }

  async markRead(userId: string, id: string) {
    const result = await this.dataSource
      .getRepository(Notification)
      .update({ id, userId }, { isRead: true });
    if (!result.affected) {
      throw new NotFoundException('Notification not found');
    }
    return { id, isRead: true };
  }

  async markAllRead(userId: string) {
    const result = await this.dataSource
      .getRepository(Notification)
      .update({ userId, isRead: false }, { isRead: true });
    return { updated: result.affected ?? 0 };
  }
}
