import { randomUUID } from 'node:crypto';

import { BadRequestException, Injectable } from '@nestjs/common';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import sharp from 'sharp';

import { StorageService } from '../../infra/storage.service';

/** Agentga beriladigan manba fayl: Word (docx), Excel (xlsx), CSV, PDF, matn/markdown yoki rasm (skrinshot). */
export const AGENT_DOC_MAX_BYTES = 5 * 1024 * 1024;
const PDF_MAX_PAGES = 300;
/** Bitta hujjatdan modelga beriladigan matn chegarasi (belgi). */
export const AGENT_DOC_MAX_CHARS = 60_000;
/** Dars nazariyasini fayldan yuklash (Word/PDF, rasmlari bilan). */
export const THEORY_FILE_MAX_BYTES = 20 * 1024 * 1024;
/** PDF'dan olinadigan rasmlar: kichik belgi/logotiplar tashlanadi, soni cheklanadi. */
const PDF_IMAGE_MIN_SIDE = 80;
const PDF_MAX_IMAGES = 40;

/** Agentga yuborilgan skrinshot kaliti (egasi bo'yicha ajratilgan). */
export const agentImageKey = (ownerId: string, id: string) => `agent-img/${ownerId}/${id}.jpg`;
/** Agentga yuborilgan asl hujjat (PDF, Word, Excel…) — chatda ochib ko'rish uchun. */
export const agentFileKey = (ownerId: string, id: string) => `agent-file/${ownerId}/${id}`;
const DOC_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8',
  markdown: 'text/plain; charset=utf-8',
};
const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
const SHEET_MAX_ROWS = 2000;

/* pdfjs-dist faqat ESM — CommonJS'dan dinamik import (TS uni require'ga aylantirmasligi uchun). */
interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}
interface PdfImage {
  width: number;
  height: number;
  /** 1 — 1 bit kulrang, 2 — RGB, 3 — RGBA */
  kind: number;
  data?: Uint8Array | Uint8ClampedArray;
}
interface PdfObjs {
  get(id: string, cb: (v: PdfImage) => void): void;
}
interface PdfPage {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getOperatorList(): Promise<{ fnArray: number[]; argsArray: unknown[][] }>;
  objs: PdfObjs;
  commonObjs: PdfObjs;
  cleanup(): void;
}
interface PdfJs {
  OPS: { paintImageXObject: number };
  getDocument(src: Record<string, unknown>): {
    promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPage>; destroy(): Promise<void> }>;
  };
}

/** pdfjs rasm obyekti → JPEG (1 bitli, RGB va RGBA). */
async function pdfImageToJpeg(img: PdfImage): Promise<Buffer | null> {
  const { width: w, height: h, data } = img;
  if (!data || w < PDF_IMAGE_MIN_SIDE || h < PDF_IMAGE_MIN_SIDE) return null;
  let raw: Buffer;
  let channels: 1 | 3 | 4;
  if (img.kind === 3) [raw, channels] = [Buffer.from(data.buffer, data.byteOffset, data.byteLength), 4];
  else if (img.kind === 2) [raw, channels] = [Buffer.from(data.buffer, data.byteOffset, data.byteLength), 3];
  else if (img.kind === 1) {
    const rowBytes = (w + 7) >> 3;
    raw = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * w + x] = (data[y * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1 ? 255 : 0;
    channels = 1;
  } else return null;
  return sharp(raw, { raw: { width: w, height: h, channels } })
    .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82 })
    .toBuffer()
    .catch(() => null);
}
const esmImport = new Function('s', 'return import(s)') as (s: string) => Promise<unknown>;

/**
 * PDF matni (sahifalar orasida bo'sh qator). Skaner qilingan (matnsiz) PDF uchun bo'sh qator qaytadi.
 * `onImage` berilsa — sahifadagi rasmlar ham olinadi (JPEG), saqlangan manzil sahifa matnidan keyin
 * `![Rasm](url)` bo'lib qo'yiladi.
 */
export async function pdfToText(
  buf: Buffer,
  load: () => Promise<unknown> = () => esmImport('pdfjs-dist/legacy/build/pdf.mjs'),
  onImage?: (jpg: Buffer) => Promise<string>,
): Promise<string> {
  const pdfjs = (await load()) as PdfJs;
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    isOffscreenCanvasSupported: false,
    verbosity: 0,
  }).promise;
  try {
    const pages: string[] = [];
    const seen = new Set<string>();
    for (let n = 1; n <= Math.min(doc.numPages, PDF_MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      let text = items
        .map((it) => (it.str ?? '') + (it.hasEOL ? '\n' : ''))
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (onImage && seen.size < PDF_MAX_IMAGES) {
        const ops = await page.getOperatorList();
        for (let i = 0; i < ops.fnArray.length && seen.size < PDF_MAX_IMAGES; i++) {
          if (ops.fnArray[i] !== pdfjs.OPS.paintImageXObject) continue;
          const id = String(ops.argsArray[i]?.[0] ?? '');
          // takrorlanuvchi (har sahifadagi logotip) rasm bir marta olinadi
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const store = id.startsWith('g_') ? page.commonObjs : page.objs;
          const img = await new Promise<PdfImage | null>((res) => {
            try {
              store.get(id, res);
            } catch {
              res(null);
            }
          });
          const jpg = img ? await pdfImageToJpeg(img) : null;
          if (jpg) text += `\n\n![Rasm](${await onImage(jpg)})`;
        }
      }
      pages.push(text.trim());
      page.cleanup();
    }
    return pages.filter(Boolean).join('\n\n');
  } finally {
    await doc.destroy();
  }
}

const xmlText = (s: string) => decode(s.replace(/<[^>]+>/g, ''));

/** Ustun harfi (A, B, …, AA) → 0 dan boshlanadigan indeks. */
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Jadval qatorlari → markdown jadval (birinchi qator — sarlavha). */
function rowsToMarkdown(rows: string[][]): string {
  const clean = rows.map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim().replace(/\|/g, '/'))).filter((r) => r.some(Boolean));
  if (!clean.length) return '';
  const w = Math.max(...clean.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(clean[0]!), `|${' --- |'.repeat(w)}`, ...clean.slice(1).map(line)].join('\n');
}

/** .xlsx (Office Open XML) — har bir varaq markdown jadvalga. */
export async function xlsxToMarkdown(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const shared: string[] = [];
  const ss = await zip.file('xl/sharedStrings.xml')?.async('string');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1]!.replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const wb = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  const names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decode(m[1]!));
  const sheets = Object.keys(zip.files)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]));
  const out: string[] = [];
  for (const [i, path] of sheets.entries()) {
    const xml = await zip.file(path)!.async('string');
    const rows: string[][] = [];
    for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rows.length >= SHEET_MAX_ROWS) break;
      const row: string[] = [];
      for (const c of r[1]!.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1]!;
        const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1];
        const type = /t="(\w+)"/.exec(attrs)?.[1];
        const body = c[2] ?? '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = '';
        if (type === 's' && v !== undefined) val = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') val = xmlText(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
        else if (v !== undefined) val = decode(v);
        const idx = ref ? colIndex(ref) : row.length;
        while (row.length < idx) row.push('');
        row[idx] = val;
      }
      rows.push(row);
    }
    const table = rowsToMarkdown(rows);
    if (table) out.push(`### ${names[i] ?? `Varaq ${i + 1}`}\n\n${table}`);
  }
  return out.join('\n\n');
}

/** CSV (vergul, nuqta-vergul yoki tab bilan) → markdown jadval. */
export function csvToMarkdown(text: string): string {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const first = lines[0] ?? '';
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]!;
  const parse = (l: string) => {
    const cells: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i]!;
      if (q) {
        if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === sep) { cells.push(cur); cur = ''; } else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  return rowsToMarkdown(lines.slice(0, SHEET_MAX_ROWS).map(parse));
}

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
  /** document — matn sifatida; image — skrinshot (modelga rasm bo'lib boradi). */
  kind: 'document' | 'image';
  text: string;
  images: number;
  truncated: boolean;
  /** kind=image: saqlangan rasm ID'si. */
  imageId?: string;
  /** kind=document: saqlangan asl fayl (chatda ochish uchun). */
  fileId?: string;
  size?: number;
  mime?: string;
}

@Injectable()
export class AgentDocuments {
  constructor(private readonly storage: StorageService) {}

  /** Faylni matnga aylantiradi; Word ichidagi rasmlar ochiq bucket'ga yuklanib, havola sifatida qoladi. */
  async extract(file: Express.Multer.File | undefined, ownerId: string): Promise<AgentDocument> {
    if (!file?.buffer?.length) throw new BadRequestException('Fayl tanlanmagan');
    if (file.size > AGENT_DOC_MAX_BYTES) throw new BadRequestException('Fayl hajmi 5 MB dan oshmasligi kerak');
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 200);
    const lower = name.toLowerCase();
    let text: string;
    let images = 0;
    if (IMAGE_RE.test(lower) || /^image\/(png|jpeg|webp|gif)$/.test(file.mimetype)) {
      const jpg = await sharp(file.buffer)
        .rotate()
        .resize({ width: 1568, height: 1568, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 82 })
        .toBuffer()
        .catch(() => {
          throw new BadRequestException('Rasmni o‘qib bo‘lmadi');
        });
      const imageId = randomUUID();
      await this.storage.put(agentImageKey(ownerId, imageId), jpg, 'image/jpeg', 'private');
      return { name, kind: 'image', text: '', images: 1, truncated: false, imageId };
    }
    if (lower.endsWith('.xlsx')) {
      if (file.buffer.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('Excel fayli buzilgan');
      text = await xlsxToMarkdown(file.buffer).catch(() => {
        throw new BadRequestException('Excel faylini o‘qib bo‘lmadi');
      });
    } else if (lower.endsWith('.xls')) {
      throw new BadRequestException('Eski Excel (.xls) formati o‘qilmaydi — faylni .xlsx sifatida saqlab yuboring.');
    } else if (lower.endsWith('.csv')) {
      text = csvToMarkdown(file.buffer.toString('utf8'));
    } else if (lower.endsWith('.docx')) {
      ({ text, images } = await this.docxToMarkdown(file.buffer));
    } else if (lower.endsWith('.pdf')) {
      ({ text, images } = await this.pdfToMarkdown(file.buffer));
      if (!text.replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim()) {
        throw new BadRequestException('PDF ichida matn yo‘q (skaner qilingan) — sahifalarni rasm (skrinshot) sifatida yuboring.');
      }
    } else if (/\.(txt|md|markdown)$/.test(lower)) {
      text = file.buffer.toString('utf8').replace(/\r\n?/g, '\n').trim();
    } else {
      throw new BadRequestException('Faqat Word (.docx), Excel (.xlsx, .csv), PDF, .txt/.md yoki rasm (PNG, JPG).');
    }
    if (!text) throw new BadRequestException('Fayldan matn topilmadi');
    const truncated = text.length > AGENT_DOC_MAX_CHARS;
    const mime = DOC_MIME[lower.split('.').pop() ?? ''] ?? 'application/octet-stream';
    const fileId = randomUUID();
    await this.storage.put(agentFileKey(ownerId, fileId), file.buffer, mime, 'private');
    return {
      name,
      kind: 'document',
      text: truncated ? text.slice(0, AGENT_DOC_MAX_CHARS) : text,
      images,
      truncated,
      fileId,
      size: file.size,
      mime,
    };
  }

  /** Dars nazariyasi uchun: Word yoki PDF → markdown, ichidagi rasmlar ochiq bucket'ga yuklanadi. */
  async theoryFromFile(file: Express.Multer.File | undefined): Promise<{ markdown: string; images: number }> {
    if (!file?.buffer?.length) throw new BadRequestException('Fayl tanlanmagan');
    if (file.size > THEORY_FILE_MAX_BYTES) throw new BadRequestException('Fayl hajmi 20 MB dan oshmasligi kerak');
    const lower = Buffer.from(file.originalname, 'latin1').toString('utf8').toLowerCase();
    let res: { text: string; images: number };
    if (lower.endsWith('.docx')) res = await this.docxToMarkdown(file.buffer);
    else if (lower.endsWith('.pdf')) res = await this.pdfToMarkdown(file.buffer);
    else if (lower.endsWith('.doc')) throw new BadRequestException('Eski Word (.doc) o‘qilmaydi — faylni .docx sifatida saqlab yuklang.');
    else throw new BadRequestException('Faqat Word (.docx) yoki PDF fayl yuklash mumkin');
    const markdown = res.text.replace(/\n{3,}/g, '\n\n').trim();
    if (!markdown) throw new BadRequestException('Fayldan matn topilmadi (skaner qilingan PDF bo‘lishi mumkin)');
    return { markdown, images: res.images };
  }

  private async savePublicImage(buf: Buffer, contentType: string, ext: string): Promise<string> {
    const key = `lesson-img/${randomUUID()}.${ext}`;
    await this.storage.put(key, buf, contentType, 'public');
    return this.storage.publicUrl(key);
  }

  private async docxToMarkdown(buf: Buffer): Promise<{ text: string; images: number }> {
    if (buf.subarray(0, 2).toString('latin1') !== 'PK') throw new BadRequestException('Word fayli buzilgan');
    let images = 0;
    const res = await mammoth
      .convertToHtml(
        { buffer: buf },
        {
          convertImage: mammoth.images.imgElement(async (image) => {
            const ext = WEB_IMAGES[image.contentType];
            if (!ext) return { src: '' };
            images++;
            return { src: await this.savePublicImage(await image.readAsBuffer(), image.contentType, ext) };
          }),
        },
      )
      .catch(() => {
        throw new BadRequestException('Word faylini o‘qib bo‘lmadi');
      });
    return { text: htmlToMarkdown(res.value.replace(/<img [^>]*src=""[^>]*>/g, '')), images };
  }

  private async pdfToMarkdown(buf: Buffer): Promise<{ text: string; images: number }> {
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new BadRequestException('PDF fayli buzilgan');
    let images = 0;
    const text = await pdfToText(buf, undefined, async (jpg) => {
      images++;
      return this.savePublicImage(jpg, 'image/jpeg', 'jpg');
    }).catch(() => {
      throw new BadRequestException('PDF faylini o‘qib bo‘lmadi (parol bilan himoyalangan bo‘lishi mumkin)');
    });
    return { text, images };
  }
}
