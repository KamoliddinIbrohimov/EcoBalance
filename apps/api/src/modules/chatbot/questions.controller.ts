import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  type AskQuestionInput,
  type InboxQuery,
  type ReplyQuestionInput,
  type TeacherMessageInput,
  askQuestionSchema,
  inboxQuerySchema,
  replyQuestionSchema,
  teacherMessageSchema,
} from '@eco/shared';

import { ZBody, ZQuery } from '../../common/http/zod.pipe';
import { type Actor, CurrentActor, Roles } from '../auth/actor';
import { AiUnavailableFilter } from './ai-unavailable';
import { CHAT_FILE_MULTER_LIMIT, ChatFilesService } from './chat-files.service';
import { QuestionsService } from './questions.service';

const UPLOAD_THROTTLE = { default: { limit: 20, ttl: 60_000 } };

/** Yordam oynasi: fayl biriktirish (AI va ustozga savol uchun umumiy). */
@Controller('chatbot/files')
export class ChatFilesController {
  constructor(private readonly files: ChatFilesService) {}

  @Post()
  @Throttle(UPLOAD_THROTTLE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CHAT_FILE_MULTER_LIMIT, files: 1 } }))
  upload(@UploadedFile() file: Express.Multer.File | undefined, @CurrentActor() actor: Actor) {
    return this.files.upload(actor.id, file);
  }
}

@Controller('questions')
@UseFilters(AiUnavailableFilter)
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  /* talaba */

  @Get('mine')
  @Roles('STUDENT')
  mine(@CurrentActor() actor: Actor) {
    return this.questions.mine(actor.id);
  }

  @Post('mine/seen')
  @Roles('STUDENT')
  @HttpCode(204)
  async seen(@CurrentActor() actor: Actor) {
    await this.questions.markSeen(actor.id);
  }

  /** Talabaning guruh ustozi va onlayn holati (guruh yo'q bo'lsa null). */
  @Get('teacher')
  @Roles('STUDENT')
  async teacher(@CurrentActor() actor: Actor) {
    return { teacher: await this.questions.teacherOf(actor.id) };
  }

  @Post()
  @Roles('STUDENT')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  ask(@ZBody(askQuestionSchema) body: AskQuestionInput, @CurrentActor() actor: Actor) {
    return this.questions.ask(actor, body);
  }

  /* ustoz / administrator */

  @Get('inbox')
  @Roles('TEACHER')
  inbox(@ZQuery(inboxQuerySchema) q: InboxQuery, @CurrentActor() actor: Actor) {
    return this.questions.inbox(actor, q);
  }

  @Get('inbox/count')
  @Roles('TEACHER')
  async count(@CurrentActor() actor: Actor) {
    const [open, unread] = await Promise.all([this.questions.openCount(actor), this.questions.unreadCount(actor)]);
    return { open, unread };
  }

  /** Ustoz talabaga o'zi xabar yozadi (talabalar ro'yxatidagi «Xabar» tugmasi). */
  @Post('message')
  @Roles('TEACHER')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  message(@ZBody(teacherMessageSchema) body: TeacherMessageInput, @CurrentActor() actor: Actor) {
    return this.questions.message(actor, body);
  }

  /** Suhbat hali yo'q talaba uchun chat sarlavhasi. */
  @Get('student/:id')
  @Roles('TEACHER')
  student(@Param('id', ParseUUIDPipe) id: string) {
    return this.questions.chatStudent(id);
  }

  @Post(':id/reply')
  @Roles('TEACHER')
  @HttpCode(204)
  async reply(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(replyQuestionSchema) body: ReplyQuestionInput,
    @CurrentActor() actor: Actor,
  ) {
    await this.questions.reply(actor, id, body.reply);
  }

  @Post(':id/draft')
  @Roles('TEACHER')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  draft(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.questions.draft(actor, id);
  }
}
