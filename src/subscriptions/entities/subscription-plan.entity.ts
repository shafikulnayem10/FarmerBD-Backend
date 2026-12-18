import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubscriptionTier } from '../../common/enums/subscription.enums.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';

@Entity('subscription_plans')
@Check('"price_bdt" >= 0')
@Check('"duration_days" IS NULL OR "duration_days" > 0')
export class SubscriptionPlan {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 100 })
  name!: string;

  @Column({ type: 'enum', enum: SubscriptionTier })
  tier!: SubscriptionTier;

  @Column({ name: 'price_bdt', type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  priceBdt!: number;

  /** NULL for the FREE plan (no expiry). */
  @Column({ name: 'duration_days', type: 'int', nullable: true })
  durationDays!: number | null;

  /** Display-only feature list; access is decided by tier, not by this list. */
  @Column({ type: 'jsonb', default: () => `'[]'::jsonb` })
  features!: string[];

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
