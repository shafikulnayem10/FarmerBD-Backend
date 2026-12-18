import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

const logger = new Logger('AdvisoryLock');

/**
 * Runs `work` only if this process wins pg_try_advisory_lock(key). The lock is
 * session-level, so it is taken and released on one dedicated connection.
 * Returns false when another instance already holds the lock.
 */
export async function withAdvisoryLock(
  dataSource: DataSource,
  key: number,
  work: () => Promise<void>,
): Promise<boolean> {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    const rows: { locked: boolean }[] = await runner.query(
      'SELECT pg_try_advisory_lock($1) AS locked',
      [key],
    );
    if (!rows[0]?.locked) {
      return false;
    }
    try {
      await work();
    } finally {
      await runner.query('SELECT pg_advisory_unlock($1)', [key]).catch((error: unknown) => {
        logger.error(`Failed to release advisory lock ${key}`, error as Error);
      });
    }
    return true;
  } finally {
    await runner.release();
  }
}
