export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

export interface GatewayCustomer {
  name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
}

export interface InitSessionInput {
  tranId: string;
  amount: number;
  currency: 'BDT';
  productName: string;
  productCategory: string;
  numItems: number;
  customer: GatewayCustomer;
  /** Free-form tag echoed back by the gateway (we send the purpose). */
  tag: string;
}

export type InitSessionResult =
  | { ok: true; sessionKey: string; gatewayUrl: string }
  | { ok: false; failureReason: string };

/** A normalised validated payment record from the gateway. */
export interface GatewayPaymentRecord {
  status: string;
  tranId: string | null;
  valId: string | null;
  amount: string | null;
  currency: string | null;
  bankTranId: string | null;
  cardType: string | null;
  riskLevel: number | null;
}

export interface PaymentGateway {
  readonly name: string;
  isConfigured(): boolean;
  initSession(input: InitSessionInput): Promise<InitSessionResult>;
  /** Server-to-server Validation API for a val_id. */
  validate(valId: string): Promise<GatewayPaymentRecord | null>;
  /**
   * Every attempt the gateway knows for this tran_id. Gateways that cannot
   * search by our id (Stripe) use the stored session key instead.
   */
  queryByTranId(tranId: string, sessionKey?: string | null): Promise<GatewayPaymentRecord[]>;
}
