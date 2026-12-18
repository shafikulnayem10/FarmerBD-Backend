import { writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../app.module.js';
import { buildOpenApiDocument } from '../../openapi.js';
import { loadDotEnv } from '../db-options.js';

/**
 * npm run openapi:export -> docs/openapi.json
 * Boots the compiled app (so the Swagger plugin's DTO metadata is present)
 * with background jobs off, builds the spec, writes it and exits.
 * Needs a reachable database (it only connects; it runs no migrations).
 */
async function main() {
  loadDotEnv();
  process.env.JOBS_ENABLED = 'false';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['error'] });
  app.setGlobalPrefix('api');
  const document = buildOpenApiDocument(app);
  const out = process.argv[2] ?? 'docs/openapi.json';
  writeFileSync(out, `${JSON.stringify(document, null, 2)}\n`);
  const operations = Object.values(document.paths).reduce((n, item) => n + Object.keys(item).length, 0);
  console.log(`Wrote ${out}: ${Object.keys(document.paths).length} paths, ${operations} operations.`);
  await app.close();
}

main().catch((error: unknown) => {
  console.error('openapi:export failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
