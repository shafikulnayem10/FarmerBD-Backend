import type { LlmProvider, LlmRequest, LlmResult } from './llm-provider.interface.js';
import { LlmError } from './llm-provider.interface.js';

/**
 * Scripted provider for automated tests only. It never pretends to be a real
 * model: each test queues the exact results it expects.
 */
export class FakeLlmProvider implements LlmProvider {
  readonly requests: LlmRequest[] = [];
  private readonly script: (LlmResult | LlmError)[] = [];

  constructor(
    readonly name = 'fake',
    readonly publicDataOnly = false,
    private configured = true,
  ) {}

  isConfigured() {
    return this.configured;
  }

  setConfigured(value: boolean) {
    this.configured = value;
  }

  queue(...results: (LlmResult | LlmError)[]) {
    this.script.push(...results);
    return this;
  }

  async chat(request: LlmRequest): Promise<LlmResult> {
    this.requests.push(structuredClone(request));
    const next = this.script.shift();
    if (!next) throw new LlmError('FakeLlmProvider: nothing queued', false);
    if (next instanceof LlmError) throw next;
    return next;
  }
}
