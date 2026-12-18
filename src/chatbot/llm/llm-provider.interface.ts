/** Provider-independent chat contract (Stage 2 section 12.2). */

export interface JsonSchemaProperty {
  type: 'string' | 'integer' | 'number' | 'boolean';
  description?: string;
  enum?: readonly string[];
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  format?: 'uuid' | 'date';
}

export interface ToolParameters {
  type: 'object';
  properties: Record<string, JsonSchemaProperty>;
  required?: string[];
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: ToolParameters;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Raw arguments as the model sent them; validated before any handler runs. */
  arguments: unknown;
}

export type LlmMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export interface LlmRequest {
  system: string;
  messages: LlmMessage[];
  tools: ToolSpec[];
  maxTokens: number;
  timeoutMs: number;
}

export interface LlmResult {
  text?: string;
  toolCalls?: ToolCall[];
  usage: { promptTokens: number; completionTokens: number };
}

export interface LlmProvider {
  readonly name: string;
  /** Gemini free tier may use content for product improvement: public-data tools only (decision D6). */
  readonly publicDataOnly: boolean;
  isConfigured(): boolean;
  chat(request: LlmRequest): Promise<LlmResult>;
}

/** retryable = 429 / 5xx / timeout: the fallback provider may be tried. */
export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export const LLM_PRIMARY = Symbol('LLM_PRIMARY');
export const LLM_FALLBACK = Symbol('LLM_FALLBACK');

export async function postJson(url: string, headers: Record<string, string>, body: unknown, timeoutMs: number): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new LlmError(`Provider request failed: ${(error as Error).name}`, true);
  }
  if (!response.ok) {
    // Never log the response body: it can echo the prompt.
    throw new LlmError(`Provider returned HTTP ${response.status}`, response.status === 429 || response.status >= 500, response.status);
  }
  return response.json();
}
