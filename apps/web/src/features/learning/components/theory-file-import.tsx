'use client';

import { FileUp, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '@/shared/components/ui/button';
import { ApiError, apiClient } from '@/shared/lib/api-client';

const MAX_BYTES = 20 * 1024 * 1024;

interface Imported {
  name: string;
  markdown: string;
  images: number;
}

/**
 * Nazariyani Word (.docx) yoki PDF fayldan olish: matn va ichidagi rasmlar markdown bo'lib keladi.
 * Maydon bo'sh bo'lsa — darhol qo'yiladi, aks holda ustoz «almashtirish» yoki «oxiriga qo'shish»ni tanlaydi.
 * Saqlash — tahrir oynasining o'z «Saqlash» tugmasi bilan.
 */
export function TheoryFileImport({ current, onApply }: { current: string; onApply: (markdown: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [ready, setReady] = useState<Imported | null>(null);

  const summary = (r: Imported) => `«${r.name}» dan matn olindi${r.images ? `, ${r.images} ta rasm bilan` : ''}`;

  const pick = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    setErr(null);
    setNote(null);
    setReady(null);
    if (!/\.(docx|pdf)$/i.test(file.name)) {
      setErr('Faqat Word (.docx) yoki PDF fayl tanlang');
      return;
    }
    if (file.size > MAX_BYTES) {
      setErr(`«${file.name}» 20 MB dan katta`);
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await apiClient.post<{ data: { markdown: string; images: number } }>('/agent/theory-file', fd, {
        timeout: 180_000,
      });
      const r = { name: file.name, ...data.data };
      if (current.trim()) setReady(r);
      else {
        onApply(r.markdown);
        setNote(`${summary(r)}. Tekshirib, «Saqlash»ni bosing.`);
      }
    } catch (e) {
      setErr(e instanceof ApiError ? (e.problem.detail ?? e.problem.title) : 'Faylni o‘qib bo‘lmadi');
    } finally {
      setBusy(false);
    }
  };

  const apply = (mode: 'replace' | 'append') => {
    if (!ready) return;
    onApply(mode === 'replace' ? ready.markdown : `${current.trim()}\n\n${ready.markdown}`);
    setNote(`${summary(ready)}. Tekshirib, «Saqlash»ni bosing.`);
    setReady(null);
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="sr-only"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
        {busy ? 'Fayl o‘qilmoqda…' : 'Word yoki PDF’dan yuklash'}
      </Button>
      {ready ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs">
          <span className="min-w-0 flex-1 text-foreground">{summary(ready)}. Mavjud matn bilan nima qilamiz?</span>
          <Button type="button" size="sm" onClick={() => apply('replace')}>
            Almashtirish
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => apply('append')}>
            Oxiriga qo‘shish
          </Button>
          <button
            type="button"
            onClick={() => setReady(null)}
            aria-label="Bekor qilish"
            className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      {note ? <p className="text-xs text-primary">{note}</p> : null}
      {err ? <p className="text-xs font-medium text-destructive">{err}</p> : null}
    </div>
  );
}
