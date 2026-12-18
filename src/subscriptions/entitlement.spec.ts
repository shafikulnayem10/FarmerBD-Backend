import { EntitlementService } from './entitlement.service.js';

function memoryCache() {
  const store = new Map<string, unknown>();
  return {
    store,
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => void store.set(key, value),
    del: async (key: string) => void store.delete(key),
  };
}

describe('EntitlementService (premium decided by dates)', () => {
  it('is premium while an ACTIVE row covers now, and caches the answer', async () => {
    const query = vi.fn(async () => [{ until: new Date(Date.now() + 86_400_000).toISOString() }]);
    const service = new EntitlementService({ query } as never, memoryCache() as never);
    await expect(service.isPremium('f1')).resolves.toBe(true);
    await expect(service.isPremium('f1')).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(1);
    expect((query.mock.calls[0] as unknown[])[0]).toMatch(/starts_at <= now\(\) AND expires_at > now\(\)/);
  });

  it('is FREE when no row covers now', async () => {
    const service = new EntitlementService({ query: async () => [{ until: null }] } as never, memoryCache() as never);
    await expect(service.isPremium('f1')).resolves.toBe(false);
  });

  it('a cached coverage that has passed counts as expired without waiting for the sweep', async () => {
    const cache = memoryCache();
    cache.store.set('premium:f1', { until: Date.now() - 1 });
    const query = vi.fn();
    const service = new EntitlementService({ query } as never, cache as never);
    await expect(service.isPremium('f1')).resolves.toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it('invalidate() forces a fresh lookup', async () => {
    const cache = memoryCache();
    const query = vi.fn(async () => [{ until: null }]);
    const service = new EntitlementService({ query } as never, cache as never);
    await service.isPremium('f1');
    await service.invalidate('f1');
    await service.isPremium('f1');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('users without a farmer profile are never premium', async () => {
    const service = new EntitlementService({ query: async () => [] } as never, memoryCache() as never);
    await expect(service.isPremiumUser('buyer-user')).resolves.toBe(false);
  });
});
