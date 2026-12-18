import { DataSource } from 'typeorm';
import { buildDataSourceOptions, loadDotEnv } from '../db-options.js';

/**
 * Read-only identity check before any reset (Stage 2 section 2.1 step 1).
 * Prints the database name, server address, the first label of the host and
 * the row count of every public table. It never prints passwords or URLs.
 */
function hostLabel(): string {
  const raw = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
  try {
    const host = raw ? new URL(raw).hostname : (process.env.DATABASE_HOST ?? '');
    return host.split('.')[0] || '(unknown)';
  } catch {
    return '(unparsable)';
  }
}

async function main() {
  loadDotEnv();
  const options = buildDataSourceOptions(process.env, { forMigration: true });
  const dataSource = new DataSource({ ...options, migrations: [], entities: [] } as typeof options);
  await dataSource.initialize();
  try {
    const [identity] = await dataSource.query(
      `SELECT current_database() AS database, inet_server_addr()::text AS server_addr,
              current_user AS db_user, version() AS version`,
    );
    console.log('Database identity (read-only check)');
    console.log(`  host label     : ${hostLabel()}`);
    console.log(`  database       : ${identity.database}`);
    console.log(`  server address : ${identity.server_addr ?? '(hidden by pooler)'}`);
    console.log(`  user           : ${identity.db_user}`);
    console.log(`  server version : ${String(identity.version).split(',')[0]}`);

    const tables: { table_name: string }[] = await dataSource.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    console.log(`  public tables  : ${tables.length}`);
    for (const { table_name } of tables) {
      const [row] = await dataSource.query(`SELECT COUNT(*)::int AS count FROM "public"."${table_name.replace(/"/g, '""')}"`);
      console.log(`    ${table_name.padEnd(28)} ${row.count}`);
    }
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  console.error('whoami failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
