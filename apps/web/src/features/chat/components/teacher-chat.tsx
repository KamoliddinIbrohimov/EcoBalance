'use client';

import type { AiFileDto, InboxQuestionDto } from '@eco/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bot, CheckCheck, FileText, Loader2, MessageSquarePlus, Search, Send, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { AgentChat } from '@/features/agent/agent-chat';
import { errorText, questionsApi } from '@/features/assistant/api';
import { Markdown } from '@/features/assistant/markdown';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/cn';
import { formatDateTime } from '@/shared/lib/format-date';

/**
 * «PedResearch Lab chat» — ustozning xabarlar oynasi (Telegram uslubida):
 * chapda tepada qadalgan AI yordamchi, pastida har bir talaba bilan bitta suhbat;
 * o'ngda tanlangan suhbat. Talabalar savollarini yordam oynasidagi «Ustozga savol»dan yozadi.
 * `?chat=ai` — AI yordamchi, `?student=<id>` — talaba suhbati.
 */

interface StudentChat {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  group: string | null;
  items: InboxQuestionDto[]; // eskidan yangiga
  open: number;
  lastAt: string;
  lastText: string;
  lastFromStudent: boolean;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
}

function shortTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Ustozning o'zi boshlagan xabari: savol matni va fayli yo'q, faqat javob. */
const isTeacherMsg = (q: InboxQuestionDto) => !q.body.trim() && q.files.length === 0;

function preview(q: InboxQuestionDto, fromStudent: boolean) {
  const text = fromStudent ? q.body : (q.reply ?? '');
  if (text.trim()) return text.replace(/\s+/g, ' ').slice(0, 80);
  return q.files.length ? `📎 ${q.files[0]?.name ?? 'fayl'}` : '';
}

function groupByStudent(items: InboxQuestionDto[]): StudentChat[] {
  const map = new Map<string, StudentChat>();
  for (const q of [...items].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const c =
      map.get(q.student.id) ??
      ({ ...q.student, items: [], open: 0, lastAt: q.createdAt, lastText: '', lastFromStudent: true } as StudentChat);
    c.items.push(q);
    if (!q.repliedAt) c.open += 1;
    const replied = isTeacherMsg(q) ? (q.repliedAt ?? q.createdAt) : q.repliedAt && q.repliedAt > q.createdAt ? q.repliedAt : null;
    const at = replied ?? q.createdAt;
    if (at >= c.lastAt) {
      c.lastAt = at;
      c.lastFromStudent = !replied;
      c.lastText = preview(q, !replied);
    }
    map.set(q.student.id, c);
  }
  return [...map.values()].sort((a, b) => b.open - a.open || b.lastAt.localeCompare(a.lastAt));
}

function Avatar({ name, url, ai }: { name: string; url?: string | null; ai?: boolean }) {
  return (
    <span
      className={cn(
        'relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full text-sm font-bold',
        ai ? 'bg-primary text-primary-foreground' : 'bg-primary/15 text-primary',
      )}
    >
      {ai ? (
        <Bot className="h-5 w-5" />
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        initials(name)
      )}
    </span>
  );
}

export function TeacherChat() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const selected = sp?.get('student') ?? (sp?.get('chat') === 'ai' ? 'ai' : null);
  const [query, setQuery] = useState('');

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['questions', 'inbox', 'all'],
    queryFn: ({ signal }) => questionsApi.inbox('all', signal),
    refetchInterval: 20_000,
  });
  const chats = useMemo(() => groupByStudent(data?.items ?? []), [data]);
  // Ro'yxat ochilgach savollar o'qilgan bo'ladi — menyudagi belgini yangilaymiz.
  const qc = useQueryClient();
  useEffect(() => {
    if (data) void qc.invalidateQueries({ queryKey: ['questions', 'unread-count'] });
  }, [data, qc]);
  const shown = chats.filter((c) => c.fullName.toLowerCase().includes(query.trim().toLowerCase()));

  // Keng ekranda hech narsa tanlanmagan bo'lsa — AI yordamchi ochiladi.
  const active = selected ?? null;
  const open = (key: string | null) => {
    const q = new URLSearchParams();
    if (key === 'ai') q.set('chat', 'ai');
    else if (key) q.set('student', key);
    const qs = q.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false });
  };
  const existing = active && active !== 'ai' ? chats.find((c) => c.id === active) ?? null : null;
  // Talabalar ro'yxatidagi «Xabar» tugmasi: suhbat hali yo'q bo'lsa — bo'sh suhbat ochiladi.
  const fresh = useQuery({
    queryKey: ['questions', 'student', active],
    queryFn: ({ signal }) => questionsApi.student(active as string, signal),
    enabled: !!active && active !== 'ai' && !!data && !existing,
  });
  const current: StudentChat | null =
    existing ??
    (fresh.data
      ? { ...fresh.data, items: [], open: 0, lastAt: new Date().toISOString(), lastText: '', lastFromStudent: false }
      : null);

  return (
    <div className="flex h-[calc(100dvh-9.5rem)] min-h-[520px] overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-sm">
      {/* ---- Suhbatlar ro'yxati ---- */}
      <aside
        className={cn(
          'flex w-full shrink-0 flex-col border-r border-border md:w-[320px]',
          active ? 'hidden md:flex' : 'flex',
        )}
      >
        <div className="border-b border-border p-3">
          <h1 className="px-1 pb-2 text-lg font-bold text-foreground">PedResearch Lab chat</h1>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Talabani qidirish"
              className="w-full bg-transparent outline-none placeholder:text-muted-foreground"
            />
          </label>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          <li>
            <button
              type="button"
              onClick={() => open('ai')}
              className={cn(
                'flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-secondary/60',
                (active === 'ai' || (!active && false)) && 'bg-primary/15',
              )}
            >
              <Avatar name="AI" ai />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold text-foreground">
                  PedResearch Lab AI <Sparkles className="h-3.5 w-3.5 text-primary" />
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  Savol-javob · dars, test, guruh ishlari
                </span>
              </span>
            </button>
          </li>
          <li className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Talabalar
          </li>
          {isLoading ? (
            <li className="flex justify-center py-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </li>
          ) : isError ? (
            <li className="px-4 py-4 text-sm text-destructive">{errorText(error)}</li>
          ) : shown.length === 0 ? (
            <li className="px-4 py-4 text-sm text-muted-foreground">
              {query ? 'Topilmadi.' : 'Talabalar hali yozmagan. Ular yordam oynasidagi «Ustozga savol»dan yozadi.'}
            </li>
          ) : (
            shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => open(c.id)}
                  className={cn(
                    'flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-secondary/60',
                    active === c.id && 'bg-primary/15',
                  )}
                >
                  <Avatar name={c.fullName} url={c.avatarUrl} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-semibold text-foreground">{c.fullName}</span>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{shortTime(c.lastAt)}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs text-muted-foreground">
                        {c.lastFromStudent ? '' : 'Siz: '}
                        {c.lastText}
                      </span>
                      {c.open > 0 ? (
                        <span className="shrink-0 rounded-full bg-primary px-1.5 text-[11px] font-bold leading-5 text-primary-foreground">
                          {c.open}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </aside>

      {/* ---- Suhbat ---- */}
      <section className={cn('min-w-0 flex-1 flex-col', active ? 'flex' : 'hidden md:flex')}>
        {active === 'ai' ? (
          <AiPane onBack={() => open(null)} />
        ) : current ? (
          <StudentPane chat={current} onBack={() => open(null)} />
        ) : active && (isLoading || fresh.isLoading) ? (
          <div className="flex flex-1 items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
            <MessageSquarePlus className="h-10 w-10 text-primary/60" />
            <p className="text-sm">Chapdan suhbatni tanlang: PedResearch Lab AI yoki talaba.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function PaneHeader({ onBack, children }: { onBack: () => void; children: React.ReactNode }) {
  return (
    <header className="flex items-center gap-3 border-b border-border px-3 py-2.5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary md:hidden"
        aria-label="Orqaga"
      >
        <ArrowLeft className="h-5 w-5" />
      </button>
      {children}
    </header>
  );
}

/* ---------------- AI yordamchi ---------------- */
function AiPane({ onBack }: { onBack: () => void }) {
  return (
    <AgentChat
      header={(tools) => (
        <PaneHeader onBack={onBack}>
          <Avatar name="AI" ai />
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-foreground">PedResearch Lab AI</div>
            <div className="truncate text-xs text-muted-foreground">Savolga javob beradi va dars, test, guruh ishlarini o‘zi bajaradi</div>
          </div>
          {tools}
        </PaneHeader>
      )}
    />
  );
}

/* ---------------- Talaba bilan suhbat ---------------- */
function FileList({ files, mine }: { files: AiFileDto[]; mine?: boolean }) {
  if (!files.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) =>
        f.mime.startsWith('image/') && f.url ? (
          <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" title={f.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.url} alt={f.name} className="max-h-48 rounded-lg border border-border object-cover" loading="lazy" />
          </a>
        ) : (
          <a
            key={f.id}
            href={f.url}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              'inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
              mine ? 'border-primary-foreground/30' : 'border-border bg-background',
            )}
          >
            <FileText className="h-4 w-4" />
            <span className="max-w-[180px] truncate">{f.name}</span>
          </a>
        ),
      )}
    </div>
  );
}

function StudentPane({ chat, onBack }: { chat: StudentChat; onBack: () => void }) {
  const qc = useQueryClient();
  const firstOpen = chat.items.find((q) => !q.repliedAt)?.id ?? null;
  const [target, setTarget] = useState<string | null>(firstOpen);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'send' | 'draft' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // Talaba almashganda yoki javob berilganda — keyingi javobsiz savol tanlanadi.
  useEffect(() => {
    setTarget(firstOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- faqat talaba almashganda
  }, [chat.id]);
  // Tanlangan savolga javob berilgach — keyingi javobsiz savol; ustoz «yangi xabar»ni tanlagan bo'lsa (null) — tegmaymiz.
  useEffect(() => {
    setTarget((t) => (t === null || chat.items.some((q) => q.id === t && !q.repliedAt) ? t : firstOpen));
  }, [chat.items, firstOpen]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [chat.id, chat.items.length]);

  const targetQ = chat.items.find((q) => q.id === target) ?? null;

  const send = async () => {
    if (!text.trim()) return;
    setBusy('send');
    setErr(null);
    try {
      if (target) await questionsApi.reply(target, text.trim());
      else await questionsApi.message(chat.id, text.trim());
      setText('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['questions', 'inbox'] }),
        qc.invalidateQueries({ queryKey: ['questions', 'open-count'] }),
      ]);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const draft = async () => {
    if (!target) return;
    setBusy('draft');
    setErr(null);
    try {
      setText(await questionsApi.draft(target));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PaneHeader onBack={onBack}>
        <Avatar name={chat.fullName} url={chat.avatarUrl} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-foreground">{chat.fullName}</div>
          <div className="text-xs text-muted-foreground">
            {chat.group ?? 'Guruhsiz'}
            {chat.open > 0 ? ` · ${chat.open} ta javob kutmoqda` : ''}
          </div>
        </div>
      </PaneHeader>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-secondary/30 px-3 py-4 sm:px-5">
        {chat.items.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Bu talaba bilan hali yozishmagansiz. Xabaringiz talabaning «Ustozga savol» chatida chiqadi.
          </p>
        ) : null}
        {chat.items.map((q) => (
          <div key={q.id} className="space-y-3">
            {isTeacherMsg(q) ? null : (
            <div className="flex justify-start">
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl rounded-bl-md border bg-card px-3.5 py-2.5 shadow-sm',
                  q.id === target ? 'border-primary ring-2 ring-primary/20' : 'border-border',
                )}
              >
                {q.lesson ? (
                  <Link
                    href={`/learning/${q.lesson.id}`}
                    className="mb-1 block text-[11px] font-semibold text-primary hover:underline"
                  >
                    {q.lesson.orderIndex + 1}-mavzu · {q.lesson.titleUz}
                  </Link>
                ) : null}
                {q.body ? <p className="whitespace-pre-line text-sm text-foreground">{q.body}</p> : null}
                <FileList files={q.files} />
                <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
                  {!q.repliedAt && q.id !== target ? (
                    <button type="button" className="font-semibold text-primary hover:underline" onClick={() => setTarget(q.id)}>
                      Javob berish
                    </button>
                  ) : null}
                  <span>{formatDateTime(new Date(q.createdAt))}</span>
                </div>
              </div>
            </div>
            )}
            {q.reply ? (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-primary-foreground shadow-sm">
                  <div className="text-sm [&_a]:underline [&_p]:my-0">
                    <Markdown source={q.reply} />
                  </div>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">
                    {q.repliedAt ? formatDateTime(new Date(q.repliedAt)) : null}
                    <CheckCheck className="h-3.5 w-3.5" />
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <footer className="border-t border-border p-3">
        <>
            {targetQ ? (
            <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-primary bg-primary/10 px-3 py-1.5 text-xs">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                Javob: <span className="text-foreground">{targetQ.body || targetQ.files[0]?.name || 'fayl'}</span>
              </span>
              <button
                type="button"
                onClick={() => setTarget(null)}
                aria-label="Javobni bekor qilish — yangi xabar yozish"
                title="Yangi xabar yozish"
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            ) : chat.open > 0 ? (
              <p className="mb-2 text-xs text-muted-foreground">Yangi xabar · savolga javob berish uchun uning ostidagi «Javob berish»ni bosing.</p>
            ) : null}
            <div className="flex items-end gap-2">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={2}
                placeholder={targetQ ? 'Javobingizni yozing…' : 'Xabar yozing…'}
                className="min-h-[44px] flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
              />
              {targetQ ? (
                <Button variant="outline" size="icon" title="AI javob qoralamasi" onClick={() => void draft()} disabled={!!busy}>
                  {busy === 'draft' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                </Button>
              ) : null}
              <Button size="icon" title="Yuborish" onClick={() => void send()} disabled={!!busy || !text.trim()}>
                {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              </Button>
            </div>
        </>
        {err ? <p className="mt-2 text-xs text-destructive">{err}</p> : null}
      </footer>
    </>
  );
}
