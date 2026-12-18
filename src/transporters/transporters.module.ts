import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeliveriesModule } from '../deliveries/deliveries.module.js';
import { TransporterProfile } from './entities/transporter-profile.entity.js';
import { TransportersController } from './transporters.controller.js';
import { TransportersService } from './transporters.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([TransporterProfile]), DeliveriesModule],
  controllers: [TransportersController],
  providers: [TransportersService],
  exports: [TypeOrmModule, TransportersService],
})
export class TransportersModule {}
