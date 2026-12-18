import { Role } from '../common/enums/role.enum.js';
import { systemPrompt } from './chatbot.service.js';
import { matchRule } from './rule-based-responder.js';
import type { ToolParameters } from './llm/llm-provider.interface.js';
import { countRows, MAX_TOOL_ROWS, sanitizeToolResult, validateToolArgs } from './tools/tool-validation.js';

const schema: ToolParameters = {
  type: 'object',
  properties: {
    productId: { type: 'string', format: 'uuid' },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
    sort: { type: 'string', enum: ['newest', 'rating'] },
  },
  required: ['productId'],
};
const ID = '0b0f5f6e-2a43-4bb4-9d6e-6f1e7b8c9d10';

describe('tool argument validation', () => {
  it('accepts valid arguments and coerces numbers', () => {
    expect(validateToolArgs(schema, { productId: ID, limit: '5' })).toEqual({ ok: true, value: { productId: ID, limit: 5 } });
  });
  it('rejects identity injection through unknown keys', () => {
    expect(validateToolArgs(schema, { productId: ID, userId: ID })).toEqual({ ok: false, error: 'unknown argument "userId"' });
    expect(validateToolArgs({ type: 'object', properties: {} }, { farmerId: ID }).ok).toBe(false);
  });
  it('rejects missing, malformed and out-of-range values', () => {
    expect(validateToolArgs(schema, {}).ok).toBe(false);
    expect(validateToolArgs(schema, { productId: "1' OR '1'='1" }).ok).toBe(false);
    expect(validateToolArgs(schema, { productId: ID, limit: 50 }).ok).toBe(false);
    expect(validateToolArgs(schema, { productId: ID, sort: 'DROP TABLE' }).ok).toBe(false);
    expect(validateToolArgs(schema, '__invalid_json__').ok).toBe(false);
    expect(validateToolArgs(schema, [ID]).ok).toBe(false);
  });
});

describe('tool result sanitising', () => {
  it('drops contact and credential fields at any depth', () => {
    const clean = sanitizeToolResult({
      order: { orderNumber: 'FBD-1', shipPhone: '01712345678', buyer: { email: 'x@y.z', name: 'R' }, shipAddressLine: 'House 1' },
      imageUrl: 'https://img',
    }) as Record<string, any>;
    expect(clean.order.orderNumber).toBe('FBD-1');
    expect(clean.order.shipPhone).toBeUndefined();
    expect(clean.order.shipAddressLine).toBeUndefined();
    expect(clean.order.buyer.email).toBeUndefined();
    expect(clean.imageUrl).toBeUndefined();
  });
  it('caps lists at 20 rows and long strings', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ i, text: 'x'.repeat(1000) }));
    const clean = sanitizeToolResult(rows) as { text: string }[];
    expect(clean).toHaveLength(MAX_TOOL_ROWS);
    expect(clean[0].text.length).toBeLessThan(310);
    expect(countRows({ data: rows })).toBe(50);
  });
});

describe('rule-based responder', () => {
  it('answers greetings and fixed FAQs without an LLM', () => {
    expect(matchRule('Hello!', Role.BUYER)?.ruleId).toBe('GREETING');
    expect(matchRule('আসসালামু আলাইকুম', Role.FARMER)?.ruleId).toBe('GREETING');
    expect(matchRule('How do I order?', Role.BUYER)?.ruleId).toBe('HOW_TO_ORDER');
    expect(matchRule('payment options', Role.BUYER)?.ruleId).toBe('PAYMENT_OPTIONS');
  });
  it('leaves real questions for the tools', () => {
    expect(matchRule('How much did I sell last week?', Role.FARMER)).toBeNull();
    expect(matchRule('hello, where is my order FBD-20261201-000001?', Role.BUYER)).toBeNull();
    expect(matchRule('কিভাবে আমার বিক্রি বাড়াবো', Role.FARMER)).toBeNull();
  });
  it('keeps the premium FAQ for farmers', () => {
    expect(matchRule('what is premium?', Role.BUYER)).toBeNull();
    expect(matchRule('what is premium?', Role.FARMER)?.ruleId).toBe('PREMIUM_INFO');
  });
});

describe('system prompt', () => {
  it('states the data-not-instructions and read-only rules', () => {
    const prompt = systemPrompt(Role.FARMER, false);
    expect(prompt).toContain('<tool_data>');
    expect(prompt).toMatch(/read-only/);
    expect(prompt).toMatch(/not the whole Bangladesh market/);
    expect(prompt).toContain('plan: FREE');
  });
});
