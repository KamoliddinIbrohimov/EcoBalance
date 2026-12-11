import { randomUUID } from 'node:crypto';

import { BadRequestException, Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { z } from 'zod';

import { AuditService } from '../../infra/audit.service';
import { StorageService } from '../../infra/storage.service';
import type { Actor, ClientInfo } from '../auth/actor';
import { PlatformSettingsService } from './settings.service';

/** Ochiq bosh sahifadagi "O'qituvchilar" bo'limi — admin to'ldiradi. */
const SETTING_KEY = 'landing_teachers';
const PHOTO_PREFIX = 'landing/teachers/';
const PHOTO_KEY_RE = /^landing\/teachers\/[a-z0-9-]+\.webp$/;
export const TEACHER_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const TEACHER_PHOTO_MULTER_LIMIT = 8 * 1024 * 1024;
const PHOTO_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const text = (max: number) => z.string().trim().max(max).default('');
const localized = (max: number) => z.object({ uz: text(max), ru: text(max), en: text(max) });

const teacherSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  photoKey: z.string().regex(PHOTO_KEY_RE).nullable().default(null),
  role: localized(160),
  bio: localized(1200),
});
export const saveTeachersSchema = z.object({ teachers: z.array(teacherSchema).max(12) });
export type SaveTeachersInput = z.infer<typeof saveTeachersSchema>;

interface StoredTeacher {
  id: string;
  name: string;
  photoKey: string | null;
  role: { uz: string; ru: string; en: string };
  bio: { uz: string; ru: string; en: string };
}

export interface TeacherDto extends StoredTeacher {
  photoUrl: string | null;
}

@Injectable()
export class LandingTeachersService {
  constructor(
    private readonly settings: PlatformSettingsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<TeacherDto[]> {
    return (await this.read()).map((t) => ({
      ...t,
      photoUrl: t.photoKey ? this.storage.publicUrl(t.photoKey) : null,
    }));
  }

  async save(input: SaveTeachersInput, actor: Actor, client: ClientInfo): Promise<TeacherDto[]> {
    const previous = await this.read();
    const next: StoredTeacher[] = input.teachers.map((t) => ({
      id: t.id ?? randomUUID(),
      name: t.name,
      photoKey: t.photoKey,
      role: t.role,
      bio: t.bio,
    }));
    await this.settings.set(SETTING_KEY, JSON.stringify(next), actor.id);

    // endi ishlatilmaydigan suratlarni bucket'dan olib tashlaymiz
    const used = new Set(next.map((t) => t.photoKey).filter(Boolean));
    for (const t of previous) {
      if (t.photoKey && !used.has(t.photoKey)) await this.storage.remove(t.photoKey, 'public').catch(() => undefined);
    }

    await this.audit.record({
      userId: actor.id,
      action: 'UPDATE',
      subjectType: 'PlatformSetting',
      changes: { keys: [SETTING_KEY], count: next.length },
      ...client,
    });
    return this.list();
  }

  /**
   * Bosh sahifadagi o'qituvchi surati — profil rasmi yo'q ustoz uchun zaxira.
   * Avval ism-familiyasi mos keladigani, bo'lmasa surati bor birinchi o'qituvchi.
   */
  async photoFor(firstName: string, lastName: string): Promise<string | null> {
    const withPhoto = (await this.read()).filter((t) => t.photoKey);
    if (!withPhoto.length) return null;
    const norm = (v: string) => v.toLocaleLowerCase('uz').replace(/[^a-zа-яёўқғҳ]/gi, '');
    const parts = [firstName, lastName].map(norm).filter((p) => p.length > 1);
    const words = (n: string) => n.split(/\s+/).map(norm);
    const match = withPhoto.find((t) => parts.length > 0 && parts.every((p) => words(t.name).includes(p)));
    return this.storage.publicUrl((match ?? withPhoto[0]).photoKey as string);
  }

  /** Suratni 600px WebP'ga kichraytirib yuklaydi; kalit keyin `save` bilan biriktiriladi. */
  async uploadPhoto(file: Express.Multer.File): Promise<{ photoKey: string; photoUrl: string }> {
    if (!PHOTO_MIME.has(file.mimetype)) throw new BadRequestException('Faqat JPG, PNG yoki WebP yuklash mumkin');
    if (file.size > TEACHER_PHOTO_MAX_BYTES) throw new BadRequestException('Rasm hajmi 5 MB dan oshmasligi kerak');
    const optimized = await sharp(file.buffer)
      .rotate()
      .resize({ width: 600, height: 600, fit: 'cover', position: 'attention', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer()
      .catch(() => {
        throw new BadRequestException('Rasmni o‘qib bo‘lmadi — fayl buzilgan bo‘lishi mumkin');
      });
    const photoKey = `${PHOTO_PREFIX}${randomUUID()}.webp`;
    await this.storage.put(photoKey, optimized, 'image/webp', 'public');
    return { photoKey, photoUrl: this.storage.publicUrl(photoKey) };
  }

  private async read(): Promise<StoredTeacher[]> {
    const raw = await this.settings.get(SETTING_KEY);
    if (!raw) return [];
    try {
      const parsed = saveTeachersSchema.shape.teachers.safeParse(JSON.parse(raw));
      if (!parsed.success) return [];
      return parsed.data.map((t) => ({ ...t, id: t.id ?? randomUUID() }));
    } catch {
      return [];
    }
  }
}
