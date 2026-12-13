'use client';

import { Leaf, type LucideIcon } from 'lucide-react';
import { useState } from 'react';

import { cn } from '@/shared/lib/cn';
import { optimizedImage } from '@/shared/lib/optimized-image';

interface LessonCoverProps {
  /** Nazariyadagi birinchi rasm (API `coverUrl`); null — zaxira muqova. */
  coverUrl: string | null;
  title: string;
  /** Mavzu raqami (1 dan). */
  position: number;
  /** Zaxira muqovadagi belgi (standart — barg). */
  icon?: LucideIcon;
  className?: string;
}

/** `/lesson-img/x.jpg` → kartaga mos kichik nusxa `/lesson-img/thumbs/x.webp` (640×360). */
export function coverThumb(url: string): string {
  const m = /^\/lesson-img\/([^/?#]+)\.(?:jpe?g|png|webp|svg)$/i.exec(url);
  // Tayyor kichik nusxa bo'lmasa (yuklangan rasm) — optimizatordan 640px WebP.
  return m ? `/lesson-img/thumbs/${m[1]}.webp` : optimizedImage(url, 640);
}

/**
 * Mavzu kartasining muqovasi (16:9): nazariyadagi birinchi rasm yoki —
 * rasm bo'lmasa yoki yuklanmasa — yashil gradient, belgi va mavzu raqami.
 */
export function LessonCover({ coverUrl, title, position, icon: Icon = Leaf, className }: LessonCoverProps) {
  // kichik nusxa → asl rasm → zaxira muqova
  const [failed, setFailed] = useState<string[]>([]);
  const label = `${position}-mavzu: ${title}`;
  const src = coverUrl ? [coverThumb(coverUrl), coverUrl].find((u) => !failed.includes(u)) : undefined;

  return (
    <div className={cn('relative aspect-[16/9] w-full overflow-hidden bg-muted', className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          onError={() => setFailed((f) => [...f, src])}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div
          role="img"
          aria-label={label}
          className="relative flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-primary/30 via-primary-soft to-success/20 text-primary"
        >
          <Leaf aria-hidden className="absolute -bottom-6 -right-4 h-28 w-28 rotate-12 text-primary/10" />
          <Icon aria-hidden className="relative h-8 w-8" />
          <span className="relative text-sm font-semibold tracking-wide">{position}-mavzu</span>
        </div>
      )}
    </div>
  );
}
