'use client';

import type { GradebookDto, GradeCellDto } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BookOpenCheck, Download, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';

import { StudentStatsButton } from '@/features/stats/student-stats-dialog';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { apiClient } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';
import { downloadXlsx } from '@/shared/lib/xlsx-export';

const MARK_TONE: Record<number, string> = {
  5: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  4: 'bg-sky-500/15 text-sky-700 dark:text-sky-400',
  3: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  2: 'bg-red-500/15 text-red-700 dark:text-red-400',
};

const toneOf = (p: number | null) => (p === null ? '' : MARK_TONE[p >= 86 ? 5 : p >= 71 ? 4 : p >= 56 ? 3 : 2]);

function cellHint(c: GradeCellDto) {
  const parts: string[] = [];
  if (c.tasksTotal) parts.push(`Topshiriqlar: ${c.tasksSubmitted}/${c.tasksTotal} yuborilgan, ${c.tasksGraded} baholangan${c.taskPercent !== null ? ` (${c.taskPercent}%)` : ''}`);
  parts.push(`Test: ${c.quizPercent !== null ? `${c.quizPercent}%` : 'yechilmagan'}`);
  return parts.join('\n');
}

/** Baholar jurnali: guruh talabalari × mavzular — mavzu bahosi (%), o'rtacha va 5 ballik baho; Excel'ga yuklab olish. */
export default function GradebookPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? '';
  const [exporting, setExporting] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ['stats', 'gradebook', id],
    queryFn: async () => (await apiClient.get<{ data: GradebookDto }>(`/stats/groups/${id}/gradebook`)).data.data,
    enabled: !!id,
  });

  const exportXlsx = async () => {
    if (!data) return;
    setExporting(true);
    try {
      const header = [
        'Talaba',
        ...data.lessons.map((l) => `${l.orderIndex + 1}-mavzu`),
        'O‘rtacha (%)',
        'Baho (5 ballik)',
        'Tekshirilmagan topshiriq',
      ];
      const rows = data.students.map((s) => [
        s.fullName,
        ...data.lessons.map((l) => {
          const c = s.cells[l.id];
          return c?.percent === null || c?.percent === undefined ? '' : String(c.percent);
        }),
        s.averagePercent === null ? '' : String(s.averagePercent),
        s.mark === null ? '' : String(s.mark),
        String(s.pendingTasks),
      ]);
      const legend = data.lessons.map((l) => [`${l.orderIndex + 1}-mavzu`, l.title]);
      await downloadXlsx(
        `Baholar jurnali — ${data.groupName}.xlsx`,
        header,
        [...rows, [], ['Mavzular:'], ...legend],
        'Baholar',
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
            <BookOpenCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Baholar jurnali</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {data ? `${data.groupName} · ${data.students.length} talaba · ${data.lessons.length} mavzu` : 'Mavzular bo‘yicha baholar'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={`/stats/groups/${id}`}>
              <ArrowLeft className="h-4 w-4" /> Talabalar jadvali
            </Link>
          </Button>
          <Button size="sm" onClick={() => void exportXlsx()} disabled={!data?.students.length || exporting}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Excel’ga yuklab olish
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Card className="flex justify-center p-10">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </Card>
      ) : isError || !data ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">Jurnalni olib bo‘lmadi.</Card>
      ) : data.students.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">Guruhda talabalar yo‘q.</Card>
      ) : data.lessons.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">Hali topshirig‘i yoki testi bor mavzu yo‘q.</Card>
      ) : (
        <>
          <Card className="overflow-hidden p-0">
            <div className="eco-scroll overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border/60 bg-secondary/40">
                    <th className="sticky left-0 z-10 min-w-[170px] bg-secondary px-3 py-2 text-left font-semibold text-foreground">
                      Talaba
                    </th>
                    {data.lessons.map((l) => (
                      <th key={l.id} className="min-w-[64px] px-2 py-2 text-center font-semibold text-foreground" title={l.title}>
                        <Link href={`/learning/${l.id}`} className="hover:text-primary hover:underline">
                          {l.orderIndex + 1}
                        </Link>
                      </th>
                    ))}
                    <th className="min-w-[80px] px-2 py-2 text-center font-semibold text-foreground">O‘rtacha</th>
                    <th className="min-w-[60px] px-3 py-2 text-center font-semibold text-foreground">Baho</th>
                  </tr>
                </thead>
                <tbody>
                  {data.students.map((s) => (
                    <tr key={s.id} className="border-b border-border/40 last:border-0">
                      <td className="sticky left-0 z-10 bg-card px-3 py-2">
                        <StudentStatsButton student={{ id: s.id, name: s.fullName, subtitle: s.email }} className="block max-w-[200px]" />
                        {s.pendingTasks ? (
                          <Link href="/assignments" className="text-[11px] text-warning hover:underline">
                            {s.pendingTasks} ta tekshirilmagan
                          </Link>
                        ) : null}
                      </td>
                      {data.lessons.map((l) => {
                        const c = s.cells[l.id];
                        return (
                          <td key={l.id} className="px-1 py-1.5 text-center" title={c ? `${l.orderIndex + 1}-mavzu · ${l.title}\n${cellHint(c)}` : undefined}>
                            {c && c.percent !== null ? (
                              <span className={cn('inline-block min-w-[42px] rounded-md px-1.5 py-1 text-xs font-semibold', toneOf(c.percent))}>
                                {c.percent}%
                              </span>
                            ) : c && c.tasksSubmitted > 0 ? (
                              <span className="text-[11px] text-muted-foreground" title="Yuborilgan, hali baholanmagan">
                                kutilmoqda
                              </span>
                            ) : (
                              <span className="text-muted-foreground/50">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-2 py-1.5 text-center font-semibold text-foreground">
                        {s.averagePercent === null ? '—' : `${s.averagePercent}%`}
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        {s.mark === null ? (
                          <span className="text-muted-foreground/50">—</span>
                        ) : (
                          <span className={cn('inline-flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold', MARK_TONE[s.mark])}>
                            {s.mark}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <p className="text-xs text-muted-foreground">
            Mavzu bahosi — shu mavzudagi baholangan topshiriqlar o‘rtacha foizi va test natijasining o‘rtachasi. Baho: 86%+ — 5,
            71%+ — 4, 56%+ — 3, undan past — 2. Katak ustiga olib borsangiz tafsiloti ko‘rinadi; mavzu raqami — mavzuga havola.
          </p>
        </>
      )}
    </div>
  );
}
