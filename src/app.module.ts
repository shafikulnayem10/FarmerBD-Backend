import { CacheModule } from '@nestjs/cache-manager';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { DiscoveryModule } from '@nestjs/core';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AdminLogsModule } from './admin/admin-logs.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BuyerOrdersModule } from './buyer-orders/buyer-orders.module.js';
import { BuyersModule } from './buyers/buyers.module.js';
import { CartModule } from './cart/cart.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { UserThrottlerGuard } from './common/guards/user-throttler.guard.js';
import { LoggerMiddleware } from './common/middleware/logger.middleware.js';
import { RequestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { envValidationSchema } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { DeliveriesModule } from './deliveries/deliveries.module.js';
import { FarmerOrdersModule } from './farmer-orders/farmer-orders.module.js';
import { FarmersModule } from './farmers/farmers.module.js';
import { HealthModule } from './health/health.module.js';
import { MediaModule } from './media/media.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { ProductReportsModule } from './product-reports/product-reports.module.js';
import { ProductsModule } from './products/products.module.js';
import { ReviewsModule } from './reviews/reviews.module.js';
import { RootController } from './root/root.controller.js';
import { SubscriptionsModule } from './subscriptions/subscriptions.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { ChatbotModule } from './chatbot/chatbot.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { TransportersModule } from './transporters/transporters.module.js';
import { UsersModule } from './users/users.module.js';
import { WishlistModule } from './wishlist/wishlist.module.js';

@Module({
  imports: [
    DiscoveryModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validationSchema: envValidationSchema,
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
        skipIf: () => config.get<boolean>('THROTTLE_DISABLED') === true,
      }),
    }),
    // In-memory cache (no Redis): categories, related products, review summaries, analytics.
    CacheModule.register({ isGlobal: true }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    AdminLogsModule,
    NotificationsModule,
    MediaModule,
    HealthModule,
    UsersModule,
    AuthModule,
    FarmersModule,
    CategoriesModule,
    // ProductsModule holds farmers/me/products before the public farmers/:farmerId routes.
    ProductsModule,
    BuyersModule,
    OrdersModule,
    PaymentsModule,
    FarmerOrdersModule,
    CartModule,
    BuyerOrdersModule,
    PricingModule,
    DeliveriesModule,
    TransportersModule,
    ReviewsModule,
    WishlistModule,
    ProductReportsModule,
    SubscriptionsModule,
    AnalyticsModule,
    ReportsModule,
    ChatbotModule,
    JobsModule,
    AdminModule,
  ],
  controllers: [RootController],
  providers: [{ provide: APP_GUARD, useClass: UserThrottlerGuard }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware, LoggerMiddleware).forRoutes('*path');
  }
}
