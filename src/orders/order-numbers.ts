import type { EntityManager } from 'typeorm';
import { compactDateInDhaka } from '../common/utils/dhaka-time.js';

/** FBD-YYYYMMDD-000123 from a database sequence: unique without retries. */
export async function nextOrderNumber(manager: EntityManager): Promise<string> {
  const [row] = await manager.query(`SELECT nextval('order_number_seq') AS n`);
  return `FBD-${compactDateInDhaka()}-${String(row.n).padStart(6, '0')}`;
}

/** CHK-YYYYMMDD-000045: one per checkout (one payment). */
export async function nextCheckoutGroupNumber(manager: EntityManager): Promise<string> {
  const [row] = await manager.query(`SELECT nextval('checkout_group_number_seq') AS n`);
  return `CHK-${compactDateInDhaka()}-${String(row.n).padStart(6, '0')}`;
}
