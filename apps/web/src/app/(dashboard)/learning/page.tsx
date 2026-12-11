'use client';

import { PERMISSION, type LessonDto } from '@eco/shared';
import { GraduationCap, Plus, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';

import { LessonFormDialog } from '@/features/learning/components/lesson-form-dialog';
import type { LessonMaterialDto } from '@/features/learning/api/materials-api';
import { LessonCard } from '@/features/learning/components/lesson-card';
import { useLessons, useRemoveLesson } from '@/features/learning/hooks/use-learning';
import { useMaterials } from '@/features/learning/hooks/use-materials';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { ConfirmDialog } from '@/shared/components/ui/confirm-dialog';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import type { ApiError } from '@/shared/lib/api-client';
import { useAuthStore } from '@/shared/stores/auth-store';

function normalize(s: string) {
  return s
    .toLowerCase()
    .replace(/[‘’ʻʼ`']/g, "'")
    .trim();
}

/** «Darslar» — ekologiya fanining barcha mavzulari bitta ro'yxatda, qidiruv bilan. */
export default function LearningPage() {
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const canRead = hasPermission(PERMISSION.LESSONS_READ);
  const canManage = hasPermission(PERMISSION.LESSONS_MANAGE);
  const [query, setQuery] = useState('');

  const { data: lessons, isLoading } = useLessons(canRead);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LessonDto | null>(null);
  const [removing, setRemoving] = useState<LessonDto | null>(null);
  const removeLesson = useRemoveLesson();
  const { data: materials } = useMaterials(canRead && canManage);
  const materialsByLesson = useMemo(() => {
    const map = new Map<string, LessonMaterialDto[]>();
    for (const m of materials ?? []) map.set(m.lessonId, [...(map.get(m.lessonId) ?? []), m]);
    return map;
  }, [materials]);
  const removeErr = removeLesson.error as ApiError | undefined;

  // O'qituvchiga arxivdagilar ham keladi — bu ro'yxatda faqat faol mavzular.
  const sorted = useMemo(
    () => (lessons ?? []).filter((l) => !l.archivedAt).sort((a, b) => a.orderIndex - b.orderIndex),
    [lessons],
  );
  const q = normalize(query);
  const shown = useMemo(
    () =>
      sorted.filter(
        (l) =>
          !q ||
          normalize(l.titleUz).includes(q) ||
          normalize(l.objectiveUz ?? '').includes(q) ||
          String(l.orderIndex + 1) === q,
      ),
    [sorted, q],
  );

  if (!canRead) {
    return <UnderDevelopment description="Ushbu bo'limni ko'rish uchun ruxsatingiz yo'q." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <GraduationCap className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Darslar</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Har bir mavzu 4 bo‘limdan iborat: nazariya, video, topshiriqlar va test.
            </p>
          </div>
        </div>
        <label className="flex h-11 w-full items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm focus-within:border-primary sm:w-80">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Mavzuni qidirish…"
            aria-label="Mavzuni qidirish"
            className="w-full bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Tozalash"
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </label>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">{sorted.length} ta mavzu</span>
          {canManage ? (
            <Button
              size="sm"
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Mavzu qo‘shish
            </Button>
          ) : null}
        </div>

        {isLoading ? (
          <Card className="p-6 text-center text-sm text-muted-foreground">Yuklanmoqda…</Card>
        ) : shown.length === 0 ? (
          <Card className="p-6 text-center text-sm text-muted-foreground">
            {q ? 'Bunday mavzu topilmadi.' : 'Hozircha mavzular yo‘q.'}
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((lesson) => (
              <LessonCard
                key={lesson.id}
                lesson={lesson}
                materials={canManage ? (materialsByLesson.get(lesson.id) ?? []) : undefined}
                onEdit={
                  canManage
                    ? (l) => {
                        setEditing(l);
                        setDialogOpen(true);
                      }
                    : undefined
                }
                onRemove={canManage ? (l) => setRemoving(l) : undefined}
              />
            ))}
          </div>
        )}
      </section>

      {canManage ? (
        <>
          <LessonFormDialog open={dialogOpen} onOpenChange={setDialogOpen} lesson={editing} />
          <ConfirmDialog
            open={!!removing}
            onOpenChange={(open) => !open && setRemoving(null)}
            title={`"${removing?.titleUz ?? ''}" mavzusini o‘chirasizmi?`}
            description={removeErr?.message ?? 'Mavzu arxivga o‘tkaziladi va talabalarga ko‘rinmay qoladi.'}
            confirmLabel="Ha, o‘chirish"
            loading={removeLesson.isPending}
            onConfirm={() => {
              if (!removing) return;
              removeLesson.mutate(removing.id, { onSuccess: () => setRemoving(null) });
            }}
          />
        </>
      ) : null}
    </div>
  );
}
