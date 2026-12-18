import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Stripe webhooks are verified against the exact raw request body.
    rawBody: true,
  });
  configureApp(app);

  const configService = app.get(ConfigService);
  app.enableShutdownHooks();

  const port = configService.get<number>('PORT', 3000);
  await app.listen(port);
  Logger.log(`API running on port ${port} under /api`, 'Bootstrap');
}

void bootstrap();
