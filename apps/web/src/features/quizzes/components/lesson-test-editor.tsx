'use client';

import type { QuizQuestionAdminDto, QuizSummaryDto } from '@eco/shared';
import { BarChart3, CheckCircle2, FileText, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { ConfirmDialog } from '@/shared/components/ui/confirm-dialog';

import {
  useAdminQuizDetail,
  useAdminQuizzes,
  useCreateQuiz,
  useRemoveQuestion,
  useUpdateQuiz,
} from '../hooks/use-quizzes';
import { BulkQuestionsDialog } from './bulk-questions-dialog';
import { QuestionFormDialog } from './question-form-dialog';

const PASS_OPTIONS = [50, 60, 70, 80, 90];

/**
 * Mavzu testi — o'qituvchi uchun sodda ko'rinish: har mavzuda bitta test, savollar shu yerning o'zida.
 * Alohida "test yaratish" bosqichi yo'q: birinchi savol qo'shilganda test o'zi yaratiladi va
 * talabalarga ochiladi (nashr etilganda barcha guruhlarga biriktiriladi).
 */
export function LessonTestEditor({ lessonId }: { lessonId: string }) {
  const { data, isLoading } = useAdminQuizzes({ lessonId });
  const createQuiz = useCreateQuiz();
  const updateQuiz = useUpdateQuiz();
  const quizzes = data?.data ?? [];
  const main = quizzes[0] ?? null;

  const [createdId, setCreatedId] = useState<string | null>(null);
  const quizId = main?.id ?? createdId;
  const { data: detail, isLoading: detailLoading } = useAdminQuizDetail(quizId);
  const removeQuestion = useRemoveQuestion(quizId ?? '');

  const [questionOpen, setQuestionOpen] = useState(false);
  const [editing, setEditing] = useState<QuizQuestionAdminDto | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [removing, setRemoving] = useState<QuizQuestionAdminDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** Mavzuda test bo'lmasa — yaratadi (qoralama; birinchi savoldan keyin nashr etiladi). */
  async function ensureQuiz(): Promise<string | null> {
    if (quizId) return quizId;
    setError(null);
    try {
      const q = await createQuiz.mutateAsync({ lessonId, titleUz: 'Test', passPercent: 60 });
      setCreatedId(q.id);
      return q.id;
    } catch (e) {
      setError((e as Error).message);
      return null;
    }
  }

  /** Savol qo'shilgach — test hali nashr etilmagan bo'lsa, talabalarga ochiladi. */
  async function publishIfDraft() {
    if (!quizId) return;
    const published = detail?.isPublished ?? main?.isPublished ?? false;
    if (!published) await updateQuiz.mutateAsync({ id: quizId, input: { isPublished: true } });
  }

  async function openNew() {
    if (await ensureQuiz()) {
      setEditing(null);
      setQuestionOpen(true);
    }
  }

  async function openBulk() {
    if (await ensureQuiz()) setBulkOpen(true);
  }

  const questions = detail?.questions ?? [];
  const isPublished = detail?.isPublished ?? main?.isPublished ?? false;
  const passPercent = detail?.passPercent ?? main?.passPercent ?? 60;
  const busy = createQuiz.isPending;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="secondary">{questions.length} ta savol</Badge>
          {quizId && questions.length > 0 ? (
            <Badge variant={isPublished ? 'default' : 'outline'}>
              {isPublished ? 'Talabalarga ochiq' : 'Talabalardan yashirin'}
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={openBulk} disabled={busy}>
            <FileText className="h-4 w-4" />
            Word’dan qo‘yish
          </Button>
          <Button size="sm" onClick={openNew} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Savol qo‘shish
          </Button>
        </div>
      </div>

      {error ? (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p>
      ) : null}

      {isLoading || (quizId && detailLoading) ? (
        <p className="py-4 text-center text-sm text-muted-foreground">Yuklanmoqda…</p>
      ) : questions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border/60 bg-secondary/30 p-6 text-center text-sm text-muted-foreground">
          Bu mavzuda hali test savoli yo‘q. «Savol qo‘shish» tugmasini bosing yoki Word’dagi testni nusxa olib
          «Word’dan qo‘yish» orqali bir yo‘la qo‘ying. Birinchi savoldan keyin test talabalarga ochiladi.
        </div>
      ) : (
        <ol className="space-y-2">
          {questions.map((q, idx) => (
            <li key={q.id} className="rounded-xl border border-border/60 bg-card p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap text-sm font-medium text-foreground">
                    <span className="mr-1.5 text-muted-foreground">{idx + 1}.</span>
                    {q.textUz}
                  </p>
                  {q.options.length > 0 ? (
                    <ul className="mt-1.5 grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
                      {q.options.map((o) => (
                        <li
                          key={o.key}
                          className={`flex items-start gap-1.5 ${o.isCorrect ? 'font-medium text-primary' : 'text-muted-foreground'}`}
                        >
                          {o.isCorrect ? (
                            <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" aria-label="To‘g‘ri javob" />
                          ) : (
                            <span className="w-3.5 shrink-0" />
                          )}
                          <span>
                            {o.key}) {o.textUz}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Savolni tahrirlash"
                    onClick={() => {
                      setEditing(q);
                      setQuestionOpen(true);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Savolni o‘chirish"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setRemoving(q)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {quizId && questions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
          <label className="flex items-center gap-2">
            O‘tish chegarasi
            <select
              value={passPercent}
              onChange={(e) => updateQuiz.mutate({ id: quizId, input: { passPercent: Number(e.target.value) } })}
              className="rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
            >
              {(PASS_OPTIONS.includes(passPercent) ? PASS_OPTIONS : [...PASS_OPTIONS, passPercent].sort((a, b) => a - b)).map(
                (p) => (
                  <option key={p} value={p}>
                    {p}%
                  </option>
                ),
              )}
            </select>
          </label>
          <button
            type="button"
            className="font-medium text-foreground hover:underline disabled:opacity-50"
            disabled={updateQuiz.isPending}
            onClick={() => updateQuiz.mutate({ id: quizId, input: { isPublished: !isPublished } })}
          >
            {isPublished ? 'Talabalardan yashirish' : 'Talabalarga ochish'}
          </button>
          <Link
            href={`/monitoring/tests/manage/${quizId}`}
            className="ml-auto flex items-center gap-1 font-medium text-primary hover:underline"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Natijalar{main ? ` (${main.submissionCount})` : ''}
          </Link>
        </div>
      ) : null}

      {quizzes.length > 1 ? <ExtraQuizzes quizzes={quizzes.slice(1)} /> : null}

      {quizId ? (
        <>
          <QuestionFormDialog
            open={questionOpen}
            onOpenChange={setQuestionOpen}
            quizId={quizId}
            question={editing}
            onSaved={editing ? undefined : publishIfDraft}
          />
          <BulkQuestionsDialog
            quizId={quizId}
            open={bulkOpen}
            onOpenChange={setBulkOpen}
            startIndex={questions.length}
            onSaved={publishIfDraft}
          />
        </>
      ) : null}

      <ConfirmDialog
        open={!!removing}
        onOpenChange={(v) => !v && setRemoving(null)}
        title="Savolni o‘chirasizmi?"
        description={removing ? `"${removing.textUz.slice(0, 100)}" o‘chiriladi.` : undefined}
        confirmLabel="Ha, o‘chirish"
        loading={removeQuestion.isPending}
        onConfirm={() => {
          if (!removing) return;
          removeQuestion.mutate(removing.id, { onSuccess: () => setRemoving(null) });
        }}
      />
    </div>
  );
}

/** Mavzuga avval bir nechta test qo'shilgan bo'lsa — qo'shimchalari natijalar sahifasiga havola bilan. */
function ExtraQuizzes({ quizzes }: { quizzes: QuizSummaryDto[] }) {
  return (
    <div className="rounded-lg border border-border/60 p-3 text-xs text-muted-foreground">
      <p className="mb-1.5 font-medium text-foreground">Bu mavzudagi boshqa testlar</p>
      <ul className="space-y-1">
        {quizzes.map((q) => (
          <li key={q.id} className="flex items-center justify-between gap-2">
            <span>
              {q.titleUz} · {q.questionCount} ta savol
            </span>
            <Link href={`/monitoring/tests/manage/${q.id}`} className="font-medium text-primary hover:underline">
              Ochish
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
