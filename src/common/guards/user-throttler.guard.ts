import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ThrottlerGuard, type ThrottlerModuleOptions, type ThrottlerStorage } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { InjectThrottlerOptions, InjectThrottlerStorage } from '@nestjs/throttler';

/**
 * Counts requests per signed-in user (verified JWT) and per IP otherwise, so
 * many users behind one NAT do not share a limit. Runs before JwtGuard, so the
 * token is verified here; an invalid token falls back to the IP.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {
    super(options, storageService, reflector);
  }

  protected override async getTracker(request: Record<string, any>): Promise<string> {
    const header = request.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      try {
        const payload = await this.jwtService.verifyAsync<{ id?: string }>(header.slice(7));
        if (payload?.id) {
          return `user:${payload.id}`;
        }
      } catch {
        // fall through to IP
      }
    }
    return `ip:${request.ip ?? 'unknown'}`;
  }
}
