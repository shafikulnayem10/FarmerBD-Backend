import { readFileSync } from 'node:fs';
import { stripeSignatureHeader } from '../../src/payments/stripe-webhook.js';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../../src/app.setup.js';
import { LLM_FALLBACK, LLM_PRIMARY } from '../../src/chatbot/llm/llm-provider.interface.js';
import { FakeLlmProvider } from '../../src/chatbot/llm/fake-llm.provider.js';
import { buildDataSourceOptions } from '../../src/database/db-options.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../../src/media/storage-provider.interface.js';
import { FakePaymentGateway } from '../../src/payments/gateway/fake-payment.gateway.js';
import { PAYMENT_GATEWAY } from '../../src/payments/gateway/payment-gateway.interface.js';

export const ADMIN = { email: 'admin@example.com', password: 'AdminPass123', phone: '01700000000' };

/**
 * Only a local database whose name contains "test" may be used, because the
 * suite drops and recreates the public schema. Anything else aborts the run.
 */
export function testDatabaseUrl(): string {
  const raw = process.env.TEST_DATABASE_URL;
  if (!raw) throw new Error('Set TEST_DATABASE_URL to a throwaway local PostgreSQL database (e.g. postgres://postgres@localhost:54329/farmerbd_test)');
  const url = new URL(raw);
  if (!['localhost', '127.0.0.1', '::1'].includes(url.hostname) || !/test/i.test(url.pathname)) {
    throw new Error('Refusing to run: TEST_DATABASE_URL must point at a LOCAL database whose name contains "test"');
  }
  // Never the app's own database from .env, even if it happens to be local and named *test*.
  const testDb = url.pathname.replace(/^\//, '').toLowerCase();
  if (appDatabaseNames().includes(testDb)) {
    throw new Error('Refusing to run: TEST_DATABASE_URL is the same database as DATABASE_* in .env');
  }
  return raw;
}

/** Database names configured for the app in .env (read without printing anything). */
function appDatabaseNames(): string[] {
  try {
    const text = readFileSync('.env', 'utf8');
    const names: string[] = [];
    for (const line of text.split(/\r?\n/)) {
      const [key, ...rest] = line.split('=');
      const value = rest.join('=').trim();
      if (!value) continue;
      if (key.trim() === 'DATABASE_NAME') names.push(value.toLowerCase());
      if (key.trim() === 'DATABASE_URL' || key.trim() === 'DATABASE_MIGRATION_URL') {
        try {
          names.push(new URL(value).pathname.replace(/^\//, '').toLowerCase());
        } catch {
          // ignore unparsable values
        }
      }
    }
    return names;
  } catch {
    return [];
  }
}

export class FakeStorage implements StorageProvider {
  readonly name = 'fake';
  uploaded: string[] = [];
  deleted: string[] = [];
  async upload(_buffer: Buffer, options: { folder: string }) {
    const key = `${options.folder}/img-${this.uploaded.length + 1}`;
    this.uploaded.push(key);
    return { url: `https://fake-storage.test/${key}.jpg`, key, width: 10, height: 10, bytes: 100 };
  }
  async delete(key: string) {
    this.deleted.push(key);
  }
  thumbnailUrl(url: string) {
    return `${url}?thumb`;
  }
}

/** Empty schema + all migrations, so every suite starts from a known state. */
export async function resetDatabase() {
  const ds = new DataSource(buildDataSourceOptions({ DATABASE_URL: testDatabaseUrl() }));
  await ds.initialize();
  await ds.query('DROP SCHEMA public CASCADE');
  await ds.query('CREATE SCHEMA public');
  await ds.runMigrations({ transaction: 'each' });
  await ds.destroy();
}

export interface TestApp {
  app: NestExpressApplication;
  http: ReturnType<typeof request>;
  gateway: FakePaymentGateway;
  storage: FakeStorage;
  llm: FakeLlmProvider;
  ds: DataSource;
  close: () => Promise<void>;
}

/** Signing secret used by the e2e tests only (not a real Stripe value). */
export const TEST_STRIPE_WEBHOOK_SECRET = 'whsec_testOnlyNotARealSecret';

/** A Checkout Session event as Stripe would send it. */
export function stripeEvent(type: string, tranId: string, sessionId: string, paymentStatus = 'paid') {
  return {
    id: `evt_test_${sessionId}`,
    object: 'event',
    type,
    data: { object: { id: sessionId, object: 'checkout.session', client_reference_id: tranId, payment_status: paymentStatus, metadata: { tran_id: tranId } } },
  };
}

/** POSTs a correctly signed Stripe webhook (or one signed with another secret). */
export function sendStripeWebhook(t: TestApp, event: object, secret = TEST_STRIPE_WEBHOOK_SECRET) {
  const body = JSON.stringify(event);
  return t.http
    .post('/api/payments/stripe/webhook')
    .set('Content-Type', 'application/json')
    .set('Stripe-Signature', stripeSignatureHeader(secret, body))
    .send(body);
}

export async function createTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: testDatabaseUrl(),
    JWT_SECRET: 'test-only-secret-that-is-at-least-32-characters-long',
    FRONTEND_URL: 'http://localhost:5173',
    BACKEND_PUBLIC_URL: 'http://localhost:3000',
    ADMIN_EMAIL: ADMIN.email,
    ADMIN_PASSWORD: ADMIN.password,
    ADMIN_PHONE: ADMIN.phone,
    ADMIN_NAME: 'Test Admin',
    JOBS_ENABLED: 'false',
    THROTTLE_DISABLED: 'true',
    CHAT_ENABLED: 'true',
    PAYMENT_PROVIDER: 'stripe',
    STRIPE_WEBHOOK_SECRET: TEST_STRIPE_WEBHOOK_SECRET,
    ...env,
  });
  const { AppModule } = await import('../../src/app.module.js');
  const gateway = new FakePaymentGateway();
  const storage = new FakeStorage();
  const llm = new FakeLlmProvider('fake-primary');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PAYMENT_GATEWAY)
    .useValue(gateway)
    .overrideProvider(STORAGE_PROVIDER)
    .useValue(storage)
    .overrideProvider(LLM_PRIMARY)
    .useValue(llm)
    .overrideProvider(LLM_FALLBACK)
    .useValue(null)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'], rawBody: true });
  configureApp(app);
  await app.init();
  const ds = app.get(DataSource);
  return {
    app,
    http: request(app.getHttpServer()),
    gateway,
    storage,
    llm,
    ds,
    close: () => app.close(),
  };
}

let phoneCounter = 10_000_000;
export function nextPhone() {
  phoneCounter += 1;
  return `0171${String(phoneCounter).slice(-7)}`;
}

export async function login(t: TestApp, email: string, password: string): Promise<string> {
  const res = await request(t.app.getHttpServer()).post('/api/auth/login').send({ email, password });
  if (res.status !== 200 && res.status !== 201) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.accessToken as string;
}

export async function registerAndLogin(t: TestApp, role: 'FARMER' | 'BUYER' | 'TRANSPORTER', name: string) {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}.${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;
  const password = 'Passw0rd!x';
  const res = await request(t.app.getHttpServer())
    .post('/api/auth/register')
    .send({ fullName: name, email, phone: nextPhone(), password, role });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return { token: await login(t, email, password), email, password };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
