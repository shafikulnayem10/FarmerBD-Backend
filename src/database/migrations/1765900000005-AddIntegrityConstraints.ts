import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 0005 - rules the database itself now enforces (ACID audit, finding C3).
 * It runs in one transaction: if any existing row breaks a rule, nothing changes.
 * The only data it edits: a buyer with several default addresses keeps the most
 * recently updated one as default.
 */
export class AddIntegrityConstraints1765900000005 implements MigrationInterface {
  name = 'AddIntegrityConstraints1765900000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "delivery_addresses" SET "is_default" = false
       WHERE "is_default" = true
         AND "id" NOT IN (
           SELECT DISTINCT ON ("buyer_id") "id" FROM "delivery_addresses"
            WHERE "is_default" = true
            ORDER BY "buyer_id", "updated_at" DESC, "id")`);

    await queryRunner.query(`ALTER TABLE "cart_items" ADD CONSTRAINT "CHK_cart_items_quantity" CHECK ("quantity" > 0)`);
    // 0.01 leaves room for how the API rounds a half paisa.
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD CONSTRAINT "CHK_order_items_line_total_matches" CHECK (ABS("line_total" - "unit_price" * "quantity") <= 0.01)`,
    );
    await queryRunner.query(`ALTER TABLE "deliveries" ADD CONSTRAINT "CHK_deliveries_fare_amount" CHECK ("fare_amount" >= 0)`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_delivery_addresses_default" ON "delivery_addresses" ("buyer_id") WHERE "is_default" = true`,
    );
    // Every row indexes the same value, so the table can hold only one row.
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_delivery_settings_single_row" ON "delivery_settings" ((true))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_delivery_settings_single_row"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_delivery_addresses_default"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP CONSTRAINT IF EXISTS "CHK_deliveries_fare_amount"`);
    await queryRunner.query(`ALTER TABLE "order_items" DROP CONSTRAINT IF EXISTS "CHK_order_items_line_total_matches"`);
    await queryRunner.query(`ALTER TABLE "cart_items" DROP CONSTRAINT IF EXISTS "CHK_cart_items_quantity"`);
  }
}