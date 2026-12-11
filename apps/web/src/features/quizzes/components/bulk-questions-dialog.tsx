'use client';

import type { CreateQuestionInput } from '@eco/shared';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Button } from '@/shared/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog';

import { useAddQuestion } from '../hooks/use-quizzes';

interface Parsed {
  questions: CreateQuestionInput[];
  errors: string[];
}

const Q_START = /^\s*(?:#{1,6}\s*)?(\d{1,3})\s*[.)]\s*(.+)$/;
const OPTION = /^\s*([A-Fa-f])\s*[).]\s*(.+)$/;
const ANSWER = /^\s*\**\s*(?:to[‘’'`ʻ]?g[‘’'`ʻ]?ri\s+)?javob\s*\**\s*[:\-–—]\s*\**\s*([A-Fa-f])\b/i;
const MARK = /\s*(\*|\(\s*to[‘’'`ʻ]?g[‘’'`ʻ]?ri\s*\)|✓|✔)\s*$/i;

/**
 * Matndan test savollari. Qo'llab-quvvatlanadigan ko'rinish:
 *   1. Savol matni
 *   A) variant
 *   B) variant *            ← to'g'ri javob (yoki "(to'g'ri)" / ✓)
 *   Javob: B                ← yoki alohida qatorda
 */
export function parseQuestions(text: string): Parsed {
  const blocks: { num: string; lines: string[] }[] = [];
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/ /g, ' ');
    const q = Q_START.exec(line);
    if (q && !OPTION.test(line)) {
      blocks.push({ num: q[1]!, lines: [q[2]!.trim()] });
    } else if (blocks.length && line.trim()) {
      blocks[blocks.length - 1]!.lines.push(line.trim());
    }
  }
  const questions: CreateQuestionInput[] = [];
  const errors: string[] = [];
  for (const b of blocks) {
    const text: string[] = [];
    const options: { key: string; textUz: string; isCorrect: boolean }[] = [];
    let answer: string | null = null;
    for (const l of b.lines) {
      const a = ANSWER.exec(l);
      if (a) {
        answer = a[1]!.toUpperCase();
        continue;
      }
      const o = OPTION.exec(l);
      if (o) {
        const marked = MARK.test(o[2]!);
        options.push({ key: o[1]!.toUpperCase(), textUz: o[2]!.replace(MARK, '').trim(), isCorrect: marked });
      } else if (!options.length) {
        text.push(l);
      }
    }
    if (answer) options.forEach((o) => (o.isCorrect = o.key === answer));
    const textUz = text.join('\n').replace(/\*\*/g, '').trim();
    if (options.length < 2) errors.push(`${b.num}-savol: kamida 2 ta variant kerak`);
    else if (options.filter((o) => o.isCorrect).length !== 1) errors.push(`${b.num}-savol: to‘g‘ri javob belgilanmagan`);
    else if (textUz.length < 2) errors.push(`${b.num}-savol: savol matni yo‘q`);
    else questions.push({ type: 'SINGLE_CHOICE', textUz, options });
  }
  return { questions, errors };
}

const EXAMPLE = `1. Ekologiya fanining asoschisi kim?
A) Ch. Darvin
B) E. Gekkel
C) V. Vernadskiy
D) Aristotel
Javob: B

2. Biosfera ta’limotini kim yaratgan?
A) V. Vernadskiy *
B) K. Linney
C) J. Lamark`;

export function BulkQuestionsDialog({
  quizId,
  open,
  onOpenChange,
  startIndex,
  onSaved,
}: {
  quizId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  startIndex: number;
  /** Savollar saqlangandan keyin (masalan, mavzu testini nashr etish uchun). */
  onSaved?: () => void | Promise<void>;
}) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState<{ done: number; total: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const add = useAddQuestion(quizId);
  const parsed = useMemo(() => parseQuestions(text), [text]);

  const save = async () => {
    setErr(null);
    const total = parsed.questions.length;
    setSaving({ done: 0, total });
    try {
      for (let i = 0; i < total; i++) {
        await add.mutateAsync({ ...parsed.questions[i]!, orderIndex: startIndex + i });
        setSaving({ done: i + 1, total });
      }
      await onSaved?.();
      setText('');
      onOpenChange(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="eco-scroll max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Matndan savollar qo‘shish</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Word yoki boshqa fayldagi testni nusxa olib shu yerga qo‘ying. Har savol raqam bilan boshlanadi, variantlar
          A), B), C)… ko‘rinishida. To‘g‘ri javobni «Javob: B» qatori bilan yoki variant oxiriga * qo‘yib belgilang.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={14}
          placeholder={EXAMPLE}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-[13px] leading-relaxed placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        {text.trim() ? (
          <div className="space-y-1 text-sm">
            <p className="flex items-center gap-1.5 font-medium text-primary">
              <CheckCircle2 className="h-4 w-4" /> {parsed.questions.length} ta savol tayyor
            </p>
            {parsed.errors.length ? (
              <ul className="list-disc pl-5 text-xs text-destructive">
                {parsed.errors.slice(0, 8).map((e) => (
                  <li key={e}>{e}</li>
                ))}
                {parsed.errors.length > 8 ? <li>… yana {parsed.errors.length - 8} ta</li> : null}
              </ul>
            ) : null}
          </div>
        ) : null}
        {err ? (
          <Alert variant="destructive">
            <AlertDescription>{err}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={!!saving}>
            Bekor qilish
          </Button>
          <Button type="button" onClick={save} disabled={!!saving || !parsed.questions.length}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {saving.done}/{saving.total}
              </>
            ) : (
              `${parsed.questions.length} ta savolni qo‘shish`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
