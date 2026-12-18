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
import { PaymentEventSource } from '../../common/enums/payment.enums.js';
import { PaymentTransaction } from './payment-transaction.entity.js';

/** Raw log of every gateway callback, IPN and validation call (card fields removed). */
@Entity('payment_events')
@Index('IDX_payment_events_tx_created', ['paymentTransactionId', 'createdAt'])
export class PaymentEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'payment_transaction_id', type: 'uuid', nullable: true })
  paymentTransactionId!: string | null;

  @ManyToOne(() => PaymentTransaction, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payment_transaction_id' })
  paymentTransaction!: Relation<PaymentTransaction> | null;

  @Column({ type: 'enum', enum: PaymentEventSource })
  source!: PaymentEventSource;

  @Column({ name: 'tran_id', type: 'varchar', length: 100, nullable: true })
  tranId!: string | null;

  @Column({ type: 'jsonb', default: () => `'{}'::jsonb` })
  payload!: Record<string, unknown>;

  @Column({ type: 'boolean', default: false })
  processed!: boolean;

  @Column({ name: 'processing_note', type: 'varchar', length: 255, nullable: true })
  processingNote!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
