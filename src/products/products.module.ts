import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CategoriesModule } from '../categories/categories.module.js';
import { FarmersModule } from '../farmers/farmers.module.js';
import { CatalogService } from './catalog.service.js';
import { ProductImage } from './entities/product-image.entity.js';
import { Product } from './entities/product.entity.js';
import { StockAdjustment } from './entities/stock-adjustment.entity.js';
import { FarmerProductsController } from './farmer-products.controller.js';
import { ProductImagesController } from './product-images.controller.js';
import { ProductImagesService } from './product-images.service.js';
import { ProductModerationService } from './product-moderation.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { PublicFarmersController } from './public-farmers.controller.js';
import { PublicProductScope } from './public-product-scope.js';
import { PublicProductsController } from './public-products.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Product, ProductImage, StockAdjustment]), CategoriesModule, FarmersModule],
  // Order matters: static segments (farmers/me/..., products/compare) before params.
  controllers: [
    FarmerProductsController,
    PublicProductsController,
    ProductsController,
    ProductImagesController,
    PublicFarmersController,
  ],
  providers: [ProductsService, CatalogService, ProductImagesService, PublicProductScope, ProductModerationService],
  exports: [ProductsService, CatalogService, PublicProductScope, ProductModerationService],
})
export class ProductsModule {}
