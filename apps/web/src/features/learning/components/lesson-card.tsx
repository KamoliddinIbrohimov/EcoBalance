'use client';

import type { LessonDto } from '@eco/shared';
import { FileText, Image as ImageIcon, Pencil, PlayCircle, Trash2 } from 'lucide-react';
import Link from 'next/link';

import type { LessonMaterialDto } from '@/features/learning/api/materials-api';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';

import { LessonCover } from './lesson-cover';

/** Nazariya matnidagi rasmlar soni (markdown `![..](..)` yoki HTML `<img>`). */
function countImages(theory: string | null): number {
  if (!theory) return 0;
  return theory.match(/!\[[^\]]*\]\([^)]+\)|<img\b/gi)?.length ?? 0;
}

interface LessonCardProps {
  lesson: LessonDto;
  /** O'qituvchi uchun: mavzu materiallari (video/fayl soni nishonlari). */
  materials?: LessonMaterialDto[];
  onEdit?: (lesson: LessonDto) => void;
  onRemove?: (lesson: LessonDto) => void;
}

/**
 * Mavzu kartasi: muqova (nazariyadagi birinchi rasm yoki yashil zaxira), raqam va nom.
 * O'qituvchiga — tahrirlash/o'chirish tugmalari va holat nishonlari; talabaga — maqsad matni.
 */
export function LessonCard({ lesson, materials, onEdit, onRemove }: LessonCardProps) {
  const position = lesson.orderIndex + 1;
  const href = `/learning/${lesson.id}`;
  const teacher = !!onEdit || !!onRemove;
  const videos = materials?.filter((m) => m.mimeType.startsWith('video/')).length ?? 0;
  const files = (materials?.length ?? 0) - videos;
  const images = countImages(lesson.theoryUz);

  return (
    <Card className="group flex flex-col overflow-hidden transition-colors hover:border-primary/60">
      <Link href={href} tabIndex={-1} aria-hidden className="block">
        <LessonCover coverUrl={lesson.coverUrl} title={lesson.titleUz} position={position} />
      </Link>

      <div className="flex flex-1 flex-col gap-2.5 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
            {position}-mavzu
          </span>
          {teacher ? (
            <div className="-mr-1 -mt-1 flex shrink-0 gap-1">
              {onEdit ? (
                <Button variant="ghost" size="icon" title="Tahrirlash" onClick={() => onEdit(lesson)}>
                  <Pencil className="h-4 w-4" />
                </Button>
              ) : null}
              {onRemove ? (
                <Button
                  variant="ghost"
                  size="icon"
                  title="O‘chirish"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => onRemove(lesson)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <Link
          href={href}
          className="line-clamp-2 text-base font-semibold leading-snug text-foreground hover:text-primary"
        >
          {lesson.titleUz}
        </Link>

        {!teacher && lesson.objectiveUz ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{lesson.objectiveUz}</p>
        ) : null}

        {teacher ? (
          <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
            <Badge variant={lesson.isPublished ? 'success' : 'secondary'}>
              {lesson.isPublished ? 'Nashr etilgan' : 'Yashirin'}
            </Badge>
            {materials ? (
              <>
                <Badge variant={videos > 0 ? 'default' : 'secondary'} className="gap-1">
                  <PlayCircle className="h-3 w-3" />
                  {videos} video
                </Badge>
                <Badge variant="secondary" className="gap-1">
                  <FileText className="h-3 w-3" />
                  {files} material
                </Badge>
              </>
            ) : null}
            <Badge variant="secondary" className="gap-1">
              <ImageIcon className="h-3 w-3" />
              {images} rasm
            </Badge>
          </div>
        ) : null}
      </div>
    </Card>
  );
}
