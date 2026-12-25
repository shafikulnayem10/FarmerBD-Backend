import type { DataSource } from 'typeorm';

/**
 * Runs `work` only if this process wins pg_try_advisory_xact_lock(key).
 * The lock belongs to a transaction that stays open while the work runs, and
 * PostgreSQL drops it when that transaction ends. A session-level lock would
 * not do: behind Neon's pooler, lock and unlock can reach different sessions.
 * The work itself uses other connections and commits on its own.
 * Returns false when another instance already holds the lock.
 */
export function withAdvisoryLock(
  dataSource: DataSource,
  key: number,
  work: () => Promise<void>,
): Promise<boolean> {
  return dataSource.transaction(async (manager) => {
    // This transaction only waits while the job runs, so the server must not end it for being idle.
    await manager.query('SET LOCAL idle_in_transaction_session_timeout = 0');
    const rows: { locked: boolean }[] = await manager.query(
      'SELECT pg_try_advisory_xact_lock($1) AS locked',
      [key],
    );
    if (!rows[0]?.locked) {
      return false;
    }
    await work();
    return true;
  });
}