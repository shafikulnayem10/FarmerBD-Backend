import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Delivery } from '../deliveries/entities/delivery.entity.js';
import { ProductsModule } from '../products/products.module.js';
import { CheckoutGroup } from './entities/checkout-group.entity.js';
import { OrderItem } from './entities/order-item.entity.js';
import { OrderStatusHistory } from './entities/order-status-history.entity.js';
import { Order } from './entities/order.entity.js';
import { OrderLifecycleService } from './order-lifecycle.service.js';
import { OrdersQueryService } from './orders-query.service.js';
import { OrdersController } from './orders.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem, OrderStatusHistory, CheckoutGroup, Delivery]),
    ProductsModule,
  ],
  controllers: [OrdersController],
  providers: [OrderLifecycleService, OrdersQueryService],
  exports: [TypeOrmModule, OrderLifecycleService, OrdersQueryService],
})
export class OrdersModule {}
