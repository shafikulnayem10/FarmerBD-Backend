import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { SubscriptionSource, SubscriptionStatus } from '../../common/enums/subscription.enums.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';
import { FarmerProfile } from '../../farmers/entities/farmer-profile.entity.js';
import { Users } from '../../users/entities/users.entity.js';
import { SubscriptionPlan } from './subscription-plan.entity.js';

@Entity('farmer_subscriptions')
@Index('UQ_farmer_subscriptions_one_pending', ['farmerId'], {
  unique: true,
  where: `"status" = 'PENDING_PAYMENT'`,
})
@Index('IDX_farmer_subscriptions_farmer_status_expires', ['farmerId', 'status', 'expiresAt'])
@Index('IDX_farmer_subscriptions_status_expires', ['status', 'expiresAt'])
export class FarmerSubscription {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'farmer_id', type: 'uuid' })
  farmerId!: string;

  @ManyToOne(() => FarmerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'farmer_id' })
  farmer!: Relation<FarmerProfile>;

  @Column({ name: 'plan_id', type: 'uuid' })
  planId!: string;

  @ManyToOne(() => SubscriptionPlan, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'plan_id' })
  plan!: Relation<SubscriptionPlan>;

  @Column({ type: 'enum', enum: SubscriptionStatus })
  status!: SubscriptionStatus;

  @Column({ name: 'starts_at', type: 'timestamptz', nullable: true })
  startsAt!: Date | null;

  /** NULL until the payment is validated. Access is decided by these dates, not status. */
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({
    name: 'price_snapshot',
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: numericTransformer,
  })
  priceSnapshot!: number;

  @Column({ name: 'duration_days_snapshot', type: 'int' })
  durationDaysSnapshot!: number;

  @Column({ type: 'enum', enum: SubscriptionSource })
  source!: SubscriptionSource;

  @Column({ name: 'granted_by', type: 'uuid', nullable: true })
  grantedBy!: string | null;

  @ManyToOne(() => Users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'granted_by' })
  granter!: Relation<Users> | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ name: 'reminder_sent_at', type: 'timestamptz', nullable: true })
  reminderSentAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
