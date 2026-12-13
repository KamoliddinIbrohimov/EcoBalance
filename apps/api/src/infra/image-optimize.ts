import { BadRequestException } from '@nestjs/common';
import sharp from 'sharp';

/**
 * Yuklangan rasmni WebP'ga o'tkazadi va kichraytiradi (JPG/PNG 300 KB–5 MB → odatda
 * 50–250 KB). GIF o'zgarishsiz qoladi — animatsiya yo'qolmasin.
 */
export async function toWebp(
  buffer: Buffer,
  opts: { maxWidth: number; square?: boolean; quality?: number },
): Promise<Buffer> {
  const img = sharp(buffer).rotate();
  const sized = opts.square
    ? img.resize({ width: opts.maxWidth, height: opts.maxWidth, fit: 'cover', position: 'attention', withoutEnlargement: true })
    : img.resize({ width: opts.maxWidth, withoutEnlargement: true });
  return sized
    .webp({ quality: opts.quality ?? 80 })
    .toBuffer()
    .catch(() => {
      throw new BadRequestException('Rasmni o‘qib bo‘lmadi — fayl buzilgan bo‘lishi mumkin');
    });
}
