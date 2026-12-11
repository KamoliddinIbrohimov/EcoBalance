import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res, UseFilters } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  type ConversationQuery,
  type CreateConversationInput,
  type StreamMessageInput,
  type TestLockInput,
  conversationQuerySchema,
  createConversationSchema,
  streamMessageSchema,
  testLockSchema,
} from '@eco/shared';
import type { Request, Response } from 'express';

import { sse } from '../../common/http/sse';
import { ZBody, ZQuery } from '../../common/http/zod.pipe';
import { type Actor, CurrentActor } from '../auth/actor';
import { AiUnavailableFilter } from './ai-unavailable';
import { ASSISTANT_TEXT } from './assistant-rules';
import { AssistantService } from './assistant.service';
import { ConversationsService } from './conversations.service';

/** AI token sarfini cheklash — daqiqasiga 20 xabar (kunlik limit alohida). */
const MESSAGE_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

@Controller('chatbot')
@UseFilters(AiUnavailableFilter)
export class ChatbotController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly assistant: AssistantService,
  ) {}

  /** AI ulanganmi, test rejimi, bugungi qolgan savollar. */
  @Get('status')
  status(@CurrentActor() actor: Actor) {
    return this.assistant.status(actor);
  }

  /** Yordamchi oynasi uchun so'nggi suhbat. */
  @Get('dock')
  dock(@CurrentActor() actor: Actor) {
    return this.assistant.dock(actor);
  }

  /** Savol — javob SSE oqimi bilan (`meta` → `delta`… → `done` | `error`). */
  @Post('stream')
  @Throttle(MESSAGE_THROTTLE)
  async stream(
    @ZBody(streamMessageSchema) body: StreamMessageInput,
    @CurrentActor() actor: Actor,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    await sse(req, res, (sink, signal) => this.assistant.stream(actor, body, sink, signal), ASSISTANT_TEXT.failed);
  }

  /** Test sahifasi ochildi / talaba javob belgilay boshladi — AI vaqtincha yopiladi. */
  @Post('test-lock')
  @HttpCode(204)
  async lock(@ZBody(testLockSchema) body: TestLockInput, @CurrentActor() actor: Actor) {
    await this.assistant.lockForTest(actor, body.quizId, body.started);
  }

  @Delete('test-lock')
  @HttpCode(204)
  unlock(@CurrentActor() actor: Actor) {
    this.assistant.unlockTest(actor);
  }

  @Get('conversations')
  list(@ZQuery(conversationQuerySchema) q: ConversationQuery, @CurrentActor() actor: Actor) {
    return this.conversations.list(actor.id, q);
  }

  @Get('conversations/:id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    const conv = await this.conversations.detail(actor.id, id);
    return { ...conv, messages: await this.assistant.withFileUrls(actor.id, conv.messages) };
  }

  @Post('conversations')
  create(@ZBody(createConversationSchema.default({})) body: CreateConversationInput, @CurrentActor() actor: Actor) {
    return this.conversations.create(actor.id, body.title);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    await this.conversations.remove(actor.id, id);
  }
}
