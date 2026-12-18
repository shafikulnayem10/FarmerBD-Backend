import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { EntitlementService } from './entitlement.service.js';

export const REQUIRES_PREMIUM = 'requiresPremium';

/** Use together with JwtGuard + RolesGuard(FARMER) and PremiumGuard. */
export const RequiresPremium = () => SetMetadata(REQUIRES_PREMIUM, true);

@Injectable()
export class PremiumGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly entitlement: EntitlementService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<boolean>(REQUIRES_PREMIUM, [context.getHandler(), context.getClass()]);
    if (!required) return true;
    const request = context.switchToHttp().getRequest<{ user?: { id: string } }>();
    if (request.user && (await this.entitlement.isPremiumUser(request.user.id))) {
      return true;
    }
    const frontend = (this.config.get<string>('FRONTEND_URL') ?? '').replace(/\/$/, '');
    throw new ForbiddenException({
      message: 'This feature needs a FarmerBD Premium subscription',
      code: 'PREMIUM_REQUIRED',
      upgradeUrl: `${frontend}/subscription`,
    });
  }
}
