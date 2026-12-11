import { Module } from '@nestjs/common';

import { LessonsModule } from '../lessons/lessons.module';
import { PlatformModule } from '../platform/platform.module';
import { AiService } from './ai.service';
import { AssistantService } from './assistant.service';
import { ChatFilesService } from './chat-files.service';
import { ChatbotController } from './chatbot.controller';
import { ConversationsService } from './conversations.service';
import { KnowledgeService } from './knowledge.service';
import { AI_PROVIDERS, type AiProviderRegistry } from './providers/ai-provider';
import { AnthropicProvider } from './providers/anthropic.provider';
import { GeminiProvider } from './providers/gemini.provider';
import { ChatFilesController, QuestionsController } from './questions.controller';
import { QuestionsService } from './questions.service';

@Module({
  imports: [PlatformModule, LessonsModule],
  controllers: [ChatbotController, ChatFilesController, QuestionsController],
  providers: [
    ConversationsService,
    AssistantService,
    ChatFilesService,
    QuestionsService,
    KnowledgeService,
    AiService,
    AnthropicProvider,
    GeminiProvider,
    {
      provide: AI_PROVIDERS,
      useFactory: (anthropic: AnthropicProvider, gemini: GeminiProvider): AiProviderRegistry => ({ anthropic, gemini }),
      inject: [AnthropicProvider, GeminiProvider],
    },
  ],
  exports: [KnowledgeService, AssistantService, AiService],
})
export class ChatbotModule {}
