import { DataSource } from 'typeorm';
import { buildDataSourceOptions, loadDotEnv } from '../db-options.js';

/**
 * Read-only schema check: npm run db:verify
 *
 * 1. Lists pending migrations.
 * 2. Asks TypeORM which SQL it WOULD run to make the database match the
 *    entities (the statements are only printed, never executed).
 *
 * TypeORM always reports a few harmless ALTER ... DEFAULT statements for
 * array/jsonb default expressions; they are listed as "known" and do not
 * fail the check. Exit code 1 means real drift or pending migrations.
 */
const KNOWN_FALSE_POSITIVES = [
  /ALTER COLUMN "primary_crops" SET DEFAULT/,
  /ALTER COLUMN "service_districts" SET DEFAULT/,
  /ALTER COLUMN "features" SET DEFAULT/,
  /ALTER COLUMN "payload" SET DEFAULT/,
];

async function main() {
  loadDotEnv();
  const dataSource = new DataSource(buildDataSourceOptions(process.env, { forMigration: true }));
  await dataSource.initialize();
  let problems = 0;
  try {
    const [{ database }] = await dataSource.query('SELECT current_database() AS database');
    console.log(`Schema check for database "${database}" (read-only)`);

    const pending = await dataSource.showMigrations();
    console.log(`  pending migrations : ${pending ? 'YES - run npm run migration:run' : 'none'}`);
    if (pending) problems += 1;

    const applied: Array<{ name: string }> = await dataSource.query('SELECT name FROM migrations ORDER BY id');
    console.log(`  applied migrations : ${applied.map((m) => m.name).join(', ') || '(none)'}`);

    const sql = await dataSource.driver.createSchemaBuilder().log();
    const real = sql.upQueries.filter((q) => !KNOWN_FALSE_POSITIVES.some((re) => re.test(q.query)));
    const known = sql.upQueries.length - real.length;
    console.log(`  entity drift       : ${real.length} statement(s) (${known} known harmless default-expression notices ignored)`);
    for (const q of real) {
      console.log(`    ${q.query.slice(0, 200)}`);
    }
    problems += real.length;
  } finally {
    await dataSource.destroy();
  }
  if (problems > 0) {
    console.log('RESULT: schema does NOT match the code.');
    process.exit(1);
  }
  console.log('RESULT: schema matches the code.');
}

main().catch((error: unknown) => {
  console.error('db:verify failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
