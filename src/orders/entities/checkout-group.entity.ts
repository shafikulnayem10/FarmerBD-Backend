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
import { CheckoutPaymentStatus, PaymentMethod } from '../../common/enums/payment.enums.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';
import { Order } from './order.entity.js';

/** One checkout = one group = one payment; one order per farmer inside it. */
@Entity('checkout_groups')
@Check('"grand_total" = "items_total" + "delivery_total"')
@Check('"items_total" >= 0 AND "delivery_total" >= 0')
@Index('IDX_checkout_groups_buyer_created', ['buyerId', 'createdAt'])
@Index('IDX_checkout_groups_pending_expiry', ['expiresAt'], { where: `"payment_status" = 'PENDING'` })
export class CheckoutGroup {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'group_number', type: 'varchar', length: 30, unique: true })
  groupNumber!: string;

  @Column({ name: 'buyer_id', type: 'uuid' })
  buyerId!: string;

  @ManyToOne(() => BuyerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'buyer_id' })
  buyer!: Relation<BuyerProfile>;

  @OneToMany(() => Order, (order) => order.checkoutGroup)
  orders!: Relation<Order[]>;

  @Column({ name: 'payment_method', type: 'enum', enum: PaymentMethod })
  paymentMethod!: PaymentMethod;

  @Column({ name: 'payment_status', type: 'enum', enum: CheckoutPaymentStatus })
  paymentStatus!: CheckoutPaymentStatus;

  @Column({ name: 'items_total', type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  itemsTotal!: number;

  @Column({ name: 'delivery_total', type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  deliveryTotal!: number;

  @Column({ name: 'grand_total', type: 'numeric', precision: 12, scale: 2, transformer: numericTransformer })
  grandTotal!: number;

  @Column({ type: 'char', length: 3, default: 'BDT' })
  currency!: string;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt!: Date | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
