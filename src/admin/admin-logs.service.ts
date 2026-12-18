import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AdminAction } from '../common/enums/admin-action.enum.js';
import { AdminActionLog } from './entities/admin-action-log.entity.js';

@Injectable()
export class AdminLogsService {
  /** Written with the caller's manager so the audit row commits with the change. */
  async log(
    manager: EntityManager,
    adminId: string,
    action: AdminAction,
    resourceType: string,
    resourceId: string,
    reason?: string | null,
  ) {
    await manager.insert(AdminActionLog, {
      adminId,
      action,
      resourceType,
      resourceId,
      reason: reason ?? null,
    });
  }
}
