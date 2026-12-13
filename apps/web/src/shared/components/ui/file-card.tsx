import { Download } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

const KIND_TONE: Record<string, string> = {
  pdf: 'bg-red-500',
  doc: 'bg-blue-600',
  sheet: 'bg-emerald-600',
  slide: 'bg-orange-500',
  archive: 'bg-amber-600',
  text: 'bg-slate-500',
  other: 'bg-slate-500',
};

function extOf(name: string) {
  const e = name.split('.').pop() ?? '';
  return e && e !== name ? e.slice(0, 4).toUpperCase() : 'FAYL';
}

function kindOf(name: string, mime?: string) {
  const e = name.split('.').pop()?.toLowerCase() ?? '';
  if (e === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['doc', 'docx', 'odt', 'rtf'].includes(e)) return 'doc';
  if (['xls', 'xlsx', 'csv', 'ods'].includes(e)) return 'sheet';
  if (['ppt', 'pptx', 'odp'].includes(e)) return 'slide';
  if (['zip', 'rar', '7z'].includes(e)) return 'archive';
  if (['txt', 'md'].includes(e)) return 'text';
  return 'other';
}

export function formatFileSize(bytes?: number | null) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`;
}

/**
 * Telegram uslubidagi fayl kartochkasi: rangli tur belgisi, nomi, turi va hajmi.
 * Bosilsa fayl yangi oynada ochiladi (PDF — brauzerning o'z ko'rish oynasida).
 * `onPrimary` — yashil (o'z) xabar ichida bo'lsa ranglar shunga moslanadi.
 */
export function FileCard({
  name,
  url,
  size,
  mime,
  onPrimary,
  className,
}: {
  name: string;
  url?: string | null;
  size?: number | null;
  mime?: string;
  onPrimary?: boolean;
  className?: string;
}) {
  const kind = kindOf(name, mime);
  const sizeText = formatFileSize(size);
  const body = (
    <>
      <span
        className={cn(
          'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[10px] font-bold tracking-wide text-white shadow-sm',
          KIND_TONE[kind],
        )}
      >
        {extOf(name)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className={cn('block text-xs', onPrimary ? 'text-primary-foreground/75' : 'text-muted-foreground')}>
          {[extOf(name), sizeText].filter(Boolean).join(' · ')}
          {url ? ' · Ochish' : ''}
        </span>
      </span>
      {url ? <Download className={cn('h-4 w-4 shrink-0', onPrimary ? 'opacity-80' : 'text-muted-foreground')} /> : null}
    </>
  );
  const base = cn(
    'flex w-full max-w-[280px] items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors',
    onPrimary ? 'bg-primary-foreground/15 hover:bg-primary-foreground/25' : 'border border-border/60 bg-background hover:bg-secondary/60',
    className,
  );
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" title={`${name} — ochish`} className={base}>
      {body}
    </a>
  ) : (
    <div className={base} title={name}>
      {body}
    </div>
  );
}
