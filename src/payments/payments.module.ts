import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminPaymentsController } from './admin-payments.controller.js';
import { PaymentEvent } from './entities/payment-event.entity.js';
import { PaymentTransaction } from './entities/payment-transaction.entity.js';
import { PAYMENT_GATEWAY } from './gateway/payment-gateway.interface.js';
import { SslcommerzGateway } from './gateway/sslcommerz.gateway.js';
import { StripeGateway } from './gateway/stripe.gateway.js';
import { PaymentCallbacksController } from './payment-callbacks.controller.js';
import { PaymentsService } from './payments.service.js';
import { StripeCallbacksController } from './stripe-callbacks.controller.js';

/** Knows nothing about orders or subscriptions: their handlers register here. */
@Module({
  imports: [TypeOrmModule.forFeature([PaymentTransaction, PaymentEvent])],
  controllers: [StripeCallbacksController, PaymentCallbacksController, AdminPaymentsController],
  providers: [
    {
      // PAYMENT_PROVIDER picks the gateway: stripe (default, test mode) or sslcommerz.
      provide: PAYMENT_GATEWAY,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        config.get<string>('PAYMENT_PROVIDER') === 'sslcommerz' ? new SslcommerzGateway(config) : new StripeGateway(config),
    },
    PaymentsService,
  ],
  exports: [PaymentsService],
})
export class PaymentsModule {}
