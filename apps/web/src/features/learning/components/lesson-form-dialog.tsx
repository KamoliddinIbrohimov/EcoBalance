'use client';

import {
  createLessonSchema,
  type CreateLessonInput,
  type LessonDto,
} from '@eco/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Loader2, Paperclip, Plus, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import { MarkdownEditor } from '@/features/learning/components/markdown-editor-lazy';
import { TheoryFileImport } from '@/features/learning/components/theory-file-import';
import { materialsApi } from '@/features/learning/api/materials-api';
import { useCreateLesson, useUpdateLesson } from '@/features/learning/hooks/use-learning';
import { MATERIALS_KEY, useMaterials, useRemoveMaterial } from '@/features/learning/hooks/use-materials';
import type { ApiError } from '@/shared/lib/api-client';
import {
  ACCEPT_ATTR,
  MAX_FILE_SIZE,
  MAX_FILE_SIZE_LABEL,
  formatFileSize,
} from '@/features/learning/lib/file-upload';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Button } from '@/shared/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import { cn } from '@/shared/lib/cn';

interface LessonFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lesson?: LessonDto | null;
}

export function LessonFormDialog({
  open,
  onOpenChange,
  lesson,
}: LessonFormDialogProps) {
  const isEdit = !!lesson;
  const create = useCreateLesson();
  const update = useUpdateLesson();
  const qc = useQueryClient();
  const removeMaterial = useRemoveMaterial();
  const { data: allMaterials } = useMaterials(open && isEdit);
  const existingFiles = useMemo(
    () =>
      lesson
        ? (allMaterials ?? []).filter((m) => m.lessonId === lesson.id)
        : [],
    [allMaterials, lesson],
  );
  const pending = create.isPending || update.isPending;
  const fileInputRef = useRef<HTMLInputElement>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CreateLessonInput>({
    resolver: zodResolver(createLessonSchema),
    defaultValues: {
      isPublished: true,
      titleUz: '',
      objectiveUz: '',
      equipmentUz: '',
      theoryUz: '',
      procedureUz: [],
    },
  });

  const [tasks, setTasks] = useState<string[]>([]);
  const [newTask, setNewTask] = useState('');

  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    const t = lesson?.procedureUz ?? [];
    setTasks(t);
    setNewTask('');
    setFiles([]);
    setFileError(null);
    setUploadProgress(null);
    reset({
      isPublished: lesson?.isPublished ?? true,
      titleUz: lesson?.titleUz ?? '',
      objectiveUz: lesson?.objectiveUz ?? '',
      equipmentUz: lesson?.equipmentUz ?? '',
      theoryUz: lesson?.theoryUz ?? '',
      procedureUz: t,
    });
  }, [open, lesson, reset]);

  const err = (create.error ?? update.error) as ApiError | undefined;

  const addTask = () => {
    const trimmed = newTask.trim();
    if (!trimmed) return;
    const next = [...tasks, trimmed];
    setTasks(next);
    setValue('procedureUz', next);
    setNewTask('');
  };

  const removeTask = (idx: number) => {
    const next = tasks.filter((_, i) => i !== idx);
    setTasks(next);
    setValue('procedureUz', next);
  };

  function addFiles(newFiles: File[]) {
    setFileError(null);
    const tooBig = newFiles.find((f) => f.size > MAX_FILE_SIZE);
    if (tooBig) {
      setFileError(
        `"${tooBig.name}" — juda katta (${formatFileSize(tooBig.size)}). Maks: ${MAX_FILE_SIZE_LABEL}.`,
      );
      return;
    }
    setFiles((prev) => {
      const map = new Map(prev.map((f) => [`${f.name}::${f.size}`, f]));
      newFiles.forEach((f) => map.set(`${f.name}::${f.size}`, f));
      return Array.from(map.values());
    });
  }

  function removeFile(idx: number) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  const onSubmit = handleSubmit(async (values) => {
    // Tartib raqami yuborilmaydi: yangi mavzu oxiriga qo'shiladi, tahrirda o'zgarmaydi.
    const payload: CreateLessonInput = {
      ...values,
      orderIndex: undefined,
      procedureUz: tasks,
      objectiveUz: values.objectiveUz?.trim() || null,
      equipmentUz: values.equipmentUz?.trim() || null,
      theoryUz: values.theoryUz?.trim() || null,
    };

    async function uploadFilesTo(lessonId: string) {
      if (files.length === 0) return;
      setUploading(true);
      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          if (!file) continue;
          setUploadProgress({ current: i + 1, total: files.length });
          await materialsApi.upload(lessonId, file);
        }
      } finally {
        void qc.invalidateQueries({ queryKey: MATERIALS_KEY });
        setUploading(false);
        setUploadProgress(null);
      }
    }

    if (isEdit && lesson) {
      update.mutate(
        { id: lesson.id, input: payload },
        {
          onSuccess: async () => {
            await uploadFilesTo(lesson.id);
            onOpenChange(false);
          },
        },
      );
    } else {
      create.mutate(payload, {
        onSuccess: async (created) => {
          await uploadFilesTo(created.id);
          onOpenChange(false);
        },
      });
    }
  });

  const busy = pending || uploading;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="eco-scroll max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit && lesson ? `${lesson.orderIndex + 1}-mavzuni tahrirlash` : 'Yangi mavzu qo‘shish'}
          </DialogTitle>
        </DialogHeader>

        {err ? (
          <Alert variant="destructive">
            <AlertDescription>{err.message}</AlertDescription>
          </Alert>
        ) : null}

        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {/* Tartib raqami avtomatik: yangi mavzu ro'yxat oxiriga qo'shiladi. */}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" {...register('isPublished')} />
            Talabalarga ko‘rinadi (nashr etilgan)
          </label>

          <div className="space-y-1.5">
            <Label htmlFor="lesson-title">Sarlavha</Label>
            <Input id="lesson-title" placeholder="Mavzu nomi" {...register('titleUz')} />
            {errors.titleUz ? (
              <p className="text-xs font-medium text-destructive">{errors.titleUz.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lesson-objective">Maqsad</Label>
            <textarea
              id="lesson-objective"
              rows={2}
              className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              {...register('objectiveUz')}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lesson-equipment">Kerakli jihozlar</Label>
            <textarea
              id="lesson-equipment"
              rows={2}
              className="flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              {...register('equipmentUz')}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lesson-theory">Nazariya (ma’ruza matni va rasmlar)</Label>
            <TheoryFileImport
              current={watch('theoryUz') ?? ''}
              onApply={(md) => setValue('theoryUz', md, { shouldDirty: true })}
            />
            <MarkdownEditor
              id="lesson-theory"
              images
              rows={14}
              value={watch('theoryUz') ?? ''}
              onChange={(v) => setValue('theoryUz', v, { shouldDirty: true })}
              placeholder="Ma’ruza matnini shu yerga yozing yoki Word fayldan nusxa olib qo‘ying. Sarlavha, ro‘yxat va rasm uchun yuqoridagi tugmalardan foydalaning."
            />
          </div>

          <div className="space-y-2">
            <Label>Ish tartibi — qadamlar (ixtiyoriy)</Label>
            <p className="text-xs text-muted-foreground">
              Baholanadigan topshiriq va testlar dars sahifasining «Topshiriqlar» va «Test» bo‘limlarida qo‘shiladi.
            </p>
            <div className="space-y-1.5">
              {tasks.map((task, idx) => (
                <div key={idx} className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-sm">
                  <span className="shrink-0 font-medium text-muted-foreground">{idx + 1}.</span>
                  <span className="min-w-0 flex-1 break-words">{task}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6"
                    onClick={() => removeTask(idx)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                placeholder="Yangi qadam…"
                value={newTask}
                onChange={(e) => setNewTask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTask();
                  }
                }}
              />
              <Button type="button" variant="outline" onClick={addTask}>
                <Plus className="h-4 w-4" />
                Qo&apos;shish
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Darslik fayllari (ixtiyoriy)</Label>
              <span className="text-xs text-muted-foreground">
                Har biri &le; {MAX_FILE_SIZE_LABEL}
              </span>
            </div>

            {/* Tahrirlashda: allaqachon yuklangan fayllar ro'yxati. */}
            {isEdit && existingFiles.length > 0 ? (
              <ul className="space-y-1.5">
                {existingFiles.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate">{m.fileName}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(m.sizeBytes)}
                      </span>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        onClick={() => void materialsApi.download(m.id)}
                        className="rounded p-1 text-muted-foreground hover:bg-primary/10 hover:text-primary"
                        title="Yuklab olish"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeMaterial.mutate(m.id)}
                        disabled={removeMaterial.isPending}
                        className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                        title="O'chirish"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = Array.from(e.dataTransfer.files);
                if (dropped.length > 0) addFiles(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-4 text-center transition-all',
                isDragging
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-muted/30 hover:border-primary/50 hover:bg-muted/50',
              )}
            >
              <Upload className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm text-foreground">
                <span className="font-medium text-primary">Bosing</span> yoki bu yerga tashlang
              </p>
              <p className="text-xs text-muted-foreground">
                PDF, DOCX, XLSX, PPT, rasm, arxiv va boshqalar
              </p>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPT_ATTR}
                className="hidden"
                onChange={(e) => {
                  const chosen = Array.from(e.target.files ?? []);
                  if (chosen.length > 0) addFiles(chosen);
                  e.target.value = '';
                }}
              />
            </div>

            {fileError ? (
              <p className="text-xs font-medium text-destructive">{fileError}</p>
            ) : null}

            {files.length > 0 ? (
              <ul className="space-y-1.5">
                {files.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {f.type.startsWith('image/') ? (
                        <Paperclip className="h-4 w-4 shrink-0 text-primary" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-primary" />
                      )}
                      <span className="truncate">{f.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(f.size)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(i)}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Ro'yxatdan olib tashlash"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {uploadProgress ? (
              <p className="text-xs text-muted-foreground">
                Yuklanmoqda: {uploadProgress.current} / {uploadProgress.total}…
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Bekor qilish
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {isEdit ? 'Saqlash' : 'Yaratish'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
