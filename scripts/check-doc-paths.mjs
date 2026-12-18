// Checks that every "/api/..." path written in docs exists in docs/openapi.json.
// Usage: node scripts/check-doc-paths.mjs [files...]   (exit 1 when an unknown path is found)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const spec = JSON.parse(readFileSync('docs/openapi.json', 'utf8'));
const known = Object.keys(spec.paths).map((p) => new RegExp('^' + p.replace(/\{[^}]+\}/g, '[^/]+') + '$'));
const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.md') ? [p] : [];
});
const files = process.argv.length > 2 ? process.argv.slice(2) : walk('docs');
const ignore = new Set(['/api/docs', '/api/docs-json', '/api', '/api/']);
// Routes that were removed on purpose and are only mentioned as history.
const historical = new Set(['/api/admin/products/x/status']);
let bad = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/\/api(?:\/[A-Za-z0-9:_\-{}.]+)*/g)) {
    let path = m[0].replace(/[.]+$/, '');
    const prev = text[m.index - 1] ?? ' ';
    if (/[A-Za-z0-9_.]/.test(prev)) continue; // part of another URL, e.g. https://host/validator/api/...
    const next = text[m.index + m[0].length];
    const wildcard = next === '*' || (next === '/' && text[m.index + m[0].length + 1] === '*');
    if (ignore.has(path) || wildcard || /\{[^}]*$/.test(path)) continue; // wildcards like /api/x/* or /api/x/{a|b}
    path = path.replace(/:[A-Za-z]+/g, 'x');
    if (historical.has(path)) continue;
    if (!known.some((r) => r.test(path))) {
      bad += 1;
      console.log(`${file}: ${m[0]}`);
    }
  }
}
// Source files mentioned in backticks must exist (globs ending in * are checked by their folder).
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/`((?:src|test|scripts)\/[A-Za-z0-9_./*-]+)`/g)) {
    const ref = m[1].includes('*') ? m[1].slice(0, m[1].indexOf('*')).replace(/\/[^/]*$/, '') : m[1].replace(/\/$/, '');
    if (!existsSync(ref)) {
      bad += 1;
      console.log(`${file}: missing file ${m[1]}`);
    }
  }
}
console.log(bad ? `${bad} unknown path(s)` : 'All documented /api paths exist.');
process.exit(bad ? 1 : 0);
