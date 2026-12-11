'use client';

import { useQuery } from '@tanstack/react-query';
import { BarChart3, Loader2 } from 'lucide-react';

import { Card } from '@/shared/components/ui/card';

import { agentApi } from './api';

const nf = new Intl.NumberFormat('uz-UZ');
const fmt = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} mln` : n >= 10_000 ? `${(n / 1000).toFixed(1)} ming` : nf.format(n));

const PERIODS = [
  { key: 'today', label: 'Bugun' },
  { key: 'week', label: '7 kun' },
  { key: 'month', label: '30 kun' },
  { key: 'all', label: 'Jami' },
] as const;

const KIND: Record<string, string> = { ASSISTANT: 'Talabalar va savol-javob', AGENT: 'O‘qituvchi (amallar bilan)' };
const ROLE: Record<string, string> = { STUDENT: 'Talabalar', STAFF: 'O‘qituvchilar' };

/** AI token sarfi: davrlar, 14 kunlik grafik, turlar va eng faol foydalanuvchilar. */
export function UsagePanel() {
  const { data, isLoading } = useQuery({ queryKey: ['agent', 'usage'], queryFn: agentApi.usage, refetchInterval: 60_000 });

  if (isLoading || !data) {
    return (
      <Card className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Statistika yuklanmoqda…
      </Card>
    );
  }
  const max = Math.max(1, ...data.days.map((d) => d.tokens));
  const share = (rows: Array<{ tokens: number }>) => Math.max(1, rows.reduce((s, r) => s + r.tokens, 0));

  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-center gap-2">
        <BarChart3 className="h-4 w-4 text-primary" />
        <h2 className="font-semibold">Token sarfi</h2>
        <span className="text-xs text-muted-foreground">
          {data.scope === 'platform' ? 'butun platforma' : 'siz va guruhlaringiz talabalari'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {PERIODS.map((p) => (
          <div key={p.key} className="rounded-xl bg-secondary/50 p-3">
            <div className="text-xs text-muted-foreground">{p.label}</div>
            <div className="text-lg font-bold tabular-nums">{fmt(data.totals[p.key].tokens)}</div>
            <div className="text-[11px] text-muted-foreground">{nf.format(data.totals[p.key].requests)} ta so‘rov</div>
          </div>
        ))}
      </div>

      <div>
        <div className="mb-1 text-xs text-muted-foreground">Oxirgi 14 kun (token)</div>
        <div className="flex h-28 items-end gap-1" role="img" aria-label="Kunlik token sarfi">
          {data.days.map((d) => (
            <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className="rounded-t bg-primary/80 transition-colors group-hover:bg-primary"
                style={{ height: `${Math.max(d.tokens ? 4 : 1, (d.tokens / max) * 100)}%`, opacity: d.tokens ? 1 : 0.25 }}
              />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-1.5 py-0.5 text-[10px] text-background group-hover:block">
                {d.date.slice(5).split('-').reverse().join('.')}: {nf.format(d.tokens)} token, {d.requests} so‘rov
              </div>
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-muted-foreground">
          <span>{data.days[0]?.date.slice(5).split('-').reverse().join('.')}</span>
          <span>bugun</span>
        </div>
      </div>

      {[
        { title: 'Turi bo‘yicha (30 kun)', rows: data.byKind.map((r) => ({ label: KIND[r.kind] ?? r.kind, ...r })) },
        { title: 'Kim ishlatgan (30 kun)', rows: data.byRole.map((r) => ({ label: ROLE[r.role] ?? r.role, ...r })) },
      ].map((block) => (
        <div key={block.title} className="space-y-1.5">
          <div className="text-xs text-muted-foreground">{block.title}</div>
          {block.rows.length ? (
            block.rows.map((r) => (
              <div key={r.label} className="text-sm">
                <div className="flex justify-between">
                  <span>{r.label}</span>
                  <span className="tabular-nums text-muted-foreground">{fmt(r.tokens)}</span>
                </div>
                <div className="mt-0.5 h-1.5 rounded bg-secondary">
                  <div className="h-full rounded bg-primary" style={{ width: `${(r.tokens / share(block.rows)) * 100}%` }} />
                </div>
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">Hali ma’lumot yo‘q.</p>
          )}
        </div>
      ))}

      {data.topUsers.length ? (
        <div className="space-y-1">
          <div className="text-xs text-muted-foreground">Eng ko‘p ishlatganlar (30 kun)</div>
          <ul className="space-y-0.5 text-sm">
            {data.topUsers.slice(0, 6).map((u) => (
              <li key={u.id} className="flex justify-between gap-2">
                <span className="truncate">{u.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {fmt(u.tokens)} · {u.requests} so‘rov
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
