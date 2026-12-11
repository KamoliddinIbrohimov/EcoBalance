'use client';

import { ArrowRight, FileText, GraduationCap, PlayCircle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';

import { useLessons } from '@/features/learning/hooks/use-learning';
import { useMaterials } from '@/features/learning/hooks/use-materials';
import { Card } from '@/shared/components/ui/card';
import { cn } from '@/shared/lib/cn';
import { EDUCATION_STATS, type EducationStat } from '../data/mock';

const ICON_BY_KEY: Record<EducationStat['icon'], LucideIcon> = {
  videos:    PlayCircle,
  lessons:   GraduationCap,
  materials: FileText,
};

const CAPTIONS: Record<string, string> = {
  videosCaption:    'Mavzular bo‘yicha video darsliklar',
  lessonsCaption:   'Ekologiya fani mavzulari',
  materialsCaption: 'Yuklab olish uchun docx metodichkalar',
  videosCta:        'Videolarni ko‘rish',
  lessonsCta:       "Darslarga o'tish",
  materialsCta:     "Materiallarni ko'rish",
};

const TITLES: Record<EducationStat['key'], string> = {
  videos:    'Video darslar',
  lessons:   'Mavzular',
  materials: 'Metodik materiallar',
};

const TONE_MAP = {
  primary: 'bg-primary-soft text-primary',
  blue:    'bg-info-soft text-info',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-primary-soft text-primary',
};

export function EducationCards() {
  const { data: lessons } = useLessons();
  const { data: materials } = useMaterials();

  // Real DB'dan kelgan qiymatlar. Backend ma'lumot bermasa mock qiymatlar fallback bo'ladi.
  const liveValues = useMemo(() => {
    const live = lessons?.filter((l) => !l.archivedAt);
    const videos = materials?.filter((m) => m.mimeType.startsWith('video/')).length;
    const map: Record<EducationStat['key'], string | null> = {
      lessons: live ? `${live.length} mavzu` : null,
      videos: videos !== undefined ? `${videos} video` : null,
      materials: materials && videos !== undefined ? `${materials.length - videos} fayl` : null,
    };
    return map;
  }, [lessons, materials]);

  return (
    <section>
      <h2 className="mb-3 text-base font-semibold text-foreground">Ta&apos;lim jarayoni</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {EDUCATION_STATS.map((s) => {
          const Icon = ICON_BY_KEY[s.icon];
          const value = liveValues[s.key] ?? s.value;
          return (
            <Card key={s.key} className="p-5">
              <div className="flex items-start gap-3">
                <div className={cn('flex h-12 w-12 items-center justify-center rounded-full', TONE_MAP[s.tone])}>
                  <Icon className="h-5 w-5" strokeWidth={2.25} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-foreground">{TITLES[s.key]}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{CAPTIONS[s.captionKey]}</div>
                </div>
              </div>
              <div className="mt-4 text-2xl font-bold text-foreground">{value}</div>
              <Link
                href={s.href}
                className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary transition-colors hover:underline"
              >
                {CAPTIONS[s.ctaKey]}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
