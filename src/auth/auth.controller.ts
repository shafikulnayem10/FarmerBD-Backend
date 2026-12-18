import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AUTH_LIMIT, REGISTER_LIMIT } from '../common/throttle/limits.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto } from './dtos/change-password.dto.js';
import { LoginDto } from './dtos/login.dto.js';
import { RegisterDto } from './dtos/register.dto.js';
import { JwtGuard } from './jwtGuard.guard.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @Throttle(REGISTER_LIMIT)
  async register(@Body() dto: RegisterDto) {
    return await this.authService.registration(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle(AUTH_LIMIT)
  async login(@Body() dto: LoginDto) {
    return await this.authService.login(dto);
  }

  @Get('me')
  @UseGuards(JwtGuard)
  async getProfile(@CurrentUser('id') userId: string) {
    return await this.authService.getProfile(userId);
  }

  /** Logs the user out on every device (stateless JWT + token version). */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtGuard)
  async logout(@CurrentUser('id') userId: string) {
    return await this.authService.logout(userId);
  }

  @Patch('password')
  @UseGuards(JwtGuard)
  @Throttle(AUTH_LIMIT)
  async changePassword(@CurrentUser('id') userId: string, @Body() dto: ChangePasswordDto) {
    return await this.authService.changePassword(userId, dto);
  }
}
