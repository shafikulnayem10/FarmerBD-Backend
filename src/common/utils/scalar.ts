/**
 * Text of a plain scalar from untrusted JSON (gateway responses, callbacks).
 * Objects and arrays give null instead of the useless "[object Object]".
 */
export function scalarText(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  return null;
}
