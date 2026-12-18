import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Category } from '../../categories/entities/category.entity.js';
import { ModerationStatus } from '../../common/enums/moderation.enums.js';
import { ProductStatus } from '../../common/enums/product-status.enum.js';
import { ProductUnit } from '../../common/enums/product-unit.enum.js';
import { numericTransformer } from '../../common/transformers/numeric.transformer.js';
import { FarmerProfile } from '../../farmers/entities/farmer-profile.entity.js';
import { Users } from '../../users/entities/users.entity.js';

@Entity('products')
@Check('"price_per_unit" > 0')
@Check('"available_quantity" >= 0')
@Check('"min_order_quantity" > 0')
@Check('"rating_avg" >= 0 AND "rating_avg" <= 5')
@Check('"rating_count" >= 0')
@Check('"low_stock_threshold" IS NULL OR "low_stock_threshold" >= 0')
@Index('IDX_products_farmer_status', ['farmerId', 'status'])
@Index('IDX_products_category_status_price', ['categoryId', 'status', 'pricePerUnit'])
@Index('IDX_products_public_catalog', ['status', 'createdAt'], {
  where: `"deleted_at" IS NULL AND "moderation_status" = 'VISIBLE'`,
})
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'farmer_id', type: 'uuid' })
  farmerId!: string;

  @ManyToOne(() => FarmerProfile, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'farmer_id' })
  farmer!: Relation<FarmerProfile>;

  @Column({ name: 'category_id', type: 'uuid' })
  categoryId!: string;

  @ManyToOne(() => Category, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category!: Relation<Category>;

  @Column({ type: 'varchar', length: 150 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'enum', enum: ProductUnit })
  unit!: ProductUnit;

  @Column({
    name: 'price_per_unit',
    type: 'numeric',
    precision: 12,
    scale: 2,
    transformer: numericTransformer,
  })
  pricePerUnit!: number;

  @Column({
    name: 'available_quantity',
    type: 'numeric',
    precision: 12,
    scale: 3,
    transformer: numericTransformer,
  })
  availableQuantity!: number;

  @Column({
    name: 'min_order_quantity',
    type: 'numeric',
    precision: 12,
    scale: 3,
    default: 1,
    transformer: numericTransformer,
  })
  minOrderQuantity!: number;

  @Column({
    name: 'low_stock_threshold',
    type: 'numeric',
    precision: 12,
    scale: 3,
    nullable: true,
    transformer: numericTransformer,
  })
  lowStockThreshold!: number | null;

  @Column({ name: 'harvest_date', type: 'date', nullable: true })
  harvestDate!: string | null;

  @Column({ name: 'available_from', type: 'date', nullable: true })
  availableFrom!: string | null;

  @Column({ type: 'enum', enum: ProductStatus, default: ProductStatus.DRAFT })
  status!: ProductStatus;

  /** Admin-only visibility switch. Farmers can never change it. */
  @Column({
    name: 'moderation_status',
    type: 'enum',
    enum: ModerationStatus,
    default: ModerationStatus.VISIBLE,
  })
  moderationStatus!: ModerationStatus;

  @Column({ name: 'moderation_reason', type: 'text', nullable: true })
  moderationReason!: string | null;

  @Column({ name: 'moderated_by', type: 'uuid', nullable: true })
  moderatedBy!: string | null;

  @ManyToOne(() => Users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'moderated_by' })
  moderator!: Relation<Users> | null;

  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt!: Date | null;

  /** Denormalized from VISIBLE reviews, recalculated in the review transaction. */
  @Column({
    name: 'rating_avg',
    type: 'numeric',
    precision: 3,
    scale: 2,
    default: 0,
    transformer: numericTransformer,
  })
  ratingAvg!: number;

  @Column({ name: 'rating_count', type: 'int', default: 0 })
  ratingCount!: number;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
