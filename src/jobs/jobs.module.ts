import { Module } from '@nestjs/common';
import { BuyerOrdersModule } from '../buyer-orders/buyer-orders.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { JobsService } from './jobs.service.js';

@Module({
  imports: [BuyerOrdersModule, OrdersModule],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
