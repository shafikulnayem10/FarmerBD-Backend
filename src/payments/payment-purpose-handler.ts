import type { EntityManager } from 'typeorm';
import type { PaymentTransaction } from './entities/payment-transaction.entity.js';

export interface SuccessOutcome {
  /** false when the thing being paid for is gone (expired/cancelled): money must be refunded. */
  accepted: boolean;
  note?: string;
}

/**
 * Business logic for one payment purpose (checkout, subscription). Handlers
 * register themselves in onModuleInit, so the payments module never imports
 * orders or subscriptions (Stage 2 section 5.2).
 */
export interface PaymentPurposeHandler {
  onSucceeded(manager: EntityManager, tx: PaymentTransaction): Promise<SuccessOutcome>;
  onFailed(manager: EntityManager, tx: PaymentTransaction): Promise<void>;
  onExpired(manager: EntityManager, tx: PaymentTransaction): Promise<void>;
  /** Query string for the frontend result page, e.g. `group=CHK-...`. */
  resultQuery(manager: EntityManager, tx: PaymentTransaction): Promise<string>;
}
