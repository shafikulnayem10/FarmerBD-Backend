import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * One config, five projects (run one with `vitest run --project <name>`):
 *   unit         src/**\/*.spec.ts            no database, no network
 *   integration  test/integration/*.int-spec.ts  real PostgreSQL (TEST_DATABASE_URL)
 *   e2e          test/*.e2e-spec.ts (workflows) real PostgreSQL
 *   security     test/security + rate-limit     real PostgreSQL
 *   contract     test/contract.e2e-spec.ts      real PostgreSQL
 *
 * Database projects share ONE throwaway database, so they run one after another
 * (groupOrder) and one file at a time (fileParallelism: false).
 * test/support/app.ts refuses any database that is not local and named *test*.
 */
const plugins = [swc.vite({ module: { type: 'es6' } })];
const dbProject = (name: string, include: string[], order: number, exclude: string[] = []) => ({
  plugins,
  resolve: { tsconfigPaths: true },
  test: {
    name,
    globals: true,
    root: './',
    include,
    exclude,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    sequence: { groupOrder: order },
  },
});

export default defineConfig({
  test: {
    projects: [
      {
        plugins,
        resolve: { tsconfigPaths: true },
        test: { name: 'unit', globals: true, root: './', include: ['src/**/*.spec.ts'], sequence: { groupOrder: 0 } },
      },
      dbProject('integration', ['test/integration/**/*.int-spec.ts'], 1),
      dbProject('e2e', ['test/*.e2e-spec.ts'], 2, ['test/security.e2e-spec.ts', 'test/rate-limit.e2e-spec.ts', 'test/contract.e2e-spec.ts']),
      dbProject('security', ['test/security.e2e-spec.ts', 'test/rate-limit.e2e-spec.ts'], 3),
      dbProject('contract', ['test/contract.e2e-spec.ts'], 4),
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/database/migrations/**', 'src/main.ts', 'src/database/scripts/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html', 'lcov'],
      reportsDirectory: 'docs/testing/coverage',
    },
  },
});
