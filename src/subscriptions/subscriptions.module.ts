import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FarmersModule } from '../farmers/farmers.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { EntitlementService } from './entitlement.service.js';
import { FarmerSubscription } from './entities/farmer-subscription.entity.js';
import { SubscriptionPlan } from './entities/subscription-plan.entity.js';
import { PremiumGuard } from './premium.guard.js';
import { SubscriptionPaymentHandler } from './subscription-payment.handler.js';
import { SubscriptionsController } from './subscriptions.controller.js';
import { SubscriptionsService } from './subscriptions.service.js';

/** Global so analytics, reports and the chatbot can use EntitlementService / PremiumGuard. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([SubscriptionPlan, FarmerSubscription]), FarmersModule, PaymentsModule],
  controllers: [SubscriptionsController],
  providers: [SubscriptionsService, EntitlementService, PremiumGuard, SubscriptionPaymentHandler],
  exports: [SubscriptionsService, EntitlementService, PremiumGuard],
})
export class SubscriptionsModule {}
