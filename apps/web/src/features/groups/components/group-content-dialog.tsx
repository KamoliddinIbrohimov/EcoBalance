'use client';

import type { GroupWithTeacherDto, QuizSummaryDto } from '@eco/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Trash2 } from 'lucide-react';
import { useState } from 'react';

import { groupsApi } from '@/features/groups/api/groups-api';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { ApiError, apiClient } from '@/shared/lib/api-client';
import { formatDateTime } from '@/shared/lib/format-date';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  group: GroupWithTeacherDto;
}

interface Paginated<T> {
  data: T[];
  meta: { total: number };
}

export function GroupContentDialog({ open, onOpenChange, group }: Props) {
  const qc = useQueryClient();
  const [quizId, setQuizId] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [maxAttempts, setMaxAttempts] = useState('');
  const [timeLimit, setTimeLimit] = useState('');

  const { data: boundQuizzes } = useQuery({
    queryKey: ['groups', group.id, 'quizzes'],
    queryFn: () => groupsApi.quizBindings(group.id),
    enabled: open,
  });
  // Diqqat: API perPage limiti 100. 100+ test bo'lsa keyinroq
  // qidiruv-asosli combobox kerak bo'ladi.
  const { data: allQuizzes, error: quizzesError } = useQuery({
    queryKey: ['quizzes', 'all'],
    queryFn: async () => {
      const res = await apiClient.get<Paginated<QuizSummaryDto>>('/quizzes', {
        params: { perPage: 100 },
      });
      return res.data.data;
    },
    enabled: open,
  });

  const bindQuizMut = useMutation({
    mutationFn: () =>
      groupsApi.bindQuiz(group.id, quizId, {
        opensAt: opensAt ? new Date(opensAt).toISOString() : null,
        closesAt: closesAt ? new Date(closesAt).toISOString() : null,
        maxAttempts: maxAttempts ? Number(maxAttempts) : null,
        timeLimitMinutes: timeLimit ? Number(timeLimit) : null,
      }),
    onSuccess: () => {
      setQuizId('');
      setOpensAt('');
      setClosesAt('');
      setMaxAttempts('');
      setTimeLimit('');
      qc.invalidateQueries({ queryKey: ['groups', group.id, 'quizzes'] });
    },
  });
  const unbindQuizMut = useMutation({
    mutationFn: (qid: string) => groupsApi.unbindQuiz(group.id, qid),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['groups', group.id, 'quizzes'] }),
  });

  const boundQuizIds = new Set((boundQuizzes ?? []).map((q) => q.quizId));
  const availableQuizzes = (allQuizzes ?? []).filter((q) => !boundQuizIds.has(q.id));

  const loadErr =
    quizzesError instanceof ApiError ? quizzesError.problem.title ?? 'Testlarni yuklab bo‘lmadi' : null;
  const err =
    loadErr ??
    ([bindQuizMut, unbindQuizMut]
      .map((m) => (m.error instanceof ApiError ? m.error.problem.title : null))
      .find((e) => e) ?? null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Testlar — {group.nameUz}</DialogTitle>
        </DialogHeader>

        {err ? (
          <Alert variant="destructive">
            <AlertDescription>{err}</AlertDescription>
          </Alert>
        ) : null}

        <p className="text-xs text-muted-foreground">
          Mavzular barcha guruhlarga ochiq; mavzu testlari nashr etilganda guruhga avtomatik biriktiriladi.
        </p>

          <div className="space-y-3">
            <div className="space-y-2 rounded-lg border border-border/60 bg-secondary/30 p-3">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Test tanlang</label>
                <select
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  value={quizId}
                  onChange={(e) => setQuizId(e.target.value)}
                >
                  <option value="">— tanlang —</option>
                  {availableQuizzes.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.titleUz}{q.isPublished ? '' : ' (qoralama)'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">Ochilish sanasi</label>
                  <input
                    type="datetime-local"
                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={opensAt}
                    onChange={(e) => setOpensAt(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">Yopilish sanasi</label>
                  <input
                    type="datetime-local"
                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={closesAt}
                    onChange={(e) => setClosesAt(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">Urinishlar soni</label>
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">Taymer (daq)</label>
                  <input
                    type="number"
                    min={1}
                    className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                    value={timeLimit}
                    onChange={(e) => setTimeLimit(e.target.value)}
                  />
                </div>
              </div>
              <Button
                disabled={!quizId || bindQuizMut.isPending}
                onClick={() => bindQuizMut.mutate()}
              >
                {bindQuizMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Biriktirish
              </Button>
            </div>

            <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
              {(boundQuizzes ?? []).length === 0 ? (
                <li className="p-6 text-center text-sm text-muted-foreground">
                  Test biriktirilmagan
                </li>
              ) : (
                (boundQuizzes ?? []).map((b) => (
                  <li key={b.quizId} className="flex items-center justify-between gap-2 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">
                        {b.quiz.titleUz}
                        {!b.quiz.isPublished ? (
                          <span className="ml-2 text-xs text-muted-foreground">(qoralama)</span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                        {(b as unknown as { opensAt: string | null }).opensAt ? (
                          <span>Ochilish: {formatDateTime(new Date((b as unknown as { opensAt: string }).opensAt))}</span>
                        ) : null}
                        {(b as unknown as { closesAt: string | null }).closesAt ? (
                          <span>Yopilish: {formatDateTime(new Date((b as unknown as { closesAt: string }).closesAt))}</span>
                        ) : null}
                        {(b as unknown as { maxAttempts: number | null }).maxAttempts ? (
                          <span>Urinish: {(b as unknown as { maxAttempts: number }).maxAttempts}</span>
                        ) : null}
                        {(b as unknown as { timeLimitMinutes: number | null }).timeLimitMinutes ? (
                          <span>Taymer: {(b as unknown as { timeLimitMinutes: number }).timeLimitMinutes} daq</span>
                        ) : null}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={unbindQuizMut.isPending}
                      onClick={() => unbindQuizMut.mutate(b.quizId)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </li>
                ))
              )}
            </ul>
          </div>
      </DialogContent>
    </Dialog>
  );
}
