import { Fragment, type ReactNode, useState } from 'react';

import { optimizedImage, optimizedSrcSet } from '@/shared/lib/optimized-image';

/**
 * AI javoblari va dars matnlari uchun kichik, xavfsiz markdown: sarlavha, ro'yxat,
 * qalin/kursiv, `kod`, havola, jadval (`| a | b |`), alohida qatordagi rasm. HTML qabul qilinmaydi — hammasi React matn tugunlari;
 * havolalar faqat http(s) yoki nisbiy.
 */

const INLINE = /(`[^`\n]+`)|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_/g;

const safeUrl = (u: string) => (/^(https?:\/\/|\/(?!\/))/i.test(u) ? u : null);

function inline(text: string, kp = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  const re = new RegExp(INLINE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${kp}${k++}`;
    if (m[1]) out.push(<code key={key}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) {
      const href = safeUrl(m[3]!);
      out.push(
        href ? (
          <a key={key} href={href} target={/^(https?:|\/interaktiv\/)/.test(href) ? '_blank' : undefined} rel="noopener noreferrer">
            {m[2]}
          </a>
        ) : (
          m[2]
        ),
      );
    } else if (m[4] || m[5]) out.push(<strong key={key}>{inline((m[4] ?? m[5])!, key)}</strong>);
    else out.push(<em key={key}>{inline((m[6] ?? m[7])!, key)}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; lines: string[] }
  | { t: 'ul' | 'ol'; items: string[]; start: number }
  | { t: 'code'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'img'; alt: string; src: string }
  | { t: 'hr' };

const IMG_LINE = /^\s*!\[([^\]\n]*)\]\(([^)\s]+)\)\s*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

function parse(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith('```')) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith('```')) body.push(lines[i++]!);
      i++;
      out.push({ t: 'code', text: body.join('\n') });
      continue;
    }
    if (TABLE_ROW.test(line) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && TABLE_ROW.test(lines[i]!)) rows.push(cells(lines[i++]!));
      out.push({ t: 'table', head, rows });
      continue;
    }
    const img = IMG_LINE.exec(line);
    if (img) {
      const src = safeUrl(img[2]!);
      if (src) out.push({ t: 'img', alt: img[1]!, src });
      i++;
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      out.push({ t: 'h', level: h[1]!.length, text: h[2]! });
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    const ul = /^\s*[-*•]\s+/;
    const ol = /^\s*(\d+)[.)]\s+/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line);
      const re = ordered ? ol : ul;
      const start = ordered ? Number(ol.exec(line)![1]) : 1;
      const items: string[] = [];
      while (i < lines.length && (re.test(lines[i]!) || (/^\s{2,}\S/.test(lines[i]!) && items.length))) {
        const l = lines[i]!;
        if (re.test(l)) items.push(l.replace(re, ''));
        else items[items.length - 1] += ` ${l.trim()}`;
        i++;
      }
      out.push({ t: ordered ? 'ol' : 'ul', items, start });
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6}\s|```|\s*[-*•]\s+|\s*\d+[.)]\s+)/.test(lines[i]!) &&
      !(TABLE_ROW.test(lines[i]!) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]!)) &&
      !IMG_LINE.test(lines[i]!)
    ) {
      para.push(lines[i++]!);
    }
    out.push({ t: 'p', lines: para });
  }
  return out;
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  return (
    <div className={className}>
      {parse(source).map((b, i) => {
        const k = `b${i}`;
        switch (b.t) {
          case 'h':
            return (
              <p key={k} className="md-h">
                <strong>{inline(b.text, k)}</strong>
              </p>
            );
          case 'ul':
            return (
              <ul key={k}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it, `${k}-${j}`)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={k} start={b.start}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it, `${k}-${j}`)}</li>
                ))}
              </ol>
            );
          case 'code':
            return (
              <pre key={k}>
                <code>{b.text}</code>
              </pre>
            );
          case 'table':
            return (
              <div key={k} className="md-table">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j}>{inline(c, `${k}-h${j}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, ri) => (
                      <tr key={ri}>
                        {b.head.map((_, j) => (
                          <td key={j}>{inline(r[j] ?? '', `${k}-${ri}-${j}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'img':
            return (
              <MdImage key={k} src={b.src} alt={b.alt} />
            );
          case 'hr':
            return <hr key={k} />;
          default:
            return (
              <p key={k}>
                {b.lines.map((l, j) => (
                  <Fragment key={j}>
                    {j ? <br /> : null}
                    {inline(l, `${k}-${j}`)}
                  </Fragment>
                ))}
              </p>
            );
        }
      })}
    </div>
  );
}

/** Matndagi rasm: WebP, ekranga mos o'lcham; optimizator xato bersa — asl rasm. */
function MdImage({ src, alt }: { src: string; alt: string }) {
  const [raw, setRaw] = useState(false);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- markdown ichidagi tashqi/statik rasm
    <img
      src={raw ? src : optimizedImage(src)}
      srcSet={raw ? undefined : optimizedSrcSet(src)}
      sizes="(max-width: 768px) 100vw, 640px"
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setRaw(true)}
      className="md-img"
    />
  );
}
