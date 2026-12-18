import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ChatbotService } from '../../src/chatbot/chatbot.service.js';
import { FakeLlmProvider } from '../../src/chatbot/llm/fake-llm.provider.js';
import { LlmError } from '../../src/chatbot/llm/llm-provider.interface.js';
import { ToolRegistry } from '../../src/chatbot/tools/tool-registry.js';
import { Role } from '../../src/common/enums/role.enum.js';
import { JobsService } from '../../src/jobs/jobs.service.js';
import { EntitlementService } from '../../src/subscriptions/entitlement.service.js';
import { SubscriptionsService } from '../../src/subscriptions/subscriptions.service.js';
import { bearer, createTestApp, resetDatabase, type TestApp } from '../support/app.js';
import { buildWorld, type World } from '../support/world.js';

describe('Background jobs and provider abstractions (integration)', () => {
  let t: TestApp;
  let w: World;
  let farmerProfileId: string;

  beforeAll(async () => {
    await resetDatabase();
    t = await createTestApp();
    w = await buildWorld(t);
    [{ id: farmerProfileId }] = await t.ds.query('SELECT id FROM farmer_profiles WHERE user_id = $1', [w.farmerA.userId]);
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('subscription reminders and expiry', () => {
    it('reminds a farmer once, 3 days before premium ends', async () => {
      const grant = await t.http.post('/api/admin/subscriptions/grant').set(bearer(w.admin)).send({ farmerId: farmerProfileId, days: 2, reason: 'Reminder test' });
      expect(grant.status).toBe(201);
      const subs = t.app.get(SubscriptionsService);
      expect((await subs.sendReminders()).sent).toBe(1);
      expect((await subs.sendReminders()).sent).toBe(0);
      const notes = await t.http.get('/api/notifications').set(bearer(w.farmerA.token));
      expect(notes.body.data.some((n: { type: string }) => n.type === 'SUBSCRIPTION_EXPIRING')).toBe(true);
    });

    it('a queued renewal suppresses the reminder', async () => {
      const subs = t.app.get(SubscriptionsService);
      await t.ds.query(`UPDATE farmer_subscriptions SET reminder_sent_at = NULL WHERE farmer_id = $1`, [farmerProfileId]);
      await t.http.post('/api/admin/subscriptions/grant').set(bearer(w.admin)).send({ farmerId: farmerProfileId, days: 30, reason: 'Renewal' });
      expect((await subs.sendReminders()).sent).toBe(0);
    });

    it('premium ends on time even before the hourly sweep runs', async () => {
      await t.ds.query(`UPDATE farmer_subscriptions SET starts_at = now() - interval '10 days', expires_at = now() - interval '1 minute' WHERE farmer_id = $1`, [farmerProfileId]);
      await t.app.get(EntitlementService).invalidate(farmerProfileId);
      const res = await t.http.get('/api/analytics/me/sales').set(bearer(w.farmerA.token));
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PREMIUM_REQUIRED');
    });
  });

  describe('order auto-completion job', () => {
    it('does not complete orders delivered less than 72 hours ago', async () => {
      await t.ds.query(`UPDATE orders SET status = 'DELIVERED', delivered_at = now() - interval '71 hours' WHERE id = $1`, [w.orderB]);
      await t.app.get(JobsService).runAutoComplete();
      const [row] = await t.ds.query('SELECT status FROM orders WHERE id = $1', [w.orderB]);
      expect(row.status).toBe('DELIVERED');
    });
  });

  describe('LLM provider fallback', () => {
    function chatbot(primary: FakeLlmProvider | null, fallback: FakeLlmProvider | null) {
      return new ChatbotService(t.app.get(DataSource), t.app.get(ConfigService), t.app.get(ToolRegistry), t.app.get(EntitlementService), primary, fallback);
    }

    it('falls back when the primary has a retryable failure; the fallback sees only the latest question and public tools', async () => {
      const primary = new FakeLlmProvider('groq-fake').queue(new LlmError('rate limited', true));
      const fallback = new FakeLlmProvider('gemini-fake', true).queue({ text: 'Potatoes are listed by farmers in Gazipur.', usage: { promptTokens: 5, completionTokens: 5 } });
      const service = chatbot(primary, fallback);
      const conv = await service.createConversation(w.farmerA.userId);
      await t.ds.query(`INSERT INTO chat_messages (conversation_id, role, content) VALUES ($1, 'ASSISTANT', 'PRIVATE: your sales were 12345 taka')`, [conv.id]);
      const reply = await service.sendMessage({ id: w.farmerA.userId, role: Role.FARMER }, conv.id, 'Which districts list potatoes?');
      expect(reply.provider).toBe('gemini-fake');
      const sent = fallback.requests[0];
      expect(sent.messages).toHaveLength(1);
      expect(JSON.stringify(sent)).not.toContain('12345');
      const tools = sent.tools.map((tool) => tool.name);
      expect(tools).not.toContain('getMySalesSummary');
      expect(tools.every((name) => !name.startsWith('getMy'))).toBe(true);
    });

    it('does not fall back after a non-retryable failure (503, message kept)', async () => {
      const primary = new FakeLlmProvider('groq-fake').queue(new LlmError('bad request', false));
      const fallback = new FakeLlmProvider('gemini-fake', true);
      const service = chatbot(primary, fallback);
      const conv = await service.createConversation(w.buyerA.userId);
      const error = await service.sendMessage({ id: w.buyerA.userId, role: Role.BUYER }, conv.id, 'Which vegetables are cheapest?').catch((e: unknown) => e);
      expect((error as { getStatus: () => number }).getStatus()).toBe(503);
      expect(fallback.requests).toHaveLength(0);
      const [{ n }] = await t.ds.query(`SELECT COUNT(*)::int AS n FROM chat_messages WHERE conversation_id = $1 AND role = 'USER'`, [conv.id]);
      expect(n).toBe(1);
    });

    it('answers simple questions from rules with no provider configured at all', async () => {
      const service = chatbot(null, null);
      const conv = await service.createConversation(w.buyerA.userId);
      const reply = await service.sendMessage({ id: w.buyerA.userId, role: Role.BUYER }, conv.id, 'How do I place an order?');
      expect(reply.provider).toBe('rules');
    });
  });
});
