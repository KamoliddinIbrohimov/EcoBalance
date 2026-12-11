'use client';

import { PlayCircle } from 'lucide-react';
import type { ReactNode } from 'react';

import { MaterialVideo } from '@/features/learning/components/material-video';
import { useMaterials } from '@/features/learning/hooks/use-materials';
import { Card } from '@/shared/components/ui/card';

/** Mavzuga biriktirilgan video materiallar (mavzu sahifasining «Video» bo'limi). */
export function LessonVideos({
  lessonId,
  empty = null,
}: {
  lessonId: string;
  /** Video bo'lmaganda ko'rsatiladigan blok. */
  empty?: ReactNode;
}) {
  const { data } = useMaterials();
  const videos = (data ?? []).filter((m) => m.lessonId === lessonId && m.mimeType.startsWith('video/'));
  if (videos.length === 0) return <>{empty}</>;

  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
        <PlayCircle className="h-4 w-4" />
        Video darslik
      </h2>
      <div className="mt-3 space-y-3">
        {videos.map((m) => (
          <MaterialVideo key={m.id} material={m} />
        ))}
      </div>
    </Card>
  );
}
