'use client';

import { PERMISSION } from '@eco/shared';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';

import { LessonCompleteButton } from '@/features/learning/components/lesson-complete-button';
import { LessonSections } from '@/features/learning/components/lesson-sections';
import { useLesson } from '@/features/learning/hooks/use-learning';
import { Badge } from '@/shared/components/ui/badge';
import { Card } from '@/shared/components/ui/card';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import { useAuthStore } from '@/shared/stores/auth-store';

/** Mavzu sahifasi (/learning/<lessonId>) — raqam umumiy tartibdan: orderIndex + 1. */
export function LessonDetail({ lessonId }: { lessonId: string }) {
  const t = useTranslations('learning');
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead = hasPermission(PERMISSION.LESSONS_READ);

  const { data: lesson, isLoading } = useLesson(canRead ? lessonId : undefined);

  if (!canRead) {
    return <UnderDevelopment description="Ushbu bo'limni ko'rish uchun ruxsatingiz yo'q." />;
  }

  if (isLoading) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">{t('loading')}</Card>;
  }

  if (!lesson) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">{t('lessonNotFound')}</Card>;
  }

  return (
    <div className="max-w-4xl space-y-6">
      <Link
        href="/learning"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Darslar
      </Link>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">{t('lessonNumber', { n: lesson.orderIndex + 1 })}</span>
          {!lesson.isPublished ? <Badge variant="secondary">Yashirin</Badge> : null}
          {lesson.archivedAt ? <Badge variant="secondary">Arxivda</Badge> : null}
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">{lesson.titleUz}</h1>
      </div>

      <LessonSections lesson={lesson} />

      <LessonCompleteButton lessonId={lesson.id} />
    </div>
  );
}
