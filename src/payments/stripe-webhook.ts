import { createHmac, timingSafeEqual } from 'node:crypto';
import { scalarText } from '../common/utils/scalar.js';

/** Stripe's default tolerance for the signed timestamp (5 minutes). */
export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

export class StripeSignatureError extends Error {}

/** HMAC-SHA256 of "<t>.<raw body>" with the endpoint secret, hex encoded. */
export function stripeSignature(secret: string, timestamp: number, rawBody: Buffer | string): string {
  return createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
}

/** Builds a Stripe-Signature header value (used by tests and local tooling). */
export function stripeSignatureHeader(secret: string, rawBody: Buffer | string, timestamp = Math.floor(Date.now() / 1000)): string {
  return `t=${timestamp},v1=${stripeSignature(secret, timestamp, rawBody)}`;
}

/**
 * Verifies a webhook the way Stripe documents for manual checking and returns
 * the parsed event. Any v1 entry may match (secrets can be rolled); v0 is ignored.
 */
export function verifyStripeWebhook(
  rawBody: Buffer | undefined,
  header: string | undefined,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = STRIPE_SIGNATURE_TOLERANCE_SECONDS,
): Record<string, unknown> {
  if (!rawBody || rawBody.length === 0) throw new StripeSignatureError('Empty body');
  if (!header) throw new StripeSignatureError('Missing Stripe-Signature header');
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, value] = part.split('=', 2).map((s) => s.trim());
    if (key === 't' && /^\d{1,12}$/.test(value ?? '')) timestamp = Number(value);
    if (key === 'v1' && /^[0-9a-f]{64}$/.test(value ?? '')) signatures.push(value);
  }
  if (timestamp === null || signatures.length === 0) throw new StripeSignatureError('Malformed Stripe-Signature header');
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) throw new StripeSignatureError('Timestamp outside tolerance');
  const expected = Buffer.from(stripeSignature(secret, timestamp, rawBody), 'hex');
  const matches = signatures.some((sig) => timingSafeEqual(Buffer.from(sig, 'hex'), expected));
  if (!matches) throw new StripeSignatureError('Signature mismatch');
  try {
    const event = JSON.parse(rawBody.toString('utf8')) as unknown;
    if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('not an object');
    return event as Record<string, unknown>;
  } catch {
    throw new StripeSignatureError('Body is not a JSON object');
  }
}

/**
 * Turns a verified Checkout event into the callback payload PaymentsService
 * understands, or null for events we do not act on. A "paid" event still goes
 * through the server-side session lookup before anything is marked paid.
 */
export function stripeEventToPayload(event: Record<string, unknown>): Record<string, string> | null {
  const type = scalarText(event.type) ?? '';
  const data = event.data && typeof event.data === 'object' ? (event.data as Record<string, unknown>) : {};
  const session = data.object && typeof data.object === 'object' ? (data.object as Record<string, unknown>) : {};
  const metadata = session.metadata && typeof session.metadata === 'object' ? (session.metadata as Record<string, unknown>) : {};
  const tranId = scalarText(session.client_reference_id) ?? scalarText(metadata.tran_id);
  const sessionId = scalarText(session.id);
  if (!tranId || !sessionId) return null;
  switch (type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      // "completed" with an unpaid status means a delayed method is still processing.
      return session.payment_status === 'paid' ? { tran_id: tranId, val_id: sessionId, status: 'VALID' } : null;
    case 'checkout.session.async_payment_failed':
      return { tran_id: tranId, val_id: sessionId, status: 'FAILED' };
    case 'checkout.session.expired':
      return { tran_id: tranId, val_id: sessionId, status: 'EXPIRED' };
    default:
      return null;
  }
}
