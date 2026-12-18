import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { Role } from '../common/enums/role.enum.js';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { isBdPhone, normalizeBdPhone } from '../common/utils/phone.js';
import { isStrongPassword } from '../common/validators/password.decorator.js';
import { Users } from '../users/entities/users.entity.js';
import { UsersService } from '../users/users.service.js';

/**
 * Creates the first ADMIN from ADMIN_* environment variables. Kept at boot (not
 * in a migration) because it needs a password from the environment. Reference
 * data (categories, districts, settings, plans) is seeded by migration 0002.
 */
@Injectable()
export class AdminSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger('AdminSeed');

  constructor(
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
    private readonly usersService: UsersService,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    const admins = await this.userRepo.count({ where: { role: Role.ADMIN } });
    if (admins > 0) {
      return;
    }

    const email = this.configService.get<string>('ADMIN_EMAIL');
    const phone = normalizeBdPhone(this.configService.get<string>('ADMIN_PHONE'));
    const password = this.configService.get<string>('ADMIN_PASSWORD');
    if (!email || !phone || !password) {
      this.logger.warn(
        'No Admin account exists. Set ADMIN_EMAIL, ADMIN_PHONE and ADMIN_PASSWORD to create one.',
      );
      return;
    }
    if (!isBdPhone(phone) || !isStrongPassword(password)) {
      this.logger.warn(
        'ADMIN_PHONE must be a Bangladesh mobile number and ADMIN_PASSWORD must be 8-72 characters with a letter and a number. Admin was not created.',
      );
      return;
    }

    try {
      await this.usersService.createUser({
        fullName: this.configService.get<string>('ADMIN_NAME') || 'System Admin',
        email: email.trim().toLowerCase(),
        phone: phone as string,
        password: await bcrypt.hash(password, 10),
        role: Role.ADMIN,
      });
      this.logger.log('Admin account created from ADMIN_* settings');
    } catch (error) {
      // Another instance may have created it at the same moment.
      if (!isUniqueViolation(error) && !(error instanceof Error && /already registered/.test(error.message))) {
        throw error;
      }
    }
  }
}
