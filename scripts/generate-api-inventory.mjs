// Generates the endpoint tables from docs/openapi.json (npm run docs:api).
// Writes docs/05-backend/API_ENDPOINT_INVENTORY.md and the "All routes" table in docs/API.md.
import { readFileSync, writeFileSync } from 'node:fs';

const spec = JSON.parse(readFileSync('docs/openapi.json', 'utf8'));
const schemas = spec.components?.schemas ?? {};
const colon = (p) => p.replace(/\{([^}]+)\}/g, ':$1');

function access(op) {
  const line = (op.description ?? '').split('\n').find((l) => l.startsWith('**Access:**')) ?? '';
  const who = line.replace('**Access:**', '').replace(/\s+$/, '').trim();
  const premium = (op.description ?? '').includes('**Premium only**');
  return `${who}${premium ? ' (PREMIUM)' : ''}`;
}

function bodyFields(op) {
  const ref = op.requestBody?.content?.['application/json']?.schema?.$ref
    ?? op.requestBody?.content?.['multipart/form-data']?.schema?.$ref;
  if (op.requestBody?.content?.['multipart/form-data'] && !ref) return 'multipart file';
  if (!ref) return '';
  const schema = schemas[ref.split('/').pop()];
  if (!schema?.properties) return '';
  const required = new Set(schema.required ?? []);
  return Object.keys(schema.properties).map((k) => (required.has(k) ? `**${k}**` : k)).join(', ');
}

function queryFields(op) {
  return (op.parameters ?? []).filter((p) => p.in === 'query').map((p) => p.name).join(', ');
}

const rows = [];
for (const [path, item] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(item)) {
    rows.push({ method: method.toUpperCase(), path: colon(path), tag: op.tags?.[0] ?? 'other', access: access(op), body: bodyFields(op), query: queryFields(op) });
  }
}
rows.sort((a, b) => a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));

const tags = [...new Set(rows.map((r) => r.tag))];
let inv = `# API endpoint inventory\n\n`;
inv += `Generated from \`docs/openapi.json\` by \`npm run docs:api\` - do not edit by hand.\n`;
inv += `${rows.length} operations. Base URL \`http://localhost:3000\` locally. **Bold** body fields are required.\n`;
inv += `Live, interactive version: \`/api/docs\` (Swagger UI) when the server runs.\n\n`;
inv += `| Group | Operations |\n|---|---|\n${tags.map((t) => `| ${t} | ${rows.filter((r) => r.tag === t).length} |`).join('\n')}\n`;
for (const tag of tags) {
  inv += `\n## ${tag}\n\n| Method | Path | Access | Body fields | Query parameters |\n|---|---|---|---|---|\n`;
  for (const r of rows.filter((x) => x.tag === tag)) {
    inv += `| ${r.method} | \`${r.path}\` | ${r.access} | ${r.body} | ${r.query} |\n`;
  }
}
writeFileSync('docs/05-backend/API_ENDPOINT_INVENTORY.md', inv);

const apiMd = readFileSync('docs/API.md', 'utf8');
const marker = '## All routes';
const start = apiMd.indexOf(marker);
const table = `${marker}\n\nGenerated from \`docs/openapi.json\` (\`npm run docs:api\`). Details per route: [05-backend/API_ENDPOINT_INVENTORY.md](05-backend/API_ENDPOINT_INVENTORY.md).\n\n| Method | Path | Access |\n|---|---|---|\n${rows.map((r) => `| ${r.method} | \`${r.path}\` | ${r.access} |`).join('\n')}\n\n${rows.length} operations.\n`;
writeFileSync('docs/API.md', `${start >= 0 ? apiMd.slice(0, start) : `${apiMd}\n`}${table}`);
console.log(`Wrote ${rows.length} operations in ${tags.length} groups.`);
