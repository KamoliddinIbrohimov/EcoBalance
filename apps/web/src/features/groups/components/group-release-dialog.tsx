'use client';

import type { GroupWithTeacherDto } from '@eco/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Loader2, Lock, Trash2, Unlock } from 'lucide-react';
import { useState } from 'react';

import { groupsApi } from '@/features/groups/api/groups-api';
import { useLessons } from '@/features/learning/hooks/use-learning';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { Input } from '@/shared/components/ui/input';
import { ApiError } from '@/shared/lib/api-client';
import { formatDateTime } from '@/shared/lib/format-date';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: GroupWithTeacherDto;
}

export function GroupReleaseDialog({ open, onOpenChange, group }: Props) {
  const qc = useQueryClient();
  const [targetId, setTargetId] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [status, setStatus] = useState<'LOCKED' | 'SCHEDULED' | 'OPEN'>('OPEN');

  // Mavzular barcha guruhlarga umumiy.
  const { data: lessons } = useLessons(open);

  const { data: releases } = useQuery({
    queryKey: ['groups', group.id, 'releases'],
    queryFn: () => groupsApi.listReleases(group.id),
    enabled: open,
  });

  const upsertMut = useMutation({
    mutationFn: () =>
      groupsApi.upsertRelease(group.id, {
        lessonId: targetId,
        opensAt: opensAt ? new Date(opensAt).toISOString() : null,
        status,
      }),
    onSuccess: () => {
      setTargetId('');
      setOpensAt('');
      qc.invalidateQueries({ queryKey: ['groups', group.id, 'releases'] });
    },
  });

  const removeMut = useMutation({
    mutationFn: (id: string) => groupsApi.removeRelease(group.id, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups', group.id, 'releases'] }),
  });

  const err =
    upsertMut.error instanceof ApiError
      ? upsertMut.error.problem.title ?? 'Xatolik'
      : removeMut.error instanceof ApiError
        ? removeMut.error.problem.title ?? 'Xatolik'
        : null;

  const allLessons = (lessons ?? [])
    .filter((l) => !l.archivedAt)
    .map((l) => ({ id: l.id, label: `${l.orderIndex + 1}-mavzu: ${l.titleUz}` }));

  const statusBadge = (s: 'LOCKED' | 'SCHEDULED' | 'OPEN') => {
    const map: Record<typeof s, { label: string; variant: 'default' | 'secondary' | 'outline' }> = {
      OPEN: { label: 'Ochiq', variant: 'default' },
      SCHEDULED: { label: 'Rejalashtirilgan', variant: 'secondary' },
      LOCKED: { label: 'Yopiq', variant: 'outline' },
    };
    return <Badge variant={map[s].variant}>{map[s].label}</Badge>;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Ochilish rejasi — {group.nameUz}</DialogTitle>
        </DialogHeader>

        {err ? (
          <Alert variant="destructive">
            <AlertDescription>{err}</AlertDescription>
          </Alert>
        ) : null}

        <div className="space-y-4">
          <div className="rounded-lg border border-border/60 bg-secondary/30 p-3">
            <div className="grid grid-cols-5 gap-2">
              <select
                className="col-span-3 rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                <option value="">— mavzuni tanlang —</option>
                {allLessons.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              <Input
                type="datetime-local"
                value={opensAt}
                onChange={(e) => setOpensAt(e.target.value)}
                placeholder="opensAt"
              />
              <select
                className="rounded-md border border-border bg-background px-3 py-2 text-sm"
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
              >
                <option value="OPEN">Ochiq</option>
                <option value="SCHEDULED">Rejalashtirilgan</option>
                <option value="LOCKED">Yopiq</option>
              </select>
            </div>
            <Button
              className="mt-2"
              onClick={() => upsertMut.mutate()}
              disabled={!targetId || upsertMut.isPending}
            >
              {upsertMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Saqlash
            </Button>
          </div>

          <div className="rounded-lg border border-border/60">
            {!releases || releases.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                Reja yo‘q — mavzular odatda ochiq
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {releases.map((r) => {
                  const label = allLessons.find((l) => l.id === r.lessonId)?.label ?? '— mavzu —';
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-2 p-3">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm text-foreground">{label}</div>
                        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                          {r.opensAt ? (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatDateTime(new Date(r.opensAt))}
                            </span>
                          ) : (
                            <span>sana belgilanmagan</span>
                          )}
                          {statusBadge(r.status)}
                          {r.status === 'OPEN' ? (
                            <Unlock className="h-3 w-3 text-primary" />
                          ) : (
                            <Lock className="h-3 w-3 text-muted-foreground" />
                          )}
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={removeMut.isPending}
                        onClick={() => removeMut.mutate(r.id)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
