'use client';

import type { StudentActivityDto, StudentStatsDto } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Loader2, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import { Button } from '@/shared/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';
import { apiClient } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';
import { formatDuration } from '@/shared/lib/format-date';

import { ACTIVITY_KIND, activityWhen } from './activity-kinds';

/** Overview javobida DTO'dan tashqari maydonlar ham bor. */
type Overview = StudentStatsDto & { totalStudyTimeSec: number; overdueAssignments: number; risks: string[] };

export interface StatsStudent {
  id: string;
  name: string;
  /** Ism ostidagi qator: guruh yoki login. */
  subtitle?: string | null;
}

const RISK_LABEL: Record<string, string> = {
  inactive_7d: '7 kundan beri faol emas',
  low_avg_score: 'O‘rtacha bali 50% dan past',
  overdue_2plus: '2+ topshiriq muddati o‘tgan',
};

/**
 * Talaba nomi — bosilsa statistikasi popup oynada ochiladi (faqat o'qituvchi ro'yxatlarida ishlatiladi).
 * `children` berilmasa ism yoziladi.
 */
export function StudentStatsButton({
  student,
  children,
  className,
  onOpenChange,
}: {
  student: StatsStudent;
  children?: ReactNode;
  className?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const change = (v: boolean) => {
    setOpen(v);
    onOpenChange?.(v);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => change(true)}
        title="Statistikasini ko‘rish"
        className={cn(
          'max-w-full truncate text-left font-medium text-foreground underline-offset-4 hover:text-primary hover:underline',
          className,
        )}
      >
        {children ?? student.name}
      </button>
      {open ? <StudentStatsDialog student={student} open={open} onOpenChange={change} /> : null}
    </>
  );
}

export function StudentStatsDialog({
  student,
  open,
  onOpenChange,
}: {
  student: StatsStudent;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const overview = useQuery({
    queryKey: ['stats', 'student', student.id, 'overview'],
    queryFn: async () => (await apiClient.get<{ data: Overview }>(`/stats/students/${student.id}/overview`)).data.data,
  });
  const activity = useQuery({
    queryKey: ['stats', 'activity', 'student', student.id],
    queryFn: async () =>
      (
        await apiClient.get<{ data: StudentActivityDto }>('/stats/activity', {
          params: { studentId: student.id, days: 30, limit: 12 },
        })
      ).data.data,
  });
  const o = overview.data;
  const online = activity.data?.online.some((x) => x.id === student.id);
  const group = activity.data?.items[0]?.student.group ?? activity.data?.online[0]?.group;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-lg grid-cols-[minmax(0,1fr)] overflow-x-hidden p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {student.name}
            {online ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-medium text-primary">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" /> onlayn
              </span>
            ) : null}
          </DialogTitle>
          <DialogDescription>{student.subtitle ?? group ?? 'Talaba statistikasi'}</DialogDescription>
        </DialogHeader>

        {overview.isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : overview.isError || !o ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Statistikani olib bo‘lmadi.</p>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="mb-1 flex items-baseline justify-between text-sm">
                <span className="text-muted-foreground">Mavzular</span>
                <span className="font-semibold text-foreground">
                  {o.lessonsCompleted}/{o.lessonsTotal} · {o.progressPercent}%
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${o.progressPercent}%` }} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Cell label="Testlar" value={`${o.quizzesPassed}/${o.quizzesTaken}`} hint="o‘tdi / yechdi" />
              <Cell label="Test bali" value={o.quizzesAverageScore === null ? '—' : `${o.quizzesAverageScore}%`} />
              <Cell
                label="Topshiriqlar"
                value={String(o.assignmentsSubmitted)}
                hint={o.assignmentsAverageScore === null ? 'baholanmagan' : `o‘rt. ${o.assignmentsAverageScore}%`}
              />
              <Cell label="O‘qish vaqti" value={formatDuration(o.totalStudyTimeSec)} />
            </div>

            {o.overdueAssignments > 0 || o.risks.length > 0 ? (
              <div className="space-y-1 rounded-lg bg-warning-soft p-3 text-sm text-warning">
                {o.risks.map((r) => (
                  <div key={r} className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> {RISK_LABEL[r] ?? r}
                  </div>
                ))}
                {o.overdueAssignments > 0 && !o.risks.includes('overdue_2plus') ? (
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" /> Muddati o‘tgan topshiriq: {o.overdueAssignments}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                So‘nggi faollik
                {o.lastActivityAt ? <span className="ml-1 normal-case tracking-normal">· oxirgisi {activityWhen(o.lastActivityAt)}</span> : null}
              </h3>
              {activity.isLoading ? (
                <Loader2 className="mx-auto my-3 h-4 w-4 animate-spin text-muted-foreground" />
              ) : !activity.data?.items.length ? (
                <p className="py-2 text-sm text-muted-foreground">So‘nggi 30 kunda faollik yo‘q.</p>
              ) : (
                <ul className="divide-y divide-border/60">
                  {activity.data.items.map((i, idx) => {
                    const k = ACTIVITY_KIND[i.type];
                    const Icon = k.icon;
                    return (
                      <li key={`${i.type}-${i.at}-${idx}`} className="flex items-start gap-2.5 py-2 text-sm">
                        <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', k.tone)}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="text-foreground">{k.label[0]!.toUpperCase() + k.label.slice(1)}</span>
                          {i.title ? <span className="block truncate text-muted-foreground">{i.title}</span> : null}
                        </span>
                        <span className="shrink-0 text-right text-xs text-muted-foreground">
                          {activityWhen(i.at)}
                          {i.detail ? <span className="block">{i.detail}</span> : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-border/60 pt-3">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/chat?student=${student.id}`} onClick={() => onOpenChange(false)}>
              <MessageCircle className="h-4 w-4" /> Xabar yozish
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href={`/stats/students/${student.id}`} onClick={() => onOpenChange(false)}>
              To‘liq karta <ChevronRight className="h-4 w-4" />
            </Link>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Cell({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg bg-secondary/50 px-2 py-2 text-center">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-sm font-semibold text-foreground">{value}</div>
      {hint ? <div className="text-[10px] text-muted-foreground">{hint}</div> : null}
    </div>
  );
}
