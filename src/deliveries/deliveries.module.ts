import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersModule } from '../orders/orders.module.js';
import { TransporterProfile } from '../transporters/entities/transporter-profile.entity.js';
import { DeliveriesController } from './deliveries.controller.js';
import { DeliveriesService } from './deliveries.service.js';
import { Delivery } from './entities/delivery.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Delivery, TransporterProfile]), OrdersModule],
  controllers: [DeliveriesController],
  providers: [DeliveriesService],
  exports: [TypeOrmModule, DeliveriesService],
})
export class DeliveriesModule {}
