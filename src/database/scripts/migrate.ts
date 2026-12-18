import { DataSource } from 'typeorm';
import { buildDataSourceOptions, loadDotEnv } from '../db-options.js';

/**
 * node dist/database/scripts/migrate.js run|revert|show
 * Runs migrations over DATABASE_MIGRATION_URL (direct connection) when set,
 * otherwise DATABASE_URL / DATABASE_HOST fields.
 */
async function main() {
  loadDotEnv();
  const command = process.argv[2] ?? 'run';
  const dataSource = new DataSource(buildDataSourceOptions(process.env, { forMigration: true }));
  await dataSource.initialize();
  try {
    if (command === 'run') {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      console.log(
        applied.length
          ? `Applied ${applied.length} migration(s): ${applied.map((m) => m.name).join(', ')}`
          : 'Database schema is up to date.',
      );
    } else if (command === 'revert') {
      await dataSource.undoLastMigration({ transaction: 'each' });
      console.log('Reverted the last migration.');
    } else if (command === 'show') {
      const pending = await dataSource.showMigrations();
      console.log(pending ? 'There are pending migrations.' : 'No pending migrations.');
    } else {
      throw new Error(`Unknown command "${command}". Use run, revert or show.`);
    }
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('Migration failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
