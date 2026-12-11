import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { LessonMaterialDto } from '@eco/shared';
import mammoth from 'mammoth';

import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { type Actor, type ClientInfo, isStudent } from '../auth/actor';
import { LESSON_VISIBILITY_SELECT, LessonAccess, STUDENT_LESSON_WHERE } from './lesson-access.service';
import { toMaterialDto } from './lesson.mappers';

/** Web klient (features/learning/lib/file-upload.ts) bilan sinxron. */
export const MATERIAL_MAX_BYTES = 30 * 1024 * 1024;

const ALLOWED_MIME = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/plain',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
  'application/zip',
  'application/x-rar-compressed',
  'application/vnd.rar',
  'application/x-7z-compressed',
  'audio/mpeg',
  'video/mp4',
]);

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Chatbot konteksti uchun saqlanadigan matn chegarasi. */
const INDEX_MAX_CHARS = 200_000;
const FILE_NOT_FOUND = 'Fayl topilmadi';
const LESSON_NOT_FOUND = 'Dars topilmadi';

/**
 * Multer fayl nomini latin1 deb o'qiydi — UTF-8 (kirill, o‘) nomlar buziladi.
 * Qayta dekodlash faqat natija toza UTF-8 bo'lsa qabul qilinadi.
 */
function decodeName(raw: string): string {
  const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
  return utf8.includes('�') ? raw : utf8;
}

function sanitizeName(name: string): string {
  return name.replace(/[^\w.\-()Ѐ-ӿ]+/g, '_').slice(0, 200);
}

/** Mavzu materiallari (fayllar). Har material bitta mavzuga tegishli. */
@Injectable()
export class MaterialsService {
  private readonly logger = new Logger(MaterialsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LessonAccess,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Materiallar ro'yxati (ixtiyoriy — bitta mavzu bo'yicha). Talabaga yashirin
   * (nashr etilmagan/arxivlangan) mavzularning fayllari ko'rsatilmaydi.
   */
  async list(actor: Actor, lessonId?: string): Promise<LessonMaterialDto[]> {
    const student = isStudent(actor);
    if (student && !(await this.access.studentHasAccess(actor))) return [];
    const where: Prisma.LessonMaterialWhereInput = {
      lessonId,
      ...(student ? { lesson: STUDENT_LESSON_WHERE } : {}),
    };
    const rows = await this.prisma.lessonMaterial.findMany({ where, orderBy: { createdAt: 'desc' } });
    return rows.map(toMaterialDto);
  }

  /** Bitta mavzuning materiallari — mavzu ko'rinmasa 404. */
  async listForLesson(lessonId: string, actor: Actor): Promise<LessonMaterialDto[]> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId }, select: LESSON_VISIBILITY_SELECT });
    if (!lesson || !(await this.access.canView(lesson, actor))) throw new NotFoundException(LESSON_NOT_FOUND);
    return this.list(actor, lessonId);
  }

  async upload(
    lessonId: string,
    file: Express.Multer.File | undefined,
    actor: Actor,
    client: ClientInfo,
  ): Promise<LessonMaterialDto> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId }, select: { id: true } });
    if (!lesson) throw new NotFoundException(LESSON_NOT_FOUND);
    if (!file) throw new BadRequestException('Fayl yuborilmagan');
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new UnprocessableEntityException(`Fayl turi qo‘llab-quvvatlanmaydi (${file.mimetype}).`);
    }
    if (file.size > MATERIAL_MAX_BYTES) {
      throw new UnprocessableEntityException(
        `Fayl juda katta (${(file.size / 1024 / 1024).toFixed(1)} MB). Maks: 30 MB.`,
      );
    }

    const fileName = sanitizeName(decodeName(file.originalname));
    const storageKey = `materials/${lessonId}/${randomBytes(8).toString('hex')}-${fileName}`;
    await this.storage.put(storageKey, file.buffer, file.mimetype);
    try {
      const row = await this.prisma.lessonMaterial.create({
        data: {
          lessonId,
          fileName,
          storageKey,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          uploadedBy: actor.id,
          contentText: await this.extractText(file),
        },
      });
      await this.audit.record({ userId: actor.id, action: 'CREATE', subjectType: 'LessonMaterial', subjectId: row.id, ...client });
      return toMaterialDto(row);
    } catch (err) {
      // DB yozilmasa fayl yetim qolmasin.
      await this.storage.remove(storageKey);
      throw err;
    }
  }

  async downloadUrl(id: string, actor: Actor): Promise<{ url: string; fileName: string }> {
    const row = await this.prisma.lessonMaterial.findUnique({
      where: { id },
      select: { storageKey: true, fileName: true, lesson: { select: LESSON_VISIBILITY_SELECT } },
    });
    if (!row || !(await this.access.canView(row.lesson, actor))) throw new NotFoundException(FILE_NOT_FOUND);
    if (!(await this.access.isLessonOpenFor(actor, row.lesson))) throw new NotFoundException(FILE_NOT_FOUND);
    return { url: await this.storage.downloadUrl(row.storageKey, row.fileName), fileName: row.fileName };
  }

  async remove(id: string, actor: Actor, client: ClientInfo) {
    const row = await this.prisma.lessonMaterial.findUnique({ where: { id }, select: { storageKey: true } });
    if (!row) throw new NotFoundException(FILE_NOT_FOUND);
    await this.prisma.lessonMaterial.delete({ where: { id } });
    await this.storage.remove(row.storageKey);
    await this.audit.record({ userId: actor.id, action: 'DELETE', subjectType: 'LessonMaterial', subjectId: id, ...client });
    return { ok: true };
  }

  /** Chatbot RAG uchun matn: txt/csv to'g'ridan-to'g'ri, docx — mammoth. Xato yuklashni to'xtatmaydi. */
  private async extractText(file: Express.Multer.File): Promise<string | null> {
    // Postgres TEXT NUL belgini qabul qilmaydi — butun yuklash yiqilmasin.
    const clean = (s: string) => s.replaceAll('\u0000', '').slice(0, INDEX_MAX_CHARS);
    try {
      if (file.mimetype === 'text/plain' || file.mimetype === 'text/csv') {
        return clean(file.buffer.toString('utf8'));
      }
      if (file.mimetype === DOCX_MIME) {
        return clean((await mammoth.extractRawText({ buffer: file.buffer })).value);
      }
    } catch (err) {
      this.logger.warn({ err, file: file.originalname }, 'Fayldan matn ajratilmadi');
    }
    return null;
  }
}
