import { EventSubscriber } from 'typeorm';
import type { DataSourceOptions, EntitySubscriberInterface, TransactionStartEvent } from 'typeorm';
import { ALL_ENTITIES } from './entities.js';
import { ALL_MIGRATIONS } from './migrations/index.js';

export type EnvSource = Record<string, string | number | boolean | undefined>;

function str(env: EnvSource, key: string): string | undefined {
  const value = env[key];
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  return String(value);
}

function bool(env: EnvSource, key: string): boolean {
  const value = env[key];
  return value === true || value === 'true' || value === '1';
}

/**
 * Makes PostgreSQL itself stop a slow statement or a long lock wait inside a
 * transaction before the client gives up (query_timeout). The transaction then
 * rolls back and frees its locks, instead of running on after the API has
 * already answered with an error.
 * The third argument of set_config (true) means SET LOCAL: it lasts for this
 * transaction only, so it is safe with Neon's pooler.
 */
@EventSubscriber()
export class TransactionTimeoutSubscriber implements EntitySubscriberInterface {
  async afterTransactionStart(event: TransactionStartEvent): Promise<void> {
    const clientMs = Number((event.dataSource.options.extra as { query_timeout?: number }).query_timeout);
    await event.queryRunner.query(
      `SELECT set_config('statement_timeout', $1, true), set_config('lock_timeout', $2, true)`,
      [String(Math.floor(clientMs * 0.9)), String(Math.floor((clientMs * 2) / 3))],
    );
  }
}

export interface BuildOptions {
  /** Use DATABASE_MIGRATION_URL (direct, non-pooled) when it is set. */
  forMigration?: boolean;
}

/**
 * One place that turns environment variables into TypeORM options, used by
 * the Nest app, the migration CLI, db:whoami and the tests.
 * synchronize is always false: the schema only changes through migrations.
 */
export function buildDataSourceOptions(env: EnvSource, options: BuildOptions = {}): DataSourceOptions {
  const url =
    (options.forMigration ? str(env, 'DATABASE_MIGRATION_URL') : undefined) ?? str(env, 'DATABASE_URL');
  const ssl = bool(env, 'DATABASE_SSL') || /sslmode=(require|verify-full|verify-ca)/.test(url ?? '');

  const connection = url
    ? { url }
    : {
        host: str(env, 'DATABASE_HOST'),
        port: Number(str(env, 'DATABASE_PORT') ?? 5432),
        username: str(env, 'DATABASE_USERNAME'),
        password: str(env, 'DATABASE_PASSWORD'),
        database: str(env, 'DATABASE_NAME'),
      };

  return {
    type: 'postgres',
    ...connection,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    entities: ALL_ENTITIES,
    migrations: ALL_MIGRATIONS,
    migrationsTableName: 'migrations',
    migrationsTransactionMode: 'each',
    synchronize: false,
    migrationsRun: false,
    // Migrations may need longer than a web request, so they get no time limit.
    subscribers: options.forMigration ? [] : [TransactionTimeoutSubscriber],
    logging: ['error'],
    extra: {
      max: Number(str(env, 'DATABASE_POOL_MAX') ?? 10),
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      // Client-side timeout; works through Neon's PgBouncer pooler, which
      // rejects a statement_timeout startup parameter. Server-side limits are
      // set per transaction by TransactionTimeoutSubscriber above.
      query_timeout: Number(str(env, 'DATABASE_QUERY_TIMEOUT_MS') ?? 15000),
      application_name: 'farmerbd-api',
    },
  } as DataSourceOptions;
}

/** Loads .env into process.env when the file exists (CLI scripts only). */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    // No .env file: rely on real environment variables (Render, CI).
  }
}