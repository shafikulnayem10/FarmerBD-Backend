import { scalarText } from '../common/utils/scalar.js';
/**
 * Only these callback fields are stored in payment_events. Card numbers,
 * card issuer details and anything unexpected are dropped.
 */
const ALLOWED_FIELDS = [
  'status',
  'tran_id',
  'val_id',
  'amount',
  'store_amount',
  'currency',
  'currency_type',
  'currency_amount',
  'bank_tran_id',
  'card_type',
  'card_brand',
  'tran_date',
  'risk_level',
  'risk_title',
  'error',
  'value_a',
  'APIConnect',
  'validated_on',
] as const;

export function sanitizePaymentPayload(body: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!body || typeof body !== 'object') return result;
  const source = body as Record<string, unknown>;
  for (const key of ALLOWED_FIELDS) {
    const value = scalarText(source[key]);
    if (value === null) continue;
    result[key] = value.slice(0, 200);
  }
  return result;
}
