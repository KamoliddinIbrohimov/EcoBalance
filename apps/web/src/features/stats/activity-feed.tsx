'use client';

import type { StudentActivityDto, StudentActivityType } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import { Activity, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Card } from '@/shared/components/ui/card';
import { apiClient } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';

import { ACTIVITY_KIND, activityWhen } from './activity-kinds';
import { StudentStatsButton } from './student-stats-dialog';

const FILTERS: Array<{ key: StudentActivityType | 'all'; label: string }> = [
  { key: 'all', label: 'Hammasi' },
  { key: 'assignment', label: 'Topshiriqlar' },
  { key: 'quiz', label: 'Testlar' },
  { key: 'lesson', label: 'Mavzular' },
  { key: 'login', label: 'Kirishlar' },
];

/** «Kim kirib, nima bajaryapti»: hozir onlayn talabalar va so'nggi 7 kunlik faollik (har daqiqada yangilanadi). */
export function ActivityFeed() {
  const [filter, setFilter] = useState<StudentActivityType | 'all'>('all');
  const { data, isLoading } = useQuery({
    queryKey: ['stats', 'activity'],
    queryFn: async () =>
      (await apiClient.get<{ data: StudentActivityDto }>('/stats/activity', { params: { days: 7, limit: 60 } })).data.data,
    refetchInterval: 60_000,
  });
  const items = (data?.items ?? []).filter((i) => filter === 'all' || i.type === filter);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
      <Card className="order-2 min-w-0 p-5 lg:order-1">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
            <Activity className="h-4 w-4" /> So‘nggi faollik
          </h2>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                  filter === f.key ? 'bg-primary text-primary-foreground' : 'bg-secondary/60 text-muted-foreground hover:text-foreground',
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">So‘nggi 7 kunda faollik yo‘q.</p>
        ) : (
          <ul className="eco-scroll max-h-[480px] divide-y divide-border/60 overflow-y-auto overflow-x-hidden pr-1">
            {items.map((i, idx) => {
              const k = ACTIVITY_KIND[i.type];
              const Icon = k.icon;
              return (
                <li key={`${i.type}-${i.at}-${idx}`} className="flex items-start gap-3 py-2.5">
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full', k.tone)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <StudentStatsButton
                      student={{ id: i.student.id, name: i.student.fullName, subtitle: i.student.group }}
                      className="font-semibold"
                    />{' '}
                    <span className="text-muted-foreground">{k.label}</span>
                    {i.title ? (
                      i.href ? (
                        <Link href={i.href} className="block truncate text-foreground hover:text-primary hover:underline">
                          {i.title}
                        </Link>
                      ) : (
                        <span className="block truncate text-foreground">{i.title}</span>
                      )
                    ) : null}
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {activityWhen(i.at)}
                      {i.student.group ? ` · ${i.student.group}` : ''}
                      {i.detail ? ` · ${i.detail}` : ''}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="order-1 h-fit min-w-0 p-5 lg:order-2">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-primary">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" />
          </span>
          Hozir onlayn{data ? ` · ${data.online.length}` : ''}
        </h2>
        {!data ? null : data.online.length === 0 ? (
          <p className="text-sm text-muted-foreground">Hozir hech kim onlayn emas.</p>
        ) : (
          <ul className="space-y-2">
            {data.online.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-2 text-sm">
                <StudentStatsButton student={{ id: o.id, name: o.fullName, subtitle: o.group }} className="min-w-0" />
                <span className="shrink-0 text-xs text-muted-foreground">{o.group ?? 'guruhsiz'}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
