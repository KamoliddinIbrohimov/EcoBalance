'use client';

import type { AssignmentDto } from '@eco/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, FileText, Loader2, Paperclip, Play, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { assignmentsApi } from '@/features/assignments/api/assignments-api';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { Label } from '@/shared/components/ui/label';
import { ApiError } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const KIND_LABEL: Record<string, string> = { TASK: 'Topshiriq', TIMED: 'Vaqtli topshiriq', QUESTIONNAIRE: 'So‘rovnoma' };

const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  assignment: AssignmentDto;
}

export function AssignmentSubmitDialog({ open, onOpenChange, assignment }: Props) {
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [drag, setDrag] = useState(false);
  const [fileErr, setFileErr] = useState<string | null>(null);

  const pickFile = (f: File | undefined | null) => {
    setFileErr(null);
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setFileErr(`«${f.name}» 10 MB dan katta — kichikroq fayl tanlang`);
      return;
    }
    setFile(f);
  };
  const clearFile = () => {
    setFile(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const { data: existing } = useQuery({
    queryKey: ['assignments', assignment.id, 'my-submission'],
    queryFn: () => assignmentsApi.mySubmission(assignment.id),
    enabled: open,
  });

  useEffect(() => {
    if (open) {
      setText(existing?.textUz ?? '');
      setFile(null);
      setFileErr(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }, [open, existing]);

  // Matn va fayl bitta topshiriqqa birlashadi (server ikkalasini ham shu topshiriqqa yozadi) — bitta tugma.
  const submitMut = useMutation({
    mutationFn: async () => {
      const body = text.trim();
      if (body && body !== (existing?.textUz ?? '').trim()) await assignmentsApi.submit(assignment.id, { textUz: body });
      if (file) await assignmentsApi.submitFile(assignment.id, file);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assignments'] });
      onOpenChange(false);
    },
  });

  const startMut = useMutation({
    mutationFn: () => assignmentsApi.startTimed(assignment.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assignments', assignment.id, 'my-submission'] });
    },
  });

  const rootErr =
    submitMut.error instanceof ApiError
      ? submitMut.error.problem.title ?? 'Topshirib bo‘lmadi'
      : submitMut.error
        ? 'Topshirib bo‘lmadi — internetni tekshirib, qayta urinib ko‘ring'
        : startMut.error instanceof ApiError
          ? startMut.error.problem.title ?? 'Urinishni boshlab bo‘lmadi'
          : null;

  const isGraded = existing?.status === 'GRADED';
  const isReturned = existing?.status === 'RETURNED';
  const isTimed = assignment.kind === 'TIMED';
  const now = Date.now();
  const deadline = existing?.attemptDeadline ? new Date(existing.attemptDeadline).getTime() : null;
  const activeTimed = isTimed && deadline && deadline > now;
  const needsStart = isTimed && (!existing || !deadline || deadline < now) && !isGraded;

  // Timer tick
  const [remainingMs, setRemainingMs] = useState<number | null>(null);
  useEffect(() => {
    if (!activeTimed || !deadline) {
      setRemainingMs(null);
      return;
    }
    setRemainingMs(deadline - Date.now());
    const t = setInterval(() => setRemainingMs(deadline - Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeTimed, deadline]);

  const formatRemaining = (ms: number): string => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{assignment.titleUz}</DialogTitle>
        </DialogHeader>

        {rootErr ? (
          <Alert variant="destructive">
            <AlertDescription>{rootErr}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline">{KIND_LABEL[assignment.kind] ?? assignment.kind}</Badge>
          {existing?.isLate ? <Badge variant="destructive">Kechikkan</Badge> : null}
          {isGraded ? (
            <Badge>Baholandi: {existing?.score}/{assignment.maxScore}</Badge>
          ) : isReturned ? (
            <Badge variant="secondary">Qaytarilgan — qayta topshiring</Badge>
          ) : null}
          {activeTimed && remainingMs !== null ? (
            <Badge className="font-mono">
              <Clock className="h-3 w-3" />
              {formatRemaining(remainingMs)}
            </Badge>
          ) : null}
        </div>

        {isGraded && existing?.feedbackUz ? (
          <Alert>
            <AlertDescription>
              <span className="font-semibold">Izoh:</span> {existing.feedbackUz}
            </AlertDescription>
          </Alert>
        ) : null}

        {needsStart ? (
          <div className="rounded-lg border border-border/60 bg-secondary/30 p-4">
            <p className="text-sm text-foreground">
              Taymerli topshiriq: {assignment.timeLimitMinutes} daqiqa. Boshlash tugmasini
              bosganingizda vaqt sanashi boshlanadi.
            </p>
            <Button
              className="mt-3"
              onClick={() => startMut.mutate()}
              disabled={startMut.isPending}
            >
              {startMut.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              Boshlash
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <Label htmlFor="textUz">Javob matni</Label>
              <textarea
                id="textUz"
                rows={6}
                placeholder="Javobingizni shu yerga yozing…"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={isGraded}
              />
            </div>

            <div>
              <Label htmlFor="file">
                Fayl <span className="font-normal text-muted-foreground">(ixtiyoriy, 10 MB gacha)</span>
              </Label>
              <input
                ref={fileRef}
                id="file"
                type="file"
                className="sr-only"
                onChange={(e) => pickFile(e.target.files?.[0])}
                disabled={isGraded}
              />
              {file ? (
                <div className="mt-1.5 flex items-center gap-3 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
                    <FileText className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">{file.name}</span>
                    <span className="text-xs text-muted-foreground">{fileSize(file.size)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={clearFile}
                    aria-label="Faylni olib tashlash"
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="file"
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isGraded) setDrag(true);
                  }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    if (!isGraded) pickFile(e.dataTransfer.files?.[0]);
                  }}
                  className={cn(
                    'mt-1.5 flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed px-3 py-3 transition-colors',
                    drag ? 'border-primary bg-primary/10' : 'border-border hover:border-primary/60 hover:bg-secondary/40',
                    isGraded && 'pointer-events-none opacity-50',
                  )}
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                    <Upload className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium text-foreground">Fayl tanlash</span>
                    <span className="block text-xs text-muted-foreground">yoki shu yerga sudrab tashlang · rasm, PDF, Word</span>
                  </span>
                </label>
              )}
              {fileErr ? <p className="mt-1 text-xs font-medium text-destructive">{fileErr}</p> : null}
              {!file && existing?.fileName ? (
                <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
                  <Paperclip className="h-3 w-3" /> Yuborilgan: {existing.fileName}
                </p>
              ) : null}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Yopish
          </Button>
          {!needsStart ? (
            <>
              <Button
                onClick={() => submitMut.mutate()}
                disabled={submitMut.isPending || isGraded || (!text.trim() && !file)}
              >
                {submitMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {isReturned ? 'Qayta topshirish' : existing ? 'Yangilash' : 'Topshirish'}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
