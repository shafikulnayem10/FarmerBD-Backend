import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../common/enums/role.enum.js';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { PremiumGuard, REQUIRES_PREMIUM } from '../subscriptions/premium.guard.js';
import { JwtStrategy } from './jwtStrategy.strategy.js';
import { RolesGuard } from './roles/roles/roles.guard.js';

function contextFor(user: unknown, meta: Record<string, unknown> = {}): { ctx: ExecutionContext; reflector: Reflector } {
  const handler = () => undefined;
  const cls = class {};
  for (const [key, value] of Object.entries(meta)) Reflect.defineMetadata(key, value, handler);
  const ctx = {
    getHandler: () => handler,
    getClass: () => cls,
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
  return { ctx, reflector: new Reflector() };
}

describe('RolesGuard', () => {
  it('allows any authenticated user when no @Roles is set', () => {
    const { ctx, reflector } = contextFor({ id: 'u', role: Role.BUYER });
    expect(new RolesGuard(reflector).canActivate(ctx)).toBe(true);
  });

  it('allows a listed role and blocks every other role', () => {
    for (const role of [Role.FARMER, Role.BUYER, Role.TRANSPORTER, Role.ADMIN]) {
      const { ctx, reflector } = contextFor({ id: 'u', role }, { roles: [Role.ADMIN] });
      expect(new RolesGuard(reflector).canActivate(ctx)).toBe(role === Role.ADMIN);
    }
  });

  it('blocks when there is no user on the request', () => {
    const { ctx, reflector } = contextFor(undefined, { roles: [Role.FARMER] });
    expect(new RolesGuard(reflector).canActivate(ctx)).toBe(false);
  });
});

describe('PremiumGuard', () => {
  const config = { get: (key: string) => (key === 'FRONTEND_URL' ? 'https://app.example.com/' : undefined) };

  it('passes routes that are not marked premium without a lookup', async () => {
    const entitlement = { isPremiumUser: vi.fn() };
    const { ctx, reflector } = contextFor({ id: 'u' });
    await expect(new PremiumGuard(reflector, entitlement as never, config as never).canActivate(ctx)).resolves.toBe(true);
    expect(entitlement.isPremiumUser).not.toHaveBeenCalled();
  });

  it('passes premium farmers', async () => {
    const { ctx, reflector } = contextFor({ id: 'u' }, { [REQUIRES_PREMIUM]: true });
    const guard = new PremiumGuard(reflector, { isPremiumUser: async () => true } as never, config as never);
    await expect(guard.canActivate(ctx)).resolves.toBe(true);
  });

  it('answers 403 PREMIUM_REQUIRED with an upgrade link for FREE farmers', async () => {
    const { ctx, reflector } = contextFor({ id: 'u' }, { [REQUIRES_PREMIUM]: true });
    const guard = new PremiumGuard(reflector, { isPremiumUser: async () => false } as never, config as never);
    const error = await guard.canActivate(ctx).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ForbiddenException);
    expect((error as ForbiddenException).getResponse()).toMatchObject({
      code: 'PREMIUM_REQUIRED',
      upgradeUrl: 'https://app.example.com/subscription',
    });
  });
});

describe('JwtStrategy.validate (session rules)', () => {
  const config = { getOrThrow: () => 'x'.repeat(40) };
  const make = (user: unknown) => new JwtStrategy(config as never, { getUserById: async () => user } as never);
  const active = { id: 'u1', email: 'a@example.com', role: Role.BUYER, status: UserStatus.ACTIVE, tokenVersion: 2 };

  it('accepts a token whose version matches the user', async () => {
    await expect(make(active).validate({ id: 'u1', email: 'a@example.com', role: Role.BUYER, tv: 2 })).resolves.toEqual({
      id: 'u1',
      email: 'a@example.com',
      role: Role.BUYER,
    });
  });

  it('takes the role from the database, not from the token', async () => {
    const result = await make(active).validate({ id: 'u1', email: 'a@example.com', role: Role.ADMIN, tv: 2 });
    expect(result.role).toBe(Role.BUYER);
  });

  it('rejects tokens issued before logout or password change', async () => {
    await expect(make(active).validate({ id: 'u1', email: 'a', role: Role.BUYER, tv: 1 })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('treats tokens without a version as version 0', async () => {
    const fresh = { ...active, tokenVersion: 0 };
    await expect(make(fresh).validate({ id: 'u1', email: 'a', role: Role.BUYER })).resolves.toBeTruthy();
    await expect(make(active).validate({ id: 'u1', email: 'a', role: Role.BUYER })).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects deleted users (401) and suspended users (403)', async () => {
    await expect(make(null).validate({ id: 'x', email: 'a', role: Role.BUYER })).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      make({ ...active, status: UserStatus.SUSPENDED }).validate({ id: 'u1', email: 'a', role: Role.BUYER, tv: 2 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
