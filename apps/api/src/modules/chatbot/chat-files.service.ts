import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { AI_FILE_MAX_BYTES, AI_READABLE_MIME, type AiFileDto, CHAT_FILE_MIME } from '@eco/shared';

import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { AssistantService } from './assistant.service';
import type { AiAttachment } from './providers/ai-provider';

/** Multer chegarasi biroz kattaroq — aniq o'zbekcha xabar bizdan chiqsin. */
export const CHAT_FILE_MULTER_LIMIT = AI_FILE_MAX_BYTES + 64 * 1024;

export const chatFileKey = (ownerId: string, id: string) => `chat/${ownerId}/${id}`;

const startsWith = (buf: Buffer, hex: string) => buf.subarray(0, hex.length / 2).equals(Buffer.from(hex, 'hex'));

/** Kengaytma emas, faylning boshidagi baytlar tekshiriladi. */
function contentMatches(mime: string, buf: Buffer): boolean {
  switch (mime) {
    case 'image/png':
      return startsWith(buf, '89504e470d0a1a0a');
    case 'image/jpeg':
      return startsWith(buf, 'ffd8ff');
    case 'image/gif':
      return startsWith(buf, '47494638');
    case 'image/webp':
      return startsWith(buf, '52494646') && buf.subarray(8, 12).toString('latin1') === 'WEBP';
    case 'application/pdf':
      return startsWith(buf, '25504446');
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return startsWith(buf, '504b0304');
    case 'application/msword':
      return startsWith(buf, 'd0cf11e0a1b11ae1');
    case 'text/plain':
      return !buf.includes(0);
    default:
      return false;
  }
}

export const isAiReadable = (mime: string) => (AI_READABLE_MIME as readonly string[]).includes(mime);

type FileRow = { id: string; name: string; mime: string; size: number };

/** Yordam oynasidagi biriktirmalar: yuklash, egalikni tekshirish, ko'rish havolasi, AI uchun o'qish. */
@Injectable()
export class ChatFilesService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly assistant: AssistantService,
  ) {}

  onModuleInit() {
    this.assistant.useAttachments({
      resolveOwned: (userId, ids) => this.resolveOwned(userId, ids),
      read: (ownerId, file) => this.read(ownerId, file),
      withUrls: (ownerId, files) => this.withUrls(ownerId, files),
    });
  }

  async upload(ownerId: string, file: Express.Multer.File | undefined): Promise<AiFileDto> {
    if (!file) throw new BadRequestException('Fayl tanlanmadi');
    if (file.size > AI_FILE_MAX_BYTES) throw new BadRequestException('Fayl 2 MB dan katta. Kichikroq fayl tanlang.');
    if (!(CHAT_FILE_MIME as readonly string[]).includes(file.mimetype) || !contentMatches(file.mimetype, file.buffer)) {
      throw new BadRequestException("Bu turdagi faylni yuborib bo'lmaydi (rasm, PDF, Word yoki matn)");
    }
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200) || 'fayl';
    const row = await this.prisma.chatFile.create({
      data: { ownerId, name, mime: file.mimetype, size: file.size },
      select: { id: true, name: true, mime: true, size: true },
    });
    try {
      await this.storage.put(chatFileKey(ownerId, row.id), file.buffer, file.mimetype);
    } catch (err) {
      await this.prisma.chatFile.delete({ where: { id: row.id } });
      throw err;
    }
    return (await this.withUrls(ownerId, [row]))[0]!;
  }

  /** Faqat o'zi yuklagan fayllar; bittasi topilmasa — 400. */
  async resolveOwned(ownerId: string, ids: string[]): Promise<AiFileDto[]> {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const rows = await this.prisma.chatFile.findMany({
      where: { id: { in: unique }, ownerId },
      select: { id: true, name: true, mime: true, size: true },
    });
    if (rows.length !== unique.length) throw new BadRequestException('Biriktirilgan fayl topilmadi — qayta yuklang');
    return unique.map((id) => rows.find((r) => r.id === id)!);
  }

  async read(ownerId: string, file: AiFileDto): Promise<AiAttachment | null> {
    if (!isAiReadable(file.mime)) return null;
    const data = await this.storage.get(chatFileKey(ownerId, file.id));
    return { mime: file.mime, data: data.toString('base64') };
  }

  /** DTO'ga vaqtinchalik ko'rish havolasini qo'shadi (saqlangan JSON'da havola yo'q). */
  async withUrls(ownerId: string, files: FileRow[]): Promise<AiFileDto[]> {
    return Promise.all(
      files.map(async (f) => ({
        id: f.id,
        name: f.name,
        mime: f.mime,
        size: f.size,
        url: await this.storage.viewUrl(chatFileKey(ownerId, f.id), f.name, f.mime),
      })),
    );
  }
}
