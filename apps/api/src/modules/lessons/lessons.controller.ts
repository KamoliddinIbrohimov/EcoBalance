import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  type CreateLessonInput,
  type MaterialQuery,
  type UpdateLessonInput,
  createLessonSchema,
  materialQuerySchema,
  updateLessonSchema,
} from '@eco/shared';

import { ZBody, ZQuery } from '../../common/http/zod.pipe';
import { StorageService } from '../../infra/storage.service';
import { type Actor, Client, type ClientInfo, CurrentActor, Roles } from '../auth/actor';
import { LessonsService } from './lessons.service';
import { MATERIAL_MAX_BYTES, MaterialsService } from './materials.service';
import { toWebp } from '../../infra/image-optimize';

/** Nazariya ichidagi rasm: 5 MB gacha, faqat jpg/png/webp/gif (SVG — XSS xavfi). */
const LESSON_IMAGE_MAX = 5 * 1024 * 1024;
const IMAGE_SIGNATURES: Array<[string, (b: Buffer) => boolean]> = [
  ['jpg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['png', (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ['gif', (b) => b.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['webp', (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP'],
];
const IMAGE_MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

/**
 * Mavzular: `/lessons`, `/lessons/:id` va mavzu materiallari. Progress yo'llari
 * (`/lessons/progress/me`, `/lessons/:id/progress|heartbeat`) learning modulida.
 */
@Controller('lessons')
export class LessonsController {
  constructor(
    private readonly lessons: LessonsService,
    private readonly materials: MaterialsService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  list(@CurrentActor() actor: Actor) {
    return this.lessons.list(actor);
  }

  /** Mavzu matniga qo'yiladigan rasm — doimiy ochiq manzil qaytaradi. */
  @Post('images')
  @Roles('TEACHER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: LESSON_IMAGE_MAX } }))
  async uploadImage(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Rasm tanlanmagan');
    const ext = IMAGE_SIGNATURES.find(([, ok]) => ok(file.buffer))?.[0];
    if (!ext) throw new BadRequestException('Faqat JPG, PNG, WEBP yoki GIF rasm yuklash mumkin');
    // GIF — animatsiya saqlansin; qolganlari WebP (1600px gacha) — sahifa tez ochiladi.
    if (ext === 'gif') {
      const key = `lesson-img/${randomUUID()}.gif`;
      await this.storage.put(key, file.buffer, IMAGE_MIME.gif!, 'public');
      return { url: this.storage.publicUrl(key) };
    }
    const key = `lesson-img/${randomUUID()}.webp`;
    await this.storage.put(key, await toWebp(file.buffer, { maxWidth: 1600 }), 'image/webp', 'public');
    return { url: this.storage.publicUrl(key) };
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.lessons.byId(id, actor);
  }

  @Post()
  @Roles('TEACHER')
  create(@ZBody(createLessonSchema) body: CreateLessonInput, @CurrentActor() actor: Actor, @Client() client: ClientInfo) {
    return this.lessons.create(body, actor, client);
  }

  @Patch(':id')
  @Roles('TEACHER')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(updateLessonSchema) body: UpdateLessonInput,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    return this.lessons.update(id, body, actor, client);
  }

  /** Standart — arxivlash; `?hard=true` — butunlay o'chirish. */
  @Delete(':id')
  @Roles('TEACHER')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('hard') hard: string | undefined,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    return this.lessons.remove(id, hard === 'true', actor, client);
  }

  // ---- Mavzu materiallari ----

  @Get(':id/materials')
  materialsList(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.materials.listForLesson(id, actor);
  }

  /** Multer limiti xotiraga yuklashdan oldin ishlaydi (oshsa 413). */
  @Post(':id/materials')
  @Roles('TEACHER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MATERIAL_MAX_BYTES } }))
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentActor() actor: Actor,
    @Client() client: ClientInfo,
  ) {
    return this.materials.upload(id, file, actor, client);
  }
}

/** Barcha ko'rinadigan materiallar (`?lessonId=` bilan — bitta mavzu), yuklab olish, o'chirish. */
@Controller('materials')
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  @Get()
  list(@ZQuery(materialQuerySchema) q: MaterialQuery, @CurrentActor() actor: Actor) {
    return this.materials.list(actor, q.lessonId);
  }

  @Get(':id/download')
  download(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor) {
    return this.materials.downloadUrl(id, actor);
  }

  @Delete(':id')
  @Roles('TEACHER')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentActor() actor: Actor, @Client() client: ClientInfo) {
    return this.materials.remove(id, actor, client);
  }
}
