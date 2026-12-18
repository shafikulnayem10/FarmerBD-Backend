export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/** Converts a taka amount (number or numeric string) to integer paisa. */
export function toPaisa(value: number | string): number {
  const amount = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(amount)) {
    return Number.NaN;
  }
  return Math.round(amount * 100);
}

/** True when two amounts are equal to 2 decimal places. */
export function sameMoney(a: number | string, b: number | string): boolean {
  const left = toPaisa(a);
  const right = toPaisa(b);
  return Number.isFinite(left) && Number.isFinite(right) && left === right;
}
