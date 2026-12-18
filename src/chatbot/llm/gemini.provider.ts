import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type LlmProvider, type LlmRequest, type LlmResult, LlmError, postJson, type ToolCall } from './llm-provider.interface.js';

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args?: Record<string, unknown> };
}

interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/**
 * Gemini generateContent with function calling. Fallback only, and only with
 * public-data tools, because free-tier content may be used by Google (D6).
 */
@Injectable()
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly publicDataOnly = true;

  constructor(private readonly config: ConfigService) {}

  isConfigured() {
    return Boolean(this.config.get<string>('GEMINI_API_KEY') && this.config.get<string>('GEMINI_MODEL'));
  }

  async chat(request: LlmRequest): Promise<LlmResult> {
    const key = this.config.get<string>('GEMINI_API_KEY');
    const model = this.config.get<string>('GEMINI_MODEL');
    if (!key || !model) throw new LlmError('Gemini is not configured', true);

    const contents: unknown[] = [];
    for (const m of request.messages) {
      if (m.role === 'user') contents.push({ role: 'user', parts: [{ text: m.content }] });
      else if (m.role === 'assistant') {
        const parts: unknown[] = m.content ? [{ text: m.content }] : [];
        for (const call of m.toolCalls ?? []) parts.push({ functionCall: { name: call.name, args: call.arguments ?? {} } });
        contents.push({ role: 'model', parts });
      } else {
        contents.push({ role: 'user', parts: [{ functionResponse: { name: m.name, response: { content: m.content } } }] });
      }
    }
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: request.system }] },
      contents,
      generationConfig: { maxOutputTokens: request.maxTokens, temperature: 0.2 },
    };
    if (request.tools.length) {
      body.tools = [{ functionDeclarations: request.tools }];
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const data = (await postJson(url, { 'x-goog-api-key': key }, body, request.timeoutMs)) as GeminiResponse;
    const parts = data.candidates?.[0]?.content?.parts;
    if (!parts) throw new LlmError('Gemini returned no content', true);
    const text = parts.map((part) => part.text ?? '').join('').trim();
    const toolCalls: ToolCall[] = parts
      .filter((part) => part.functionCall)
      .map((part) => ({ id: randomUUID(), name: part.functionCall!.name, arguments: part.functionCall!.args ?? {} }));
    return {
      text: text || undefined,
      toolCalls: toolCalls.length ? toolCalls : undefined,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount ?? 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
      },
    };
  }
}
