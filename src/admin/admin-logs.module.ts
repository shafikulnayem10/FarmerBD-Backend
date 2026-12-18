import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminLogsService } from './admin-logs.service.js';
import { AdminActionLog } from './entities/admin-action-log.entity.js';

/** Global so every module can write admin audit entries in its own transaction. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([AdminActionLog])],
  providers: [AdminLogsService],
  exports: [AdminLogsService],
})
export class AdminLogsModule {}
