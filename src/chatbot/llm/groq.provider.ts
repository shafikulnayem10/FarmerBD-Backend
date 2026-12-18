import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type LlmProvider, type LlmRequest, type LlmResult, LlmError, postJson, type ToolCall } from './llm-provider.interface.js';

interface OpenAiResponse {
  choices?: {
    message?: {
      content?: string | null;
      tool_calls?: { id: string; function: { name: string; arguments: string } }[];
    };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** Groq's OpenAI-compatible chat completions endpoint, called with fetch. */
@Injectable()
export class GroqProvider implements LlmProvider {
  readonly name = 'groq';
  readonly publicDataOnly = false;
  private readonly url = 'https://api.groq.com/openai/v1/chat/completions';

  constructor(private readonly config: ConfigService) {}

  isConfigured() {
    return Boolean(this.config.get<string>('GROQ_API_KEY'));
  }

  async chat(request: LlmRequest): Promise<LlmResult> {
    const key = this.config.get<string>('GROQ_API_KEY');
    if (!key) throw new LlmError('Groq is not configured', true);
    const messages: unknown[] = [{ role: 'system', content: request.system }];
    for (const m of request.messages) {
      if (m.role === 'tool') {
        messages.push({ role: 'tool', tool_call_id: m.toolCallId, content: m.content });
      } else if (m.role === 'assistant' && m.toolCalls?.length) {
        messages.push({
          role: 'assistant',
          content: m.content || null,
          tool_calls: m.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
          })),
        });
      } else {
        messages.push({ role: m.role, content: m.content });
      }
    }
    const body: Record<string, unknown> = {
      model: this.config.get<string>('GROQ_MODEL') ?? 'llama-3.3-70b-versatile',
      messages,
      max_tokens: request.maxTokens,
      temperature: 0.2,
    };
    if (request.tools.length) {
      body.tools = request.tools.map((tool) => ({ type: 'function', function: tool }));
      body.tool_choice = 'auto';
    }
    const data = (await postJson(this.url, { Authorization: `Bearer ${key}` }, body, request.timeoutMs)) as OpenAiResponse;
    const message = data.choices?.[0]?.message;
    if (!message) throw new LlmError('Groq returned no message', true);
    const toolCalls: ToolCall[] = (message.tool_calls ?? []).map((call) => {
      let args: unknown = {};
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch {
        args = '__invalid_json__';
      }
      return { id: call.id, name: call.function.name, arguments: args };
    });
    return {
      text: message.content ?? undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      usage: { promptTokens: data.usage?.prompt_tokens ?? 0, completionTokens: data.usage?.completion_tokens ?? 0 },
    };
  }
}
