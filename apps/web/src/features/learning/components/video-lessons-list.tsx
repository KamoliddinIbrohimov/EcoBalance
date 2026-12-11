'use client';

import { PlayCircle } from 'lucide-react';
import Link from 'next/link';

import { useLessons } from '@/features/learning/hooks/use-learning';
import { useMaterials } from '@/features/learning/hooks/use-materials';
import { formatFileSize } from '@/features/learning/lib/file-upload';
import { Card } from '@/shared/components/ui/card';

/** Foydalanuvchiga ochiq mavzulardagi barcha video darsliklar — har biri mavzu sahifasiga olib boradi. */
export function VideoLessonsList({ limit }: { limit?: number }) {
  const { data: lessons, isLoading: lessonsLoading } = useLessons();
  const { data: materials, isLoading: materialsLoading } = useMaterials();

  const byId = new Map((lessons ?? []).filter((l) => !l.archivedAt).map((l) => [l.id, l]));
  const items = (materials ?? [])
    .filter((m) => m.mimeType.startsWith('video/'))
    .flatMap((video) => {
      const lesson = byId.get(video.lessonId);
      return lesson ? [{ lesson, video }] : [];
    })
    .sort((a, b) => a.lesson.orderIndex - b.lesson.orderIndex);
  const visible = limit ? items.slice(0, limit) : items;

  if (lessonsLoading || materialsLoading) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">Yuklanmoqda…</Card>;
  }
  if (visible.length === 0) {
    return (
      <Card className="p-8 text-center text-sm text-muted-foreground">
        Hozircha ochiq video darslik yo‘q. O‘qituvchi mavzuga video qo‘shgach, shu yerda paydo bo‘ladi.
      </Card>
    );
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {visible.map(({ lesson, video }) => (
        <li key={video.id}>
          <Link
            href={`/learning/${lesson.id}`}
            className="group flex h-full items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary/60 hover:bg-primary/5"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <PlayCircle className="h-6 w-6" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">{lesson.orderIndex + 1}-mavzu</span>
              <span className="mt-0.5 line-clamp-2 block text-sm font-medium text-foreground">{lesson.titleUz}</span>
              <span className="mt-1 block text-xs text-muted-foreground">Video · {formatFileSize(video.sizeBytes)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
