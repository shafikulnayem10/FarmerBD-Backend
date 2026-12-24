import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { Users } from '../users/entities/users.entity.js';
import { UsersService } from '../users/users.service.js';
import { ChangePasswordDto } from './dtos/change-password.dto.js';
import { LoginDto } from './dtos/login.dto.js';
import { RegisterDto } from './dtos/register.dto.js';

export const BCRYPT_ROUNDS = 10;
// Compared against when the email does not exist, so login takes the same time
// whether or not the account exists.
const DUMMY_HASH = bcrypt.hashSync('farmerbd-timing-equaliser', BCRYPT_ROUNDS);

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async registration(dto: RegisterDto) {
    const hashPass = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);
    const user = await this.usersService.createUser({
      fullName: dto.fullName,
      email: dto.email,
      phone: dto.phone,
      role: dto.role,
      password: hashPass,
    });
    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto) {
    const user = await this.usersService.getUserByEmailWithPassword(dto.email);
    const matchPass = await bcrypt.compare(dto.password, user ? user.password : DUMMY_HASH);

    if (!user || !matchPass) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Account is suspended');
    }
    return this.buildAuthResponse(user);
  }

  /** Public shape of the signed-in user (explicit fields: never the password hash or token version). */
  async getProfile(userId: string) {
    const user = await this.loadUser(userId);
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private async loadUser(userId: string): Promise<Users> {
    const user = await this.usersService.getUserById(userId);
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    return user;
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.usersService.getUserByIdWithPassword(userId);
    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }
    const matches = await bcrypt.compare(dto.currentPassword, user.password);
    if (!matches) {
      throw new BadRequestException('Current password is incorrect');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('New password must be different from the current password');
    }
    const newHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    // Both or neither: a new password must never be saved while the old sessions stay alive.
    await this.dataSource.transaction(async (manager) => {
      await this.usersService.updatePassword(userId, newHash, manager);
      // Every other session ends; this client gets a fresh token.
      await this.usersService.bumpTokenVersion(userId, manager);
    });
    const fresh = await this.loadUser(userId);
    const { accessToken } = this.buildAuthResponse(fresh);
    return { message: 'Password changed successfully. Other sessions were logged out.', accessToken };
  }

  /** Ends every session of this user (all devices): their tokens get 401. */
  async logout(userId: string) {
    await this.usersService.bumpTokenVersion(userId);
    return { message: 'Logged out' };
  }

  private buildAuthResponse(user: Users) {
    const payload = { id: user.id, email: user.email, role: user.role, tv: user.tokenVersion ?? 0 };
    const accessToken = this.jwtService.sign(payload);
    return {
      accessToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
      },
    };
  }
}