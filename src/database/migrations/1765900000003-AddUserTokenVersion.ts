import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 0003 - users.token_version for logout / "log out everywhere".
 * Every JWT carries the version it was issued with (claim "tv"); logout and
 * password change increment it, so older tokens are rejected with 401.
 * Additive and non-destructive: existing rows get 0.
 */
export class AddUserTokenVersion1765900000003 implements MigrationInterface {
  name = 'AddUserTokenVersion1765900000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "token_version" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "CHK_users_token_version" CHECK ("token_version" >= 0)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "CHK_users_token_version"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "token_version"`);
  }
}
