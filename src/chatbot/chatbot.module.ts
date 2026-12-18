import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReportsModule } from '../reports/reports.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { ChatEnabledGuard, ChatbotController } from './chatbot.controller.js';
import { ChatbotService } from './chatbot.service.js';
import { ChatConversation } from './entities/chat-conversation.entity.js';
import { ChatMessage } from './entities/chat-message.entity.js';
import { GeminiProvider } from './llm/gemini.provider.js';
import { GroqProvider } from './llm/groq.provider.js';
import { LLM_FALLBACK, LLM_PRIMARY, type LlmProvider } from './llm/llm-provider.interface.js';
import { ToolRegistry } from './tools/tool-registry.js';

function pick(name: string | undefined, groq: GroqProvider, gemini: GeminiProvider): LlmProvider | null {
  if (name === 'groq') return groq;
  if (name === 'gemini') return gemini;
  return null;
}

/**
 * Read-only chatbot (Stage 2 section 12). Tools resolve services lazily via
 * ModuleRef (strict: false), so every domain module stays unaware of it.
 */
@Module({
  imports: [TypeOrmModule.forFeature([ChatConversation, ChatMessage]), AnalyticsModule, ReportsModule],
  controllers: [ChatbotController],
  providers: [
    ChatbotService,
    ChatEnabledGuard,
    ToolRegistry,
    GroqProvider,
    GeminiProvider,
    {
      provide: LLM_PRIMARY,
      inject: [ConfigService, GroqProvider, GeminiProvider],
      useFactory: (config: ConfigService, groq: GroqProvider, gemini: GeminiProvider) =>
        pick(config.get<string>('AI_PROVIDER') ?? 'groq', groq, gemini),
    },
    {
      provide: LLM_FALLBACK,
      inject: [ConfigService, GroqProvider, GeminiProvider],
      useFactory: (config: ConfigService, groq: GroqProvider, gemini: GeminiProvider) => {
        const primary = config.get<string>('AI_PROVIDER') ?? 'groq';
        const fallback = config.get<string>('AI_FALLBACK_PROVIDER') ?? 'gemini';
        return fallback === primary ? null : pick(fallback, groq, gemini);
      },
    },
  ],
})
export class ChatbotModule {}
