/** Bangladesh mobile number in its stored form: 01[3-9] followed by 8 digits. */
export const BD_PHONE_PATTERN = /^01[3-9]\d{8}$/;

/**
 * Accepts +8801XXXXXXXXX, 8801XXXXXXXXX or 01XXXXXXXXX (spaces and dashes
 * ignored) and returns the 11-digit 01XXXXXXXXX form. Anything else is
 * returned trimmed so the validator can reject it.
 */
export function normalizeBdPhone(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const compact = value.trim().replace(/[\s-]/g, '');
  const withoutCountry = compact.replace(/^\+?88(?=01)/, '');
  return withoutCountry;
}

export function isBdPhone(value: unknown): boolean {
  return typeof value === 'string' && BD_PHONE_PATTERN.test(value);
}
