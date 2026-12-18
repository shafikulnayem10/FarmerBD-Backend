import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds STRIPE to the payment-method enums (orders and checkout_groups).
 * Purely additive: no row is changed.
 */
export class AddStripePaymentMethod1765900000004 implements MigrationInterface {
  name = 'AddStripePaymentMethod1765900000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "public"."checkout_groups_payment_method_enum" ADD VALUE IF NOT EXISTS 'STRIPE'`);
    await queryRunner.query(`ALTER TYPE "public"."orders_payment_method_enum" ADD VALUE IF NOT EXISTS 'STRIPE'`);
  }

  public async down(): Promise<void> {
    // PostgreSQL cannot drop a single enum value. Removing it would mean
    // rebuilding both types and rewriting rows that use STRIPE, so the value
    // is left in place; it is harmless when unused.
  }
}
