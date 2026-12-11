import { Controller, Get, Post, UploadedFile, UseFilters, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';

import { ZBody } from '../../common/http/zod.pipe';
import { type Actor, Client, type ClientInfo, CurrentActor, Roles } from '../auth/actor';
import { AiUnavailableFilter } from '../chatbot/ai-unavailable';
import { AGENT_DOC_MAX_BYTES, AGENT_DOC_MAX_CHARS, AgentDocuments } from './agent-documents';
import { AgentUsageService } from './agent-usage.service';
import { AgentService } from './agent.service';

const runSchema = z
  .object({
    message: z.string().trim().max(20_000).default(''),
    conversationId: z.string().uuid().nullable().optional(),
    documents: z
      .array(z.object({ name: z.string().trim().min(1).max(200), text: z.string().min(1).max(AGENT_DOC_MAX_CHARS) }))
      .max(3)
      .optional(),
  })
  .refine((v) => v.message.length > 0 || (v.documents?.length ?? 0) > 0, { message: 'Xabar yoki fayl kerak' });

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

  /** Word/matn faylni agentga beriladigan matnga aylantiradi (rasmlar ochiq havolaga). */
  @Post('files')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AGENT_DOC_MAX_BYTES } }))
  file(@UploadedFile() file: Express.Multer.File | undefined) {
    return this.documents.extract(file);
  }
}
