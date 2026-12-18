import { GeminiProvider } from './llm/gemini.provider.js';
import { GroqProvider } from './llm/groq.provider.js';
import { LlmError, type LlmRequest } from './llm/llm-provider.interface.js';

/** Real Groq/Gemini clients with the network mocked: no API keys, no internet. */
const config = (env: Record<string, string>) => ({ get: (k: string) => env[k] }) as never;

const request: LlmRequest = {
  system: 'You are the FarmerBD assistant.',
  messages: [
    { role: 'user', content: 'What are my orders?' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'getMyOrders', arguments: {} }] },
    { role: 'tool', toolCallId: 'c1', name: 'getMyOrders', content: '<tool_data>[]</tool_data>' },
  ],
  tools: [{ name: 'getMyOrders', description: 'Lists my orders', parameters: { type: 'object', properties: {} } }],
  maxTokens: 300,
  timeoutMs: 1000,
};

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => ({ ok: status < 400, status, json: async () => body }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('GroqProvider', () => {
  it('is configured only with an API key', () => {
    expect(new GroqProvider(config({})).isConfigured()).toBe(false);
    expect(new GroqProvider(config({ GROQ_API_KEY: 'k' })).isConfigured()).toBe(true);
  });

  it('sends an OpenAI-style request with tools and maps text, tool calls and usage', async () => {
    const fetchMock = mockFetch(200, {
      choices: [{ message: { content: null, tool_calls: [{ id: 't1', function: { name: 'getMyOrders', arguments: '{"page":1}' } }] } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    });
    const result = await new GroqProvider(config({ GROQ_API_KEY: 'secret-key', GROQ_MODEL: 'test-model' })).chat(request);
    expect(result.toolCalls).toEqual([{ id: 't1', name: 'getMyOrders', arguments: { page: 1 } }]);
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 3 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer secret-key');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('test-model');
    expect(body.messages[0]).toEqual({ role: 'system', content: request.system });
    expect(body.messages[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '<tool_data>[]</tool_data>' });
    expect(body.tools[0].function.name).toBe('getMyOrders');
  });

  it('marks broken tool-call JSON instead of guessing arguments', async () => {
    mockFetch(200, { choices: [{ message: { tool_calls: [{ id: 't', function: { name: 'x', arguments: '{oops' } }] } }] });
    const result = await new GroqProvider(config({ GROQ_API_KEY: 'k' })).chat(request);
    expect(result.toolCalls?.[0].arguments).toBe('__invalid_json__');
  });

  it('429 and 5xx are retryable (fallback allowed); 400/401 are not', async () => {
    for (const [status, retryable] of [
      [429, true],
      [503, true],
      [400, false],
      [401, false],
    ] as const) {
      mockFetch(status, {});
      const error = await new GroqProvider(config({ GROQ_API_KEY: 'k' })).chat(request).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmError);
      expect((error as LlmError).retryable, String(status)).toBe(retryable);
    }
  });

  it('a network failure is retryable and does not leak the request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('ECONNRESET with prompt text'))));
    const error = (await new GroqProvider(config({ GROQ_API_KEY: 'k' })).chat(request).catch((e: unknown) => e)) as LlmError;
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain('prompt text');
  });
});

describe('GeminiProvider (fallback, public data only)', () => {
  it('needs both a key and a model, and is flagged public-data-only', () => {
    expect(new GeminiProvider(config({ GEMINI_API_KEY: 'k' })).isConfigured()).toBe(false);
    const p = new GeminiProvider(config({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' }));
    expect(p.isConfigured()).toBe(true);
    expect(p.publicDataOnly).toBe(true);
  });

  it('maps to generateContent and back, sending the key in a header (not the URL)', async () => {
    const fetchMock = mockFetch(200, {
      candidates: [{ content: { parts: [{ text: 'Here you go.' }, { functionCall: { name: 'searchProducts', args: { query: 'rice' } } }] } }],
      usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2 },
    });
    const result = await new GeminiProvider(config({ GEMINI_API_KEY: 'gem-key', GEMINI_MODEL: 'gemini-test' })).chat(request);
    expect(result.text).toContain('Here you go.');
    expect(result.toolCalls?.[0]).toMatchObject({ name: 'searchProducts', arguments: { query: 'rice' } });
    expect(result.usage).toEqual({ promptTokens: 7, completionTokens: 2 });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).toContain('/models/gemini-test:generateContent');
    expect(url).not.toContain('gem-key');
    expect(init.headers['x-goog-api-key']).toBe('gem-key');
  });
});
