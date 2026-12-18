// npm run test:all - every safe automated test, with coverage and machine-readable results.
// Writes docs/testing/results/{results.json,junit.xml} and docs/testing/coverage/.
// Database suites need TEST_DATABASE_URL = a LOCAL PostgreSQL database whose name contains "test".
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
let safe = false;
try {
  const u = new URL(url ?? '');
  safe = ['localhost', '127.0.0.1', '::1'].includes(u.hostname) && /test/i.test(u.pathname);
} catch {
  safe = false;
}
if (!safe) {
  console.error(
    'test:all needs TEST_DATABASE_URL pointing at a LOCAL throwaway database whose name contains "test",\n' +
      'for example: postgres://postgres@localhost:5432/farmerbd_test\n' +
      'It will be wiped. Never point it at Neon or your FarmerBD_DB. Unit tests alone: npm run test:unit',
  );
  process.exit(2);
}
mkdirSync('docs/testing/results', { recursive: true });
const args = [
  'vitest', 'run', '--coverage',
  '--reporter=default',
  '--reporter=json', '--outputFile.json=docs/testing/results/results.json',
  '--reporter=junit', '--outputFile.junit=docs/testing/results/junit.xml',
];
const result = spawnSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
process.exit(result.status ?? 1);
