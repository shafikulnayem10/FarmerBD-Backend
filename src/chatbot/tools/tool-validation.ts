import type { ToolParameters } from '../llm/llm-provider.interface.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export type ValidationResult = { ok: true; value: Record<string, unknown> } | { ok: false; error: string };

/**
 * Strict check of model-supplied tool arguments against the tool's schema.
 * Unknown keys are rejected, so a model cannot slip in userId/farmerId:
 * identity only ever comes from the JWT-based ToolContext.
 */
export function validateToolArgs(schema: ToolParameters, raw: unknown): ValidationResult {
  const input = raw === undefined || raw === null ? {} : raw;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'arguments must be a JSON object' };
  }
  const args = input as Record<string, unknown>;
  const value: Record<string, unknown> = {};
  for (const key of Object.keys(args)) {
    if (!(key in schema.properties)) return { ok: false, error: `unknown argument "${key}"` };
  }
  for (const key of schema.required ?? []) {
    if (args[key] === undefined || args[key] === null || args[key] === '') return { ok: false, error: `missing argument "${key}"` };
  }
  for (const [key, prop] of Object.entries(schema.properties)) {
    let v = args[key];
    if (v === undefined || v === null || v === '') continue;
    if (prop.type === 'integer' || prop.type === 'number') {
      if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) v = Number(v);
      if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, error: `"${key}" must be a number` };
      if (prop.type === 'integer' && !Number.isInteger(v)) return { ok: false, error: `"${key}" must be an integer` };
      if (prop.minimum !== undefined && v < prop.minimum) return { ok: false, error: `"${key}" must be >= ${prop.minimum}` };
      if (prop.maximum !== undefined && v > prop.maximum) return { ok: false, error: `"${key}" must be <= ${prop.maximum}` };
    } else if (prop.type === 'boolean') {
      if (v === 'true' || v === 'false') v = v === 'true';
      if (typeof v !== 'boolean') return { ok: false, error: `"${key}" must be true or false` };
    } else {
      if (typeof v !== 'string') return { ok: false, error: `"${key}" must be a string` };
      v = v.trim();
      const text = v as string;
      if (text.length > (prop.maxLength ?? 200)) return { ok: false, error: `"${key}" is too long` };
      if (prop.enum && !prop.enum.includes(text)) return { ok: false, error: `"${key}" must be one of ${prop.enum.join(', ')}` };
      if (prop.format === 'uuid' && !UUID.test(text)) return { ok: false, error: `"${key}" must be an id` };
      if (prop.format === 'date' && !DATE.test(text)) return { ok: false, error: `"${key}" must be YYYY-MM-DD` };
    }
    value[key] = v;
  }
  return { ok: true, value };
}

const PRIVATE_KEY = /phone|email|password|token|secret|address|nid|licen[cs]e|bank|card|val_?id|session/i;
export const MAX_TOOL_ROWS = 20;
const MAX_STRING = 300;

/**
 * Shrinks a service result before it reaches the model: no phone, email,
 * address or credential fields, at most 20 rows per list, short strings.
 */
export function sanitizeToolResult(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[truncated]';
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, MAX_TOOL_ROWS).map((item) => sanitizeToolResult(item, depth + 1));
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}...` : value;
  if (typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_KEY.test(key)) continue;
    if (/(url|image|images)$/i.test(key)) continue; // image links add tokens, not facts
    out[key] = sanitizeToolResult(v, depth + 1);
  }
  return out;
}

/** Rows a result contains (for the tool-call log). */
export function countRows(value: unknown): number {
  if (Array.isArray(value)) return value.length;
  if (value && typeof value === 'object') {
    for (const key of ['data', 'products', 'rows', 'items', 'recommendations']) {
      const inner = (value as Record<string, unknown>)[key];
      if (Array.isArray(inner)) return inner.length;
    }
    return 1;
  }
  return value === null || value === undefined ? 0 : 1;
}
