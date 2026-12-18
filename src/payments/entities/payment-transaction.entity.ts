import {
  Check,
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
import {
  PaymentPurpose,
  PaymentTransactionStatus,
  RefundStatus,
} from '../../common/enums/payment.enums.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';
import { CheckoutGroup } from '../../orders/entities/checkout-group.entity.js';
import { FarmerSubscription } from '../../subscriptions/entities/farmer-subscription.entity.js';
import { Users } from '../../users/entities/users.entity.js';

/** One row per gateway payment attempt; every retry gets a new tran_id. */
@Entity('payment_transactions')
@Check(
  'CHK_payment_transactions_one_purpose',
  `("purpose" = 'ORDER_CHECKOUT' AND "checkout_group_id" IS NOT NULL AND "farmer_subscription_id" IS NULL)
   OR ("purpose" = 'SUBSCRIPTION' AND "farmer_subscription_id" IS NOT NULL AND "checkout_group_id" IS NULL)`,
)
@Check('"amount" > 0')
@Index('IDX_payment_transactions_group', ['checkoutGroupId'])
@Index('IDX_payment_transactions_subscription', ['farmerSubscriptionId'])
@Index('IDX_payment_transactions_status_created', ['status', 'createdAt'])
export class PaymentTransaction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'tran_id', type: 'varchar', length: 40, unique: true })
  tranId!: string;

  @Column({ type: 'enum', enum: PaymentPurpose })
  purpose!: PaymentPurpose;

  @Column({ name: 'checkout_group_id', type: 'uuid', nullable: true })
  checkoutGroupId!: string | null;

  @ManyToOne(() => CheckoutGroup, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'checkout_group_id' })
  checkoutGroup!: Relation<CheckoutGroup> | null;

  @Column({ name: 'farmer_subscription_id', type: 'uuid', nullable: true })
  farmerSubscriptionId!: string | null;

  @ManyToOne(() => FarmerSubscription, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'farmer_subscription_id' })
  farmerSubscription!: Relation<FarmerSubscription> | null;

  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => Users, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id' })
  user!: Relation<Users>;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  amount!: number;

  @Column({ type: 'char', length: 3, default: 'BDT' })
  currency!: string;

  @Column({
    type: 'enum',
    enum: PaymentTransactionStatus,
    default: PaymentTransactionStatus.INITIATED,
  })
  status!: PaymentTransactionStatus;

  @Column({ type: 'varchar', length: 20, default: 'SSLCOMMERZ' })
  gateway!: string;

  @Column({ name: 'session_key', type: 'varchar', length: 100, nullable: true })
  sessionKey!: string | null;

  @Column({ name: 'gateway_url', type: 'varchar', length: 500, nullable: true })
  gatewayUrl!: string | null;

  @Column({ name: 'val_id', type: 'varchar', length: 100, nullable: true })
  valId!: string | null;

  @Column({ name: 'bank_tran_id', type: 'varchar', length: 100, nullable: true })
  bankTranId!: string | null;

  @Column({ name: 'card_type', type: 'varchar', length: 50, nullable: true })
  cardType!: string | null;

  @Column({ name: 'risk_level', type: 'smallint', nullable: true })
  riskLevel!: number | null;

  /** risk_level = 1: money taken but service held until an admin releases it. */
  @Column({ name: 'on_hold', type: 'boolean', default: false })
  onHold!: boolean;

  @Column({
    name: 'validated_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  validatedAmount!: number | null;

  @Column({ name: 'failure_reason', type: 'varchar', length: 255, nullable: true })
  failureReason!: string | null;

  /** Money was received but could not be applied (late, mismatch, duplicate). */
  @Column({ name: 'requires_refund', type: 'boolean', default: false })
  requiresRefund!: boolean;

  @Column({ name: 'refund_status', type: 'enum', enum: RefundStatus, nullable: true })
  refundStatus!: RefundStatus | null;

  @Column({ name: 'refund_ref_id', type: 'varchar', length: 100, nullable: true })
  refundRefId!: string | null;

  @Column({ name: 'validated_at', type: 'timestamptz', nullable: true })
  validatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
