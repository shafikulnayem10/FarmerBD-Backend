import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BuyersModule } from '../buyers/buyers.module.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrdersModule } from '../orders/orders.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { ProductsModule } from '../products/products.module.js';
import { BuyerOrdersController } from './buyer-orders.controller.js';
import { BuyerOrdersService } from './buyer-orders.service.js';
import { CheckoutPaymentHandler } from './checkout-payment.handler.js';
import { CheckoutService } from './checkout.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Order]), BuyersModule, ProductsModule, OrdersModule, PricingModule, PaymentsModule],
  controllers: [BuyerOrdersController],
  providers: [BuyerOrdersService, CheckoutService, CheckoutPaymentHandler],
  exports: [BuyerOrdersService, CheckoutService],
})
export class BuyerOrdersModule {}
