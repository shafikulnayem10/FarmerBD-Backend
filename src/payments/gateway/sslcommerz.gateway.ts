import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { scalarText } from '../../common/utils/scalar.js';
import { ConfigService } from '@nestjs/config';
import type {
  GatewayPaymentRecord,
  InitSessionInput,
  InitSessionResult,
  PaymentGateway,
} from './payment-gateway.interface.js';

const TIMEOUT_MS = 15_000;
const SANDBOX = 'https://sandbox.sslcommerz.com';
const LIVE = 'https://securepay.sslcommerz.com';

function str(value: unknown): string | null {
  const text = scalarText(value);
  return text === '' ? null : text;
}

/** Maps a Validation/Query API JSON record to our shape. Multi-currency safe. */
export function toGatewayRecord(raw: Record<string, unknown>): GatewayPaymentRecord {
  const risk = raw.risk_level;
  return {
    status: scalarText(raw.status) ?? '',
    tranId: str(raw.tran_id),
    valId: str(raw.val_id),
    // When a customer pays in another currency, currency_type/currency_amount
    // hold what the merchant asked for; amount/currency may be converted.
    amount: str(raw.currency_amount) ?? str(raw.amount),
    currency: str(raw.currency_type) ?? str(raw.currency),
    bankTranId: str(raw.bank_tran_id),
    cardType: str(raw.card_type)?.slice(0, 50) ?? null,
    riskLevel: risk === undefined || risk === null || risk === '' ? null : Number(risk),
  };
}

/**
 * SSLCommerz API v4 with Node's built-in fetch (no SDK). Sandbox unless
 * SSLCOMMERZ_IS_LIVE=true. Credentials are read per call from the environment
 * and never logged.
 */
@Injectable()
export class SslcommerzGateway implements PaymentGateway {
  readonly name = 'SSLCOMMERZ';
  private readonly logger = new Logger(SslcommerzGateway.name);

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.config.get<string>('SSLCOMMERZ_STORE_ID') && this.config.get<string>('SSLCOMMERZ_STORE_PASSWORD'));
  }

  private get baseUrl() {
    return this.config.get<boolean>('SSLCOMMERZ_IS_LIVE') === true ? LIVE : SANDBOX;
  }

  private callbackUrl(kind: 'success' | 'fail' | 'cancel' | 'ipn') {
    const explicit = this.config.get<string>(`SSLCOMMERZ_${kind.toUpperCase()}_URL`);
    if (explicit) return explicit;
    const backend = (this.config.get<string>('BACKEND_PUBLIC_URL') ?? `http://localhost:${this.config.get('PORT') ?? 3000}`).replace(/\/$/, '');
    return `${backend}/api/payments/sslcommerz/${kind}`;
  }

  async initSession(input: InitSessionInput): Promise<InitSessionResult> {
    if (!this.isConfigured()) {
      return { ok: false, failureReason: 'PAYMENT_GATEWAY_NOT_CONFIGURED' };
    }
    const form = new URLSearchParams({
      store_id: this.config.get<string>('SSLCOMMERZ_STORE_ID')!,
      store_passwd: this.config.get<string>('SSLCOMMERZ_STORE_PASSWORD')!,
      total_amount: input.amount.toFixed(2),
      currency: input.currency,
      tran_id: input.tranId,
      success_url: this.callbackUrl('success'),
      fail_url: this.callbackUrl('fail'),
      cancel_url: this.callbackUrl('cancel'),
      ipn_url: this.callbackUrl('ipn'),
      cus_name: input.customer.name.slice(0, 50),
      cus_email: input.customer.email.slice(0, 50),
      cus_add1: input.customer.address.slice(0, 50) || 'N/A',
      cus_city: input.customer.city.slice(0, 50) || 'N/A',
      cus_country: 'Bangladesh',
      cus_phone: input.customer.phone,
      shipping_method: 'NO',
      num_of_item: String(input.numItems),
      product_name: input.productName.slice(0, 255),
      product_category: input.productCategory,
      product_profile: 'general',
      value_a: input.tag,
    });
    try {
      const response = await fetch(`${this.baseUrl}/gwprocess/v4/api.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = (await response.json()) as Record<string, unknown>;
      if (body.status === 'SUCCESS' && typeof body.GatewayPageURL === 'string' && body.GatewayPageURL) {
        return { ok: true, sessionKey: scalarText(body.sessionkey) ?? '', gatewayUrl: body.GatewayPageURL };
      }
      return { ok: false, failureReason: (scalarText(body.failedreason) ?? 'Gateway rejected the session').slice(0, 250) };
    } catch (error) {
      this.logger.warn(`SSLCommerz session call failed: ${(error as Error).name}`);
      return { ok: false, failureReason: 'GATEWAY_UNREACHABLE' };
    }
  }

  async validate(valId: string): Promise<GatewayPaymentRecord | null> {
    if (!this.isConfigured()) return null;
    const url = new URL(`${this.baseUrl}/validator/api/validationserverAPI.php`);
    url.searchParams.set('val_id', valId);
    url.searchParams.set('store_id', this.config.get<string>('SSLCOMMERZ_STORE_ID')!);
    url.searchParams.set('store_passwd', this.config.get<string>('SSLCOMMERZ_STORE_PASSWORD')!);
    url.searchParams.set('format', 'json');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      // Rate limited or SSLCommerz's own fault: we do not know yet, so this is not a rejection.
      if (response.status === 429 || response.status >= 500) return null;
      return toGatewayRecord((await response.json()) as Record<string, unknown>);
    } catch (error) {
      this.logger.warn(`SSLCommerz validation call failed: ${(error as Error).name}`);
      return null;
    }
  }

  async queryByTranId(tranId: string): Promise<GatewayPaymentRecord[]> {
    if (!this.isConfigured()) return [];
    const url = new URL(`${this.baseUrl}/validator/api/merchantTransIDvalidationAPI.php`);
    url.searchParams.set('tran_id', tranId);
    url.searchParams.set('store_id', this.config.get<string>('SSLCOMMERZ_STORE_ID')!);
    url.searchParams.set('store_passwd', this.config.get<string>('SSLCOMMERZ_STORE_PASSWORD')!);
    url.searchParams.set('format', 'json');
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status !== 429 && !(response.status >= 500)) {
        const body = (await response.json()) as { element?: Record<string, unknown>[] };
        return Array.isArray(body.element) ? body.element.map(toGatewayRecord) : [];
      }
      this.logger.warn(`SSLCommerz query call failed: HTTP ${response.status}`);
    } catch (error) {
      this.logger.warn(`SSLCommerz query call failed: ${(error as Error).name}`);
    }
    // "Could not ask" must not look like "not paid": expiry then leaves the checkout for a later run.
    throw new ServiceUnavailableException({
      message: 'SSLCommerz could not be reached to check the payment',
      code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
    });
  }
}