import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BuyerProfile } from '../../buyers/entities/buyer-profile.entity.js';
import { OrderStatus } from '../../common/enums/order-status.enum.js';
import { OrderPaymentStatus, PaymentMethod } from '../../common/enums/payment.enums.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';
import { FarmerProfile } from '../../farmers/entities/farmer-profile.entity.js';
import { CheckoutGroup } from './checkout-group.entity.js';
import { OrderItem } from './order-item.entity.js';

@Entity('orders')
@Check('"total_amount" = "subtotal" + "delivery_fee"')
@Check('"subtotal" >= 0 AND "delivery_fee" >= 0')
@Index('IDX_orders_buyer_created', ['buyerId', 'createdAt'])
@Index('IDX_orders_farmer_status_created', ['farmerId', 'status', 'createdAt'])
@Index('IDX_orders_status_completed', ['status', 'completedAt'])
@Index('IDX_orders_checkout_group', ['checkoutGroupId'])
@Index('IDX_orders_status', ['status'])
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  /** FBD-YYYYMMDD-000123 from the order_number_seq sequence. */
  @Column({ name: 'order_number', type: 'varchar', length: 30, unique: true })
  orderNumber!: string;

  @Column({ name: 'checkout_group_id', type: 'uuid', nullable: true })
  checkoutGroupId!: string | null;

  @ManyToOne(() => CheckoutGroup, (group) => group.orders, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'checkout_group_id' })
  checkoutGroup!: Relation<CheckoutGroup> | null;

  @Column({ name: 'buyer_id', type: 'uuid' })
  buyerId!: string;

  @ManyToOne(() => BuyerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'buyer_id' })
  buyer!: Relation<BuyerProfile>;

  @Column({ name: 'farmer_id', type: 'uuid' })
  farmerId!: string;

  @ManyToOne(() => FarmerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'farmer_id' })
  farmer!: Relation<FarmerProfile>;

  @OneToMany(() => OrderItem, (item) => item.order)
  items!: Relation<OrderItem[]>;

  @Column({ type: 'enum', enum: OrderStatus, default: OrderStatus.PENDING })
  status!: OrderStatus;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  subtotal!: number;

  /** Snapshot from PricingService.quoteDeliveryFee() at checkout; never recalculated. */
  @Column({
    name: 'delivery_fee',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  deliveryFee!: number;

  @Column({
    name: 'delivery_distance_km',
    type: 'numeric',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  deliveryDistanceKm!: number | null;

  @Column({
    name: 'delivery_fuel_price',
    type: 'numeric',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  deliveryFuelPrice!: number | null;

  /** Farmer district used for the quote, so delivery matches the fee even if the farmer moves. */
  @Column({ name: 'pickup_district', type: 'varchar', length: 50, nullable: true })
  pickupDistrict!: string | null;

  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  totalAmount!: number;

  @Column({
    name: 'payment_method',
    type: 'enum',
    enum: PaymentMethod,
    default: PaymentMethod.CASH_ON_DELIVERY,
  })
  paymentMethod!: PaymentMethod;

  @Column({
    name: 'payment_status',
    type: 'enum',
    enum: OrderPaymentStatus,
    default: OrderPaymentStatus.UNPAID,
  })
  paymentStatus!: OrderPaymentStatus;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'refund_ref', type: 'varchar', length: 100, nullable: true })
  refundRef!: string | null;

  @Column({ name: 'refunded_at', type: 'timestamptz', nullable: true })
  refundedAt!: Date | null;

  @Column({ name: 'ship_recipient_name', type: 'varchar', length: 100 })
  shipRecipientName!: string;

  @Column({ name: 'ship_phone', type: 'varchar', length: 20 })
  shipPhone!: string;

  @Column({ name: 'ship_division', type: 'varchar', length: 50 })
  shipDivision!: string;

  @Column({ name: 'ship_district', type: 'varchar', length: 50 })
  shipDistrict!: string;

  @Column({ name: 'ship_upazila', type: 'varchar', length: 100 })
  shipUpazila!: string;

  @Column({ name: 'ship_address_line', type: 'varchar', length: 255 })
  shipAddressLine!: string;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason!: string | null;

  @Column({ name: 'cancellation_reason', type: 'text', nullable: true })
  cancellationReason!: string | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
