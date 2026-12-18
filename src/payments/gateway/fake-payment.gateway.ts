import type {
  GatewayPaymentRecord,
  InitSessionInput,
  InitSessionResult,
  PaymentGateway,
} from './payment-gateway.interface.js';

/**
 * In-memory gateway for automated tests only. Never registered by the app
 * module; tests override PAYMENT_GATEWAY with it. It does not move money.
 */
export class FakePaymentGateway implements PaymentGateway {
  readonly name = 'FAKE';
  sessions: InitSessionInput[] = [];
  /** val_id -> record returned by validate(). */
  validations = new Map<string, GatewayPaymentRecord>();
  /** tran_id -> records returned by queryByTranId(). */
  queries = new Map<string, GatewayPaymentRecord[]>();
  failNextSession: string | null = null;

  isConfigured() {
    return true;
  }

  async initSession(input: InitSessionInput): Promise<InitSessionResult> {
    this.sessions.push(input);
    if (this.failNextSession) {
      const reason = this.failNextSession;
      this.failNextSession = null;
      return { ok: false, failureReason: reason };
    }
    return { ok: true, sessionKey: `fake-${input.tranId}`, gatewayUrl: `https://fake-gateway.test/pay/${input.tranId}` };
  }

  async validate(valId: string) {
    return this.validations.get(valId) ?? { status: 'INVALID_TRANSACTION', tranId: null, valId, amount: null, currency: null, bankTranId: null, cardType: null, riskLevel: null };
  }

  async queryByTranId(tranId: string) {
    return this.queries.get(tranId) ?? [];
  }

  /** Test helper: make val_id validate as a VALID payment. */
  approve(tranId: string, valId: string, amount: number, extra: Partial<GatewayPaymentRecord> = {}) {
    this.validations.set(valId, {
      status: 'VALID',
      tranId,
      valId,
      amount: amount.toFixed(2),
      currency: 'BDT',
      bankTranId: `bank-${valId}`,
      cardType: 'VISA-TEST',
      riskLevel: 0,
      ...extra,
    });
  }
}
