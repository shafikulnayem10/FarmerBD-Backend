import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BuyersModule } from '../buyers/buyers.module.js';
import { ProductsModule } from '../products/products.module.js';
import { ProductReport } from './entities/product-report.entity.js';
import { ProductReportsController } from './product-reports.controller.js';
import { ProductReportsService } from './product-reports.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([ProductReport]), BuyersModule, ProductsModule],
  controllers: [ProductReportsController],
  providers: [ProductReportsService],
})
export class ProductReportsModule {}
