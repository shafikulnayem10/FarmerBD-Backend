import { DataSource } from 'typeorm';
import { buildDataSourceOptions, loadDotEnv } from '../db-options.js';

/**
 * DESTRUCTIVE: DROP SCHEMA public CASCADE; CREATE SCHEMA public;
 *
 * Refuses to run unless BOTH confirmations match the live database:
 *   CONFIRM_RESET_DATABASE   = the exact current_database() name
 *   CONFIRM_RESET_HOST_LABEL = the first label of the host (from db:whoami)
 * and refuses when NODE_ENV=production. Run db:whoami first, check the output,
 * then run e.g.
 *   CONFIRM_RESET_DATABASE=neondb CONFIRM_RESET_HOST_LABEL=ep-xxx npm run db:reset
 */
async function main() {
  loadDotEnv();
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:reset is disabled when NODE_ENV=production.');
  }
  const wantedDb = process.env.CONFIRM_RESET_DATABASE;
  const wantedHost = process.env.CONFIRM_RESET_HOST_LABEL;
  if (!wantedDb || !wantedHost) {
    throw new Error('Set CONFIRM_RESET_DATABASE and CONFIRM_RESET_HOST_LABEL (see npm run db:whoami).');
  }
  const raw = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  const host = raw ? new URL(raw).hostname : (process.env.DATABASE_HOST ?? '');
  const label = host.split('.')[0];

  const options = buildDataSourceOptions(process.env, { forMigration: true });
  const dataSource = new DataSource({ ...options, migrations: [], entities: [] } as typeof options);
  await dataSource.initialize();
  try {
    const [{ database }] = await dataSource.query('SELECT current_database() AS database');
    if (database !== wantedDb || label !== wantedHost) {
      throw new Error(
        `Confirmation does not match the connected database (connected to "${database}" on "${label}"). Nothing was changed.`,
      );
    }
    await dataSource.query('DROP SCHEMA public CASCADE');
    await dataSource.query('CREATE SCHEMA public');
    console.log(`Schema "public" of database "${database}" on "${label}" was dropped and recreated.`);
    console.log('Next: npm run migration:run');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('db:reset refused/failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
