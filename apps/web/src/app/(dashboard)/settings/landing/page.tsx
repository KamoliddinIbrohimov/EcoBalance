'use client';

import { PERMISSION } from '@eco/shared';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  Save,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import {
  type LandingTeacher,
  landingTeachersApi,
  type Localized,
} from '@/features/platform-settings/landing-teachers-api';
import {
  useLandingTeachers,
  useSaveLandingTeachers,
} from '@/features/platform-settings/use-landing-teachers';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import { Alert, AlertDescription } from '@/shared/components/ui/alert';
import { Button } from '@/shared/components/ui/button';
import { Card } from '@/shared/components/ui/card';
import { Input } from '@/shared/components/ui/input';
import { Label } from '@/shared/components/ui/label';
import type { ApiError } from '@/shared/lib/api-client';
import { useAuthStore } from '@/shared/stores/auth-store';

type Lang = keyof Localized;
const LANGS: Array<{ key: Lang; label: string }> = [
  { key: 'uz', label: 'O‘zbekcha' },
  { key: 'ru', label: 'Русский' },
  { key: 'en', label: 'English' },
];
const MAX = 12;
const empty = (): Localized => ({ uz: '', ru: '', en: '' });
const TEXTAREA =
  'flex w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2';

/** Ochiq bosh sahifadagi "O'qituvchilar" bo'limini to'ldirish (faqat Super Admin). */
export default function LandingSettingsPage() {
  const canManage = useAuthStore((s) => s.hasPermission(PERMISSION.ROLES_MANAGE));
  const { data, isLoading } = useLandingTeachers(canManage);
  const save = useSaveLandingTeachers();
  const [rows, setRows] = useState<LandingTeacher[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data) setRows(data);
  }, [data]);

  if (!canManage) {
    return <UnderDevelopment description="Bosh sahifani tahrirlash uchun Super Admin ruxsati kerak." />;
  }
  if (isLoading || !data) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">Yuklanmoqda…</Card>;
  }

  const update = (i: number, patch: Partial<LandingTeacher>) => {
    setSaved(false);
    setRows((r) => r.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  };
  const move = (i: number, d: -1 | 1) => {
    setSaved(false);
    setRows((r) => {
      const next = [...r];
      const [it] = next.splice(i, 1);
      if (it) next.splice(i + d, 0, it);
      return next;
    });
  };
  const remove = (i: number) => {
    setSaved(false);
    setRows((r) => r.filter((_, j) => j !== i));
  };
  const add = () => {
    setSaved(false);
    setRows((r) => [...r, { name: '', photoKey: null, photoUrl: null, role: empty(), bio: empty() }]);
  };

  const invalid = rows.some((t) => t.name.trim().length < 2);
  const err = save.error as ApiError | undefined;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    save.mutate(rows, { onSuccess: () => setSaved(true) });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          href="/settings"
          className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          Sozlamalar
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-primary/10 p-2.5 text-primary">
              <Users className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">Bosh sahifa: o‘qituvchilar</h1>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Ochiq bosh sahifadagi “O‘qituvchilar” bo‘limi. Ro‘yxat bo‘sh bo‘lsa, bo‘lim ko‘rinmaydi.
              </p>
            </div>
          </div>
          <a
            href="/welcome"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
          >
            Bosh sahifani ochish <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        {rows.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">
            Hali o‘qituvchi qo‘shilmagan. “O‘qituvchi qo‘shish” tugmasini bosing.
          </Card>
        ) : null}

        {rows.map((t, i) => (
          <TeacherEditor
            key={t.id ?? `new-${i}`}
            index={i}
            total={rows.length}
            teacher={t}
            onChange={(p) => update(i, p)}
            onMove={(d) => move(i, d)}
            onRemove={() => remove(i)}
          />
        ))}

        {err ? (
          <Alert variant="destructive">
            <AlertDescription>{err.message || 'Saqlab bo‘lmadi'}</AlertDescription>
          </Alert>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={add} disabled={rows.length >= MAX}>
            <Plus className="mr-1.5 h-4 w-4" />
            O‘qituvchi qo‘shish
          </Button>
          <Button type="submit" disabled={save.isPending || invalid}>
            {save.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Saqlash
          </Button>
          {saved ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-success">
              <CheckCircle2 className="h-4 w-4" /> Saqlandi — bosh sahifada ko‘rinadi
            </span>
          ) : null}
          {invalid ? <span className="text-sm text-muted-foreground">Har bir o‘qituvchining ismini kiriting.</span> : null}
        </div>
      </form>
    </div>
  );
}

function TeacherEditor({
  index,
  total,
  teacher,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  total: number;
  teacher: LandingTeacher;
  onChange: (patch: Partial<LandingTeacher>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [lang, setLang] = useState<Lang>('uz');
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = `t${index}`;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setUploadErr(null);
    try {
      const r = await landingTeachersApi.uploadPhoto(file);
      onChange({ photoKey: r.photoKey, photoUrl: r.photoUrl });
    } catch (e) {
      setUploadErr((e as ApiError).message || 'Rasm yuklanmadi');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Card className="p-5">
      <div className="flex flex-col gap-5 sm:flex-row">
        <div className="flex shrink-0 flex-col items-center gap-2">
          <div className="grid h-28 w-28 place-items-center overflow-hidden rounded-2xl bg-muted text-muted-foreground">
            {teacher.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={teacher.photoUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <UserRound className="h-10 w-10" />
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="mr-1 h-3.5 w-3.5" />}
            Surat
          </Button>
          {teacher.photoKey ? (
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-destructive"
              onClick={() => onChange({ photoKey: null, photoUrl: null })}
            >
              Suratni olib tashlash
            </button>
          ) : null}
          {uploadErr ? <p className="max-w-[8rem] text-center text-xs text-destructive">{uploadErr}</p> : null}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>F.I.Sh.</Label>
            <Input
              id={`${id}-name`}
              value={teacher.name}
              maxLength={120}
              placeholder="Masalan: familiya, ism, otasining ismi"
              onChange={(e) => onChange({ name: e.target.value })}
            />
          </div>

          <div className="inline-flex rounded-lg border border-input p-0.5" role="tablist" aria-label="Til">
            {LANGS.map((l) => (
              <button
                key={l.key}
                type="button"
                role="tab"
                aria-selected={lang === l.key}
                onClick={() => setLang(l.key)}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  lang === l.key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${id}-role-${lang}`}>Lavozimi, ilmiy darajasi</Label>
            <Input
              id={`${id}-role-${lang}`}
              value={teacher.role[lang]}
              maxLength={160}
              placeholder={lang === 'uz' ? 'Masalan: dotsent, p.f.f.d. (PhD)' : 'Bo‘sh qolsa — o‘zbekchasi ko‘rsatiladi'}
              onChange={(e) => onChange({ role: { ...teacher.role, [lang]: e.target.value } })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-bio-${lang}`}>Qisqacha ma’lumot</Label>
            <textarea
              id={`${id}-bio-${lang}`}
              rows={4}
              maxLength={1200}
              className={TEXTAREA}
              value={teacher.bio[lang]}
              placeholder={
                lang === 'uz'
                  ? 'Ish joyi, fan yo‘nalishi, ilmiy ishlari, fandagi roli…'
                  : 'Bo‘sh qolsa — o‘zbekchasi ko‘rsatiladi'
              }
              onChange={(e) => onChange({ bio: { ...teacher.bio, [lang]: e.target.value } })}
            />
            <p className="text-right text-[11px] text-muted-foreground">{teacher.bio[lang].length}/1200</p>
          </div>
        </div>

        <div className="flex shrink-0 gap-1 sm:flex-col">
          <Button type="button" size="icon" variant="ghost" aria-label="Yuqoriga" disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label="Pastga"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            <ArrowDown className="h-4 w-4" />
          </Button>
          <Button type="button" size="icon" variant="ghost" aria-label="O‘chirish" onClick={onRemove}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </div>
    </Card>
  );
}
