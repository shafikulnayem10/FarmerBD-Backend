import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FarmersModule } from '../farmers/farmers.module.js';
import { Order } from '../orders/entities/order.entity.js';
import { OrdersModule } from '../orders/orders.module.js';
import { FarmerOrdersController } from './farmer-orders.controller.js';
import { FarmerOrdersService } from './farmer-orders.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Order]), FarmersModule, OrdersModule],
  controllers: [FarmerOrdersController],
  providers: [FarmerOrdersService],
})
export class FarmerOrdersModule {}
