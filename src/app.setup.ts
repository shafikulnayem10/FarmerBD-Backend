import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Express } from 'express';
import helmet from 'helmet';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor.js';
import { TimingInterceptor } from './common/interceptors/timing.interceptor.js';
import { buildValidationPipe } from './common/pipes/validation.js';
import { setupSwagger } from './openapi.js';

/** Shared by main.ts and the e2e tests so both run the same pipeline. */
export function configureApp(app: NestExpressApplication): void {
  const configService = app.get(ConfigService);

  // Trust exactly one proxy hop (Render). `true` would let clients spoof
  // X-Forwarded-For and dodge the IP-based rate limit.
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.enableCors({
    origin: configService.get<string>('FRONTEND_URL'),
    credentials: true,
  });
  app.useGlobalPipes(buildValidationPipe());
  app.useGlobalInterceptors(new TimingInterceptor(), new ResponseEnvelopeInterceptor());
  app.useGlobalFilters(new GlobalExceptionFilter());

  // Swagger UI (/api/docs) and spec (/api/docs-json): on by default except in production.
  const swaggerFlag = configService.get<boolean | string>('SWAGGER_ENABLED');
  const swaggerOn =
    swaggerFlag === undefined ? configService.get<string>('NODE_ENV') !== 'production' : swaggerFlag === true || swaggerFlag === 'true';
  if (swaggerOn) {
    setupSwagger(app);
  }

  const express = app.getHttpAdapter().getInstance() as Express;
  express.get('/', (_req, res) => res.redirect('/api'));
}
