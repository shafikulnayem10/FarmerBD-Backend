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
import { BuyerProfile } from '../../buyers/entities/buyer-profile.entity.js';
import {
  ProductReportAction,
  ProductReportReason,
  ProductReportStatus,
} from '../../common/enums/moderation.enums.js';
import { Product } from '../../products/entities/product.entity.js';
import { Users } from '../../users/entities/users.entity.js';

@Entity('product_reports')
@Index('UQ_product_reports_open', ['productId', 'reporterBuyerId'], {
  unique: true,
  where: `"status" IN ('PENDING', 'UNDER_REVIEW')`,
})
@Index('IDX_product_reports_status_created', ['status', 'createdAt'])
@Index('IDX_product_reports_product', ['productId'])
export class ProductReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product!: Relation<Product>;

  @Column({ name: 'reporter_buyer_id', type: 'uuid' })
  reporterBuyerId!: string;

  @ManyToOne(() => BuyerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'reporter_buyer_id' })
  reporter!: Relation<BuyerProfile>;

  @Column({ type: 'enum', enum: ProductReportReason })
  reason!: ProductReportReason;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description!: string | null;

  @Column({ type: 'enum', enum: ProductReportStatus, default: ProductReportStatus.PENDING })
  status!: ProductReportStatus;

  @Column({ name: 'admin_note', type: 'text', nullable: true })
  adminNote!: string | null;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy!: string | null;

  @ManyToOne(() => Users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewed_by' })
  reviewer!: Relation<Users> | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @Column({
    name: 'action_taken',
    type: 'enum',
    enum: ProductReportAction,
    default: ProductReportAction.NONE,
  })
  actionTaken!: ProductReportAction;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
