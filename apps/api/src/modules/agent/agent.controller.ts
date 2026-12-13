import { Controller, Get, Post, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { ZBody } from '../../common/http/zod.pipe';
import { type Actor, Client, type ClientInfo, CurrentActor, Roles } from '../auth/actor';
import { AiUnavailableFilter } from '../chatbot/ai-unavailable';
import { AGENT_DOC_MAX_BYTES, AGENT_DOC_MAX_CHARS, AgentDocuments, THEORY_FILE_MAX_BYTES } from './agent-documents';
import { AgentUsageService } from './agent-usage.service';
import { AgentService } from './agent.service';

const runSchema = z
  .object({
    message: z.string().trim().max(20_000).default(''),
    conversationId: z.string().uuid().nullable().optional(),
    documents: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(200),
          text: z.string().min(1).max(AGENT_DOC_MAX_CHARS),
          fileId: z.string().uuid().optional(),
          size: z.number().int().nonnegative().max(50 * 1024 * 1024).optional(),
          mime: z.string().max(120).optional(),
        }),
      )
      .max(3)
      .optional(),
    images: z
      .array(z.object({ name: z.string().trim().min(1).max(200), id: z.string().uuid() }))
      .max(4)
      .optional(),
  })
  .refine((v) => v.message.length > 0 || (v.documents?.length ?? 0) > 0 || (v.images?.length ?? 0) > 0, {
    message: 'Xabar yoki fayl kerak',
  });

/** Ustozning amal bajaruvchi AI agenti: darslar, topshiriqlar, testlar, guruh va talabalar. */
@Controller('agent')
@Roles('TEACHER')
@UseFilters(AiUnavailableFilter)
export class AgentController {
  constructor(
    private readonly agent: AgentService,
    private readonly documents: AgentDocuments,
    private readonly usageStats: AgentUsageService,
  ) {}

  /** Token sarfi: administrator — butun platforma, ustoz — o'zi va talabalari. */
  @Get('usage')
  usage(@CurrentActor() actor: Actor) {
    return this.usageStats.usage(actor);
  }

  @Get()
  latest(@CurrentActor() actor: Actor) {
    return this.agent.latest(actor);
  }

  @Post()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  run(@CurrentActor() actor: Actor, @ZBody(runSchema) body: z.infer<typeof runSchema>, @Client() client: ClientInfo) {
    return this.agent.run(actor, body, client);
  }

  /** Word/Excel/matn faylni agentga beriladigan matnga aylantiradi; rasm (skrinshot) saqlanib, ID qaytadi. */
  @Post('files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AGENT_DOC_MAX_BYTES + 1024 * 1024 } }))
  file(@CurrentActor() actor: Actor, @UploadedFile() file: Express.Multer.File | undefined) {
    return this.documents.extract(file, actor.id);
  }

  /** Dars nazariyasini Word yoki PDF fayldan olish (rasmlari bilan) — ustoz tahrir oynasida ko'rib saqlaydi. */
  @Post('theory-file')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: THEORY_FILE_MAX_BYTES + 1024 * 1024 } }))
  theoryFile(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.documents.theoryFromFile(file);
  }
}
