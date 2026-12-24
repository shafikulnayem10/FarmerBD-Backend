import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { scalarText } from '../../common/utils/scalar.js';
import type {
  GatewayPaymentRecord,
  InitSessionInput,
  InitSessionResult,
  PaymentGateway,
} from './payment-gateway.interface.js';

const TIMEOUT_MS = 15_000;
const API = 'https://api.stripe.com/v1';
/** Stripe accepts expires_at between 30 minutes and 24 hours after creation. */
const MIN_SESSION_MINUTES = 31;
const MAX_SESSION_MINUTES = 24 * 60;
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{1,200}$/;

/** Only test-mode keys are accepted: this project never handles live money. */
export function isStripeTestKey(key: string | undefined | null): key is string {
  return typeof key === 'string' && /^(sk|rk)_test_[A-Za-z0-9]+$/.test(key);
}

export function isStripeSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID.test(value);
}

/** BDT is a two-decimal currency: Stripe amounts are in poisha. */
export function toMinorUnits(amount: number): number {
  return Math.round(amount * 100);
}

/** Maps a Checkout Session object to our gateway record. Only "paid" counts as VALID. */
export function toStripeRecord(session: Record<string, unknown>): GatewayPaymentRecord {
  const paymentStatus = scalarText(session.payment_status) ?? '';
  const amountTotal = typeof session.amount_total === 'number' ? session.amount_total : null;
  const intent = session.payment_intent;
  const intentId =
    scalarText(intent) ?? (intent && typeof intent === 'object' ? scalarText((intent as Record<string, unknown>).id) : null);
  const metadata = session.metadata && typeof session.metadata === 'object' ? (session.metadata as Record<string, unknown>) : {};
  return {
    status: paymentStatus === 'paid' ? 'VALID' : `STRIPE_${(paymentStatus || scalarText(session.status) || 'UNKNOWN').toUpperCase()}`,
    tranId: scalarText(session.client_reference_id) ?? scalarText(metadata.tran_id),
    valId: scalarText(session.id),
    amount: amountTotal === null ? null : (amountTotal / 100).toFixed(2),
    currency: scalarText(session.currency)?.toUpperCase() ?? null,
    bankTranId: intentId?.slice(0, 100) ?? null,
    cardType: 'STRIPE_CHECKOUT',
    // Stripe Radar blocks high-risk cards itself; nothing is put on hold here.
    riskLevel: 0,
  };
}

/**
 * Stripe Checkout (hosted page) over the REST API with Node's built-in fetch.
 * TEST MODE ONLY: a key that is not sk_test_/rk_test_ is treated as missing.
 * The key is read per call and never logged.
 */
@Injectable()
export class StripeGateway implements PaymentGateway {
  readonly name = 'STRIPE';
  private readonly logger = new Logger(StripeGateway.name);

  constructor(private readonly config: ConfigService) {}

  private get secretKey(): string | null {
    const key = this.config.get<string>('STRIPE_SECRET_KEY');
    return isStripeTestKey(key) ? key : null;
  }

  isConfigured(): boolean {
    return this.secretKey !== null;
  }

  private get backendUrl() {
    return (this.config.get<string>('BACKEND_PUBLIC_URL') || `http://localhost:${this.config.get('PORT') ?? 3000}`).replace(/\/$/, '');
  }

  private headers(extra: Record<string, string> = {}) {
    return { Authorization: `Bearer ${this.secretKey}`, ...extra };
  }

  async initSession(input: InitSessionInput): Promise<InitSessionResult> {
    if (!this.isConfigured()) {
      return { ok: false, failureReason: 'PAYMENT_GATEWAY_NOT_CONFIGURED' };
    }
    const expiry = Number(this.config.get('PAYMENT_EXPIRY_MINUTES') ?? 30);
    const minutes = Math.min(MAX_SESSION_MINUTES, Math.max(MIN_SESSION_MINUTES, expiry + 1));
    const tran = encodeURIComponent(input.tranId);
    const form = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(toMinorUnits(input.amount)),
      'line_items[0][price_data][product_data][name]': input.productName.slice(0, 250) || 'FarmerBD payment',
      'line_items[0][price_data][product_data][description]': `${input.productCategory} · ${input.numItems} item(s)`.slice(0, 250),
      'line_items[0][quantity]': '1',
      client_reference_id: input.tranId,
      'metadata[tran_id]': input.tranId,
      'metadata[purpose]': input.tag,
      'payment_intent_data[metadata][tran_id]': input.tranId,
      // {CHECKOUT_SESSION_ID} is a literal Stripe fills in on redirect.
      success_url: `${this.backendUrl}/api/payments/stripe/return?tran_id=${tran}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${this.backendUrl}/api/payments/stripe/cancel?tran_id=${tran}`,
      expires_at: String(Math.floor(Date.now() / 1000) + minutes * 60),
    });
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customer.email)) {
      form.set('customer_email', input.customer.email.slice(0, 254));
    }
    try {
      const response = await fetch(`${API}/checkout/sessions`, {
        method: 'POST',
        headers: this.headers({
          'Content-Type': 'application/x-www-form-urlencoded',
          // One Checkout Session per tran_id even if this call is retried.
          'Idempotency-Key': `checkout-${input.tranId}`,
        }),
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json()) as Record<string, unknown>;
      const id = scalarText(body.id);
      const url = scalarText(body.url);
      if (response.ok && id && url) {
        return { ok: true, sessionKey: id, gatewayUrl: url };
      }
      const error = body.error && typeof body.error === 'object' ? (body.error as Record<string, unknown>) : {};
      return { ok: false, failureReason: (scalarText(error.message) ?? `Stripe rejected the session (${response.status})`).slice(0, 250) };
    } catch (error) {
      this.logger.warn(`Stripe session call failed: ${(error as Error).name}`);
      return { ok: false, failureReason: 'GATEWAY_UNREACHABLE' };
    }
  }

  /** Retrieves the Checkout Session server-side; the browser's claim is never trusted. */
  async validate(sessionId: string): Promise<GatewayPaymentRecord | null> {
    if (!this.isConfigured()) return null;
    if (!isStripeSessionId(sessionId)) {
      return { status: 'INVALID_SESSION_ID', tranId: null, valId: null, amount: null, currency: null, bankTranId: null, cardType: null, riskLevel: null };
    }
    try {
      const response = await fetch(`${API}/checkout/sessions/${encodeURIComponent(sessionId)}`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      // Rate limited or Stripe's own fault: we do not know yet, so this is not a rejection.
      if (response.status === 429 || response.status >= 500) return null;
      const body = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        return { status: `STRIPE_HTTP_${response.status}`, tranId: null, valId: sessionId, amount: null, currency: null, bankTranId: null, cardType: null, riskLevel: null };
      }
      return toStripeRecord(body);
    } catch (error) {
      this.logger.warn(`Stripe session lookup failed: ${(error as Error).name}`);
      return null;
    }
  }

  /**
   * Stripe has no lookup by our tran_id, so the stored session id is used.
   * "Could not ask" must not look like "not paid", so it throws instead of
   * returning an empty list: expiry then leaves the checkout for a later run.
   */
  async queryByTranId(_tranId: string, sessionKey?: string | null): Promise<GatewayPaymentRecord[]> {
    if (!sessionKey || !this.isConfigured()) return [];
    const record = await this.validate(sessionKey);
    if (!record) {
      throw new ServiceUnavailableException({
        message: 'Stripe could not be reached to check the payment',
        code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
      });
    }
    return [record];
  }
}