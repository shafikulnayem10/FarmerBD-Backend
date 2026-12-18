import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { OrderStatus } from '../../common/enums/order-status.enum.js';
import { Role } from '../../common/enums/role.enum.js';
import { Users } from '../../users/entities/users.entity.js';
import { Order } from './order.entity.js';

/** Audit row for every order status change. actor_role NULL means the system. */
@Entity('order_status_history')
@Index('IDX_order_status_history_order_created', ['orderId', 'createdAt'])
export class OrderStatusHistory {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId!: string;

  @ManyToOne(() => Order, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order!: Relation<Order>;

  @Column({
    name: 'from_status',
    type: 'enum',
    enum: OrderStatus,
    enumName: 'orders_status_enum',
    nullable: true,
  })
  fromStatus!: OrderStatus | null;

  @Column({ name: 'to_status', type: 'enum', enum: OrderStatus, enumName: 'orders_status_enum' })
  toStatus!: OrderStatus;

  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId!: string | null;

  @ManyToOne(() => Users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_user_id' })
  actor!: Relation<Users> | null;

  @Column({
    name: 'actor_role',
    type: 'enum',
    enum: Role,
    enumName: 'users_role_enum',
    nullable: true,
  })
  actorRole!: Role | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
