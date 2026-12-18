import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 0002 - reference data that the app needs to work (no demo users/orders).
 * - 9 product categories (the list the old app seeded at boot)
 * - 64 district headquarters coordinates for delivery distance
 * - one delivery_settings row with the values the old app used
 * - subscription plans from Stage 2 decision D7 (admin can edit them later)
 * No diesel price is seeded on purpose: an admin must enter the real current
 * price (POST /api/admin/fuel-prices) before delivery fees can be quoted.
 * Every insert is idempotent, so re-running on a partly seeded DB is safe.
 */
export class SeedReferenceData1765900000002 implements MigrationInterface {
  name = 'SeedReferenceData1765900000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "categories" ("name", "slug") VALUES
        ('Rice and Grains', 'rice-and-grains'),
        ('Vegetables', 'vegetables'),
        ('Fruits', 'fruits'),
        ('Pulses', 'pulses'),
        ('Spices', 'spices'),
        ('Oilseeds', 'oilseeds'),
        ('Potato and Tubers', 'potato-and-tubers'),
        ('Jute and Fibre', 'jute-and-fibre'),
        ('Others', 'others')
      ON CONFLICT DO NOTHING`);

    await queryRunner.query(`
      INSERT INTO "district_locations" ("district", "latitude", "longitude") VALUES
        ('Barguna', 22.15, 90.12),
        ('Barishal', 22.7, 90.37),
        ('Bhola', 22.69, 90.65),
        ('Jhalokati', 22.64, 90.2),
        ('Patuakhali', 22.36, 90.33),
        ('Pirojpur', 22.58, 89.98),
        ('Bandarban', 22.2, 92.22),
        ('Brahmanbaria', 23.96, 91.11),
        ('Chandpur', 23.23, 90.67),
        ('Chattogram', 22.36, 91.78),
        ('Cumilla', 23.46, 91.18),
        ('Cox''s Bazar', 21.43, 92.01),
        ('Feni', 23.02, 91.4),
        ('Khagrachhari', 23.12, 91.98),
        ('Lakshmipur', 22.94, 90.83),
        ('Noakhali', 22.87, 91.1),
        ('Rangamati', 22.65, 92.17),
        ('Dhaka', 23.81, 90.41),
        ('Faridpur', 23.61, 89.84),
        ('Gazipur', 24.0, 90.42),
        ('Gopalganj', 23.01, 89.83),
        ('Kishoreganj', 24.43, 90.78),
        ('Madaripur', 23.17, 90.2),
        ('Manikganj', 23.86, 90.0),
        ('Munshiganj', 23.54, 90.53),
        ('Narayanganj', 23.62, 90.5),
        ('Narsingdi', 23.92, 90.72),
        ('Rajbari', 23.76, 89.64),
        ('Shariatpur', 23.21, 90.35),
        ('Tangail', 24.25, 89.92),
        ('Bagerhat', 22.65, 89.79),
        ('Chuadanga', 23.64, 88.84),
        ('Jashore', 23.17, 89.21),
        ('Jhenaidah', 23.54, 89.17),
        ('Khulna', 22.85, 89.54),
        ('Kushtia', 23.9, 89.12),
        ('Magura', 23.49, 89.42),
        ('Meherpur', 23.76, 88.63),
        ('Narail', 23.17, 89.51),
        ('Satkhira', 22.72, 89.07),
        ('Jamalpur', 24.92, 89.95),
        ('Mymensingh', 24.75, 90.41),
        ('Netrokona', 24.88, 90.73),
        ('Sherpur', 25.02, 90.02),
        ('Bogura', 24.85, 89.37),
        ('Joypurhat', 25.1, 89.02),
        ('Naogaon', 24.81, 88.93),
        ('Natore', 24.41, 89.0),
        ('Chapainawabganj', 24.6, 88.27),
        ('Pabna', 24.01, 89.24),
        ('Rajshahi', 24.37, 88.6),
        ('Sirajganj', 24.45, 89.7),
        ('Dinajpur', 25.63, 88.64),
        ('Gaibandha', 25.33, 89.53),
        ('Kurigram', 25.81, 89.64),
        ('Lalmonirhat', 25.92, 89.45),
        ('Nilphamari', 25.93, 88.86),
        ('Panchagarh', 26.34, 88.55),
        ('Rangpur', 25.74, 89.25),
        ('Thakurgaon', 26.03, 88.46),
        ('Habiganj', 24.37, 91.42),
        ('Moulvibazar', 24.48, 91.78),
        ('Sunamganj', 25.07, 91.4),
        ('Sylhet', 24.89, 91.87)
      ON CONFLICT ("district") DO NOTHING`);

    await queryRunner.query(`
      INSERT INTO "delivery_settings" ("mileage_km_per_liter", "operating_factor", "base_fare", "min_fare", "road_distance_factor")
      SELECT 8, 2.5, 150, 300, 1.3
      WHERE NOT EXISTS (SELECT 1 FROM "delivery_settings")`);

    await queryRunner.query(`
      INSERT INTO "subscription_plans" ("code", "name", "tier", "price_bdt", "duration_days", "features") VALUES
        ('FREE', 'Free', 'FREE', 0, NULL,
         '["Sell on the marketplace","Last 30 days sales overview","Top 5 products","Low-stock list","Average rating"]'::jsonb),
        ('PREMIUM_MONTHLY', 'Premium (30 days)', 'PREMIUM', 299, 30,
         '["Full sales analytics up to 24 months","Product comparison and demand class","Demand and price trends","Seasonality","Recommendations R1-R6","CSV export"]'::jsonb),
        ('PREMIUM_YEARLY', 'Premium (365 days)', 'PREMIUM', 2999, 365,
         '["Everything in Premium (30 days)","Lower price per day"]'::jsonb)
      ON CONFLICT ("code") DO NOTHING`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Only removes rows nothing refers to; plans or categories in use are kept.
    await queryRunner.query(`DELETE FROM "subscription_plans" p WHERE p."code" IN ('FREE', 'PREMIUM_MONTHLY', 'PREMIUM_YEARLY')
      AND NOT EXISTS (SELECT 1 FROM "farmer_subscriptions" s WHERE s."plan_id" = p."id")`);
    await queryRunner.query(`DELETE FROM "delivery_settings"`);
    await queryRunner.query(`DELETE FROM "district_locations"`);
    await queryRunner.query(`DELETE FROM "categories" c WHERE c."slug" IN ('rice-and-grains', 'vegetables', 'fruits', 'pulses', 'spices', 'oilseeds', 'potato-and-tubers', 'jute-and-fibre', 'others')
      AND NOT EXISTS (SELECT 1 FROM "products" p WHERE p."category_id" = c."id")`);
  }
}
