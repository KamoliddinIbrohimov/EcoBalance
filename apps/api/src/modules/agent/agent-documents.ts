import { randomUUID } from 'node:crypto';

import { BadRequestException, Injectable } from '@nestjs/common';
import mammoth from 'mammoth';

import { StorageService } from '../../infra/storage.service';

/** Agentga beriladigan manba fayl: Word (docx), matn yoki markdown. */
export const AGENT_DOC_MAX_BYTES = 20 * 1024 * 1024;
/** Bitta hujjatdan modelga beriladigan matn chegarasi (belgi). */
export const AGENT_DOC_MAX_CHARS = 60_000;

const WEB_IMAGES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' };

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

const inline = (html: string) =>
  decode(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, (_, __, t: string) => (t.trim() ? `**${t.trim()}**` : t))
      .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, (_, __, t: string) => (t.trim() ? `*${t.trim()}*` : t))
      .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, t: string) =>
        /^https?:/.test(href) ? `[${t}](${href})` : t,
      )
      .replace(/<img [^>]*src="([^"]+)"[^>]*>/gi, (_, src: string) => `\n\n![Rasm](${src})\n\n`)
      .replace(/<[^>]+>/g, ''),
  ).replace(/[ \t]+/g, ' ');

/** mammoth HTML'i (oddiy teglar) → markdown. */
export function htmlToMarkdown(html: string): string {
  const out: string[] = [];
  const blocks = html.match(/<(h[1-6]|p|ul|ol|table)[^>]*>[\s\S]*?<\/\1>|<img [^>]*>/gi) ?? [];
  for (const b of blocks) {
    const tag = /^<(\w+)/.exec(b)![1]!.toLowerCase();
    if (tag === 'img') {
      out.push(inline(b).trim());
    } else if (/^h[1-6]$/.test(tag)) {
      const t = inline(b).trim();
      if (t) out.push(`### ${t.replace(/^\*\*(.*)\*\*$/, '$1')}`);
    } else if (tag === 'p') {
      const t = inline(b).trim();
      if (t) out.push(t);
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...b.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => inline(m[1]!).trim()).filter(Boolean);
      out.push(items.map((t, i) => (tag === 'ol' ? `${i + 1}. ${t}` : `- ${t}`)).join('\n'));
    } else if (tag === 'table') {
      const rows = [...b.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
        [...r[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => inline(c[1]!).trim().replace(/\|/g, '/')),
      );
      if (rows.length) {
        const w = Math.max(...rows.map((r) => r.length));
        const line = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => r[i] ?? '').join(' | ')} |`;
        out.push([line(rows[0]!), `|${' --- |'.repeat(w)}`, ...rows.slice(1).map(line)].join('\n'));
      }
    }
  }
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export interface AgentDocument {
  name: string;
  text: string;
  images: number;
  truncated: boolean;
}

@Injectable()
export class AgentDocuments {
  constructor(private readonly storage: StorageService) {}

  /** Faylni matnga aylantiradi; Word ichidagi rasmlar ochiq bucket'ga yuklanib, havola sifatida qoladi. */
  async extract(file: Express.Multer.File | undefined): Promise<AgentDocument> {
    if (!file?.buffer?.length) throw new BadRequestException('Fayl tanlanmagan');
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
    const lower = name.toLowerCase();
    let text: string;
    let images = 0;
    if (lower.endsWith('.docx')) {
      if (file.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('Word fayli buzilgan');
      const res = await mammoth.convertToHtml(
        { buffer: file.buffer },
        {
          convertImage: mammoth.images.imgElement(async (image) => {
            const ext = WEB_IMAGES[image.contentType];
            if (!ext) return { src: '' };
            const key = `lesson-img/${randomUUID()}.${ext}`;
            await this.storage.put(key, await image.readAsBuffer(), image.contentType, 'public');
            images++;
            return { src: this.storage.publicUrl(key) };
          }),
        },
      );
      text = htmlToMarkdown(res.value.replace(/<img [^>]*src=""[^>]*>/g, ''));
    } else if (/\.(txt|md|markdown)$/.test(lower)) {
      text = file.buffer.toString('utf8').replace(/\r\n?/g, '\n').trim();
    } else {
      throw new BadRequestException('Faqat Word (.docx), .txt yoki .md fayl. PDF bo‘lsa, matnini nusxa olib yozing.');
    }
    if (!text) throw new BadRequestException('Fayldan matn topilmadi');
    const truncated = text.length > AGENT_DOC_MAX_CHARS;
    return { name, text: truncated ? text.slice(0, AGENT_DOC_MAX_CHARS) : text, images, truncated };
  }
}
