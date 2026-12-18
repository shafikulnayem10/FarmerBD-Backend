import { Injectable, OnModuleInit } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PaymentPurpose } from '../common/enums/payment.enums.js';
import type { PaymentTransaction } from '../payments/entities/payment-transaction.entity.js';
import type { PaymentPurposeHandler, SuccessOutcome } from '../payments/payment-purpose-handler.js';
import { PaymentsService } from '../payments/payments.service.js';
import { SubscriptionsService } from './subscriptions.service.js';

@Injectable()
export class SubscriptionPaymentHandler implements PaymentPurposeHandler, OnModuleInit {
  constructor(
    private readonly payments: PaymentsService,
    private readonly subscriptions: SubscriptionsService,
  ) {}

  onModuleInit() {
    this.payments.registerHandler(PaymentPurpose.SUBSCRIPTION, this);
  }

  async onSucceeded(manager: EntityManager, tx: PaymentTransaction): Promise<SuccessOutcome> {
    if (!tx.farmerSubscriptionId) return { accepted: false, note: 'no subscription linked' };
    return this.subscriptions.activate(manager, tx.farmerSubscriptionId);
  }

  async onFailed(manager: EntityManager, tx: PaymentTransaction) {
    if (tx.farmerSubscriptionId) await this.subscriptions.markPaymentFailed(manager, tx.farmerSubscriptionId);
  }

  async onExpired(manager: EntityManager, tx: PaymentTransaction) {
    if (tx.farmerSubscriptionId) await this.subscriptions.markPaymentFailed(manager, tx.farmerSubscriptionId);
  }

  async resultQuery(_manager: EntityManager, tx: PaymentTransaction) {
    return tx.farmerSubscriptionId ? `subscription=${tx.farmerSubscriptionId}` : 'status=unknown';
  }
}
