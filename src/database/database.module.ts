import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildDataSourceOptions } from './db-options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const keys = [
          'DATABASE_URL',
          'DATABASE_HOST',
          'DATABASE_PORT',
          'DATABASE_USERNAME',
          'DATABASE_PASSWORD',
          'DATABASE_NAME',
          'DATABASE_SSL',
          'DATABASE_POOL_MAX',
          'DATABASE_QUERY_TIMEOUT_MS',
        ];
        const env: Record<string, string | number | boolean | undefined> = {};
        for (const key of keys) {
          env[key] = configService.get(key);
        }
        return {
          ...buildDataSourceOptions(env),
          // Migrations are applied by `npm run migration:run[:prod]`, never on boot.
          migrations: [],
          autoLoadEntities: true,
          retryAttempts: 3,
          retryDelay: 2000,
        };
      },
    }),
  ],
})
export class DatabaseModule {}
