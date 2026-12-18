export enum PaymentMethod {
  CASH_ON_DELIVERY = 'CASH_ON_DELIVERY',
  /** Kept for the switchable SSLCommerz provider (PAYMENT_PROVIDER=sslcommerz). */
  SSLCOMMERZ = 'SSLCOMMERZ',
  /** Stripe Checkout, test mode only (default online method). */
  STRIPE = 'STRIPE',
}

export const ONLINE_PAYMENT_METHODS: readonly PaymentMethod[] = [PaymentMethod.SSLCOMMERZ, PaymentMethod.STRIPE];

/** Payment state of one order (one farmer's part of a checkout). */
export enum OrderPaymentStatus {
  UNPAID = 'UNPAID',
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
  REFUND_PENDING = 'REFUND_PENDING',
  REFUNDED = 'REFUNDED',
}

/** Payment state of a whole checkout group (one payment for many orders). */
export enum CheckoutPaymentStatus {
  UNPAID = 'UNPAID',
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
}

export enum PaymentTransactionStatus {
  INITIATED = 'INITIATED',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
}

export enum PaymentPurpose {
  ORDER_CHECKOUT = 'ORDER_CHECKOUT',
  SUBSCRIPTION = 'SUBSCRIPTION',
}

export enum PaymentEventSource {
  SUCCESS = 'SUCCESS',
  FAIL = 'FAIL',
  CANCEL = 'CANCEL',
  IPN = 'IPN',
  VALIDATION = 'VALIDATION',
  QUERY = 'QUERY',
}

export enum RefundStatus {
  PENDING = 'PENDING',
  REFUNDED = 'REFUNDED',
}
