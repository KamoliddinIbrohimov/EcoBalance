'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  Send,
  ShieldCheck,
  Smile,
  X,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { Markdown } from '@/features/assistant/markdown';
import { Dialog, DialogContent, DialogTitle } from '@/shared/components/ui/dialog';
import { FileCard } from '@/shared/components/ui/file-card';
import type { ApiError } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';
import { downloadXlsx } from '@/shared/lib/xlsx-export';

import { agentApi, type AgentAction, type AgentDocument, type AgentMessage, type AgentPending } from './api';

/** Bir xabarga biriktiriladigan fayl va rasmlar soni. */
const MAX_FILES = 5;
/** Bitta fayl hajmi chegarasi (server ham tekshiradi). */
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const STICKERS = [
  '😊', '😄', '😉', '🙂', '🤔', '😅', '😎', '🥳',
  '👍', '👏', '🙏', '🤝', '💪', '👌', '✌️', '❤️',
  '🌱', '🌿', '🌳', '🌍', '💧', '☀️', '🐝', '🦋',
  '♻️', '🔬', '📚', '📝', '✅', '❓', '⭐', '🎉',
];

/** Stikerlar (emoji) — matn maydonidagi kursor joyiga qo'yiladi. */
function StickerPicker({ disabled, onPick }: { disabled?: boolean; onPick: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title="Stikerlar"
        aria-label="Stikerlar"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className="rounded-lg p-2.5 hover:bg-secondary disabled:opacity-50"
      >
        <Smile className="h-5 w-5" />
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label="Stikerlar"
          className="absolute bottom-full left-0 z-20 mb-2 grid w-max grid-cols-8 gap-0.5 rounded-xl border border-border bg-popover p-2 shadow-lg"
        >
          {STICKERS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                onPick(e);
                setOpen(false);
              }}
              className="h-9 w-9 rounded-lg text-xl leading-none hover:bg-secondary"
            >
              {e}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
import { UsagePanel } from './usage-panel';

const EXAMPLES = [
  'Ma’ruza faylini biriktirib: «Shu faylni yangi mavzu qilib joylashtir»',
  '5-darsga nazariya asosida 10 ta test savoli tuzib qo‘sh',
  '«Ekologiya-2026» guruhini yarat',
  'Guruhga talabalar qo‘sh: Karimov Aziz, Rahimova Dilnoza',
];

/** Tasdiq kartochkasi: nima qilinishi va «Tasdiqlash / Bekor qilish» tugmalari (faqat oxirgi javobda faol). */
function Pending({ items, active, onAnswer }: { items: AgentPending[]; active: boolean; onAnswer: (yes: boolean) => void }) {
  return (
    <div className="mt-2 rounded-lg border border-amber-300/60 bg-amber-50/70 p-3 text-xs dark:border-amber-500/30 dark:bg-amber-500/10">
      <div className="mb-1.5 flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
        <ShieldCheck className="h-3.5 w-3.5" /> Tasdiqlang — quyidagilar bajariladi:
      </div>
      <ul className="list-disc space-y-0.5 pl-5 text-foreground">
        {items.map((it, i) => (
          <li key={i}>
            {it.summary}
            {it.details?.length ? (
              <ol className="mt-1.5 max-h-72 list-none space-y-1.5 overflow-y-auto rounded-md bg-background/70 p-2">
                {it.details.map((d, j) => (
                  <li key={j} className="whitespace-pre-wrap break-words leading-5">
                    {d}
                  </li>
                ))}
              </ol>
            ) : null}
          </li>
        ))}
      </ul>
      {active ? (
        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            onClick={() => onAnswer(true)}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Ha, tasdiqlayman
          </button>
          <button
            type="button"
            onClick={() => onAnswer(false)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-3 py-1.5 text-xs hover:bg-secondary"
          >
            Bekor qilish
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Credentials({ rows }: { rows: NonNullable<AgentAction['credentials']> }) {
  const [copied, setCopied] = useState(false);
  const [copiedRow, setCopiedRow] = useState<string | null>(null);
  const copyRow = (r: (typeof rows)[number]) => {
    void navigator.clipboard.writeText(`${r.name}\nLogin: ${r.login}\nParol: ${r.password}`);
    setCopiedRow(r.login);
    setTimeout(() => setCopiedRow((v) => (v === r.login ? null : v)), 2000);
  };
  const text = rows.map((r) => `${r.name} — Login: ${r.login} — Parol: ${r.password}`).join('\n');
  return (
    <div className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs leading-snug text-amber-700 dark:text-amber-400">
          Login va vaqtinchalik parol faqat hozir ko‘rsatiladi — nusxa olib talabalarga bering. Birinchi kirishda parol
          almashtiriladi.
        </p>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(text);
            setCopied(true);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-1 text-xs hover:bg-secondary"
        >
          <Copy className="h-3 w-3" /> {copied ? 'Nusxa olindi' : 'Nusxa olish'}
        </button>
        <button
          type="button"
          onClick={() =>
            void downloadXlsx(
              `talabalar-loginlari-${new Date().toISOString().slice(0, 10)}`,
              ['№', 'F.I.Sh.', 'Login', 'Vaqtinchalik parol'],
              rows.map((r, i) => [String(i + 1), r.name, r.login, r.password]),
              'Loginlar',
            )
          }
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-1 text-xs hover:bg-secondary"
        >
          <FileSpreadsheet className="h-3 w-3 text-primary" /> Excel
        </button>
      </div>
      <ul className="mt-2 space-y-1.5">
        {rows.map((r, i) => (
          <li key={r.login} className="rounded-md bg-background/70 px-2.5 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {rows.length > 1 ? `${i + 1}. ` : ''}
                {r.name}
              </span>
              <button
                type="button"
                onClick={() => copyRow(r)}
                title="Shu talabaning login va parolini nusxalash"
                aria-label={`${r.name}: login va parolni nusxalash`}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] hover:bg-secondary',
                  copiedRow === r.login ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {copiedRow === r.login ? <CheckCircle2 className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copiedRow === r.login ? 'Nusxalandi' : 'Nusxa'}
              </button>
            </div>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
              <dt className="text-muted-foreground">Login</dt>
              <dd className="break-all font-mono text-foreground">{r.login}</dd>
              <dt className="text-muted-foreground">Parol</dt>
              <dd className="break-all font-mono text-foreground">{r.password}</dd>
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Actions({ actions }: { actions: AgentAction[] }) {
  if (!actions.length) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {actions.map((a, i) => (
        <div
          key={i}
          className={cn(
            'rounded-lg border px-3 py-2 text-sm',
            a.ok ? 'border-primary/30 bg-primary/5' : 'border-destructive/30 bg-destructive/5',
          )}
        >
          <div className="flex items-start gap-2">
            {a.ok ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            ) : (
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            )}
            <span className="flex-1">{a.summary}</span>
            {a.href ? (
              <Link href={a.href} className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline">
                Ochish <ExternalLink className="h-3 w-3" />
              </Link>
            ) : null}
          </div>
          {a.credentials?.length ? <Credentials rows={a.credentials} /> : null}
          {!a.credentials && a.credentialsCount ? (
            <p className="mt-1 text-xs text-muted-foreground">Parollar xavfsizlik uchun saqlanmaydi (faqat yaratilgan paytda ko‘rsatilgan).</p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/**
 * Ustoz va admin uchun AI: savol-javob va platformada amallar (dars, topshiriq, test, guruh, talabalar).
 * «PedResearch Lab chat»dagi «AI yordamchi» suhbatida ko‘rsatiladi; `header` — suhbat sarlavhasi.
 */
export function AgentChat({ header }: { header: (tools: React.ReactNode) => React.ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['agent', 'latest'], queryFn: agentApi.latest });
  const [usageOpen, setUsageOpen] = useState(false);
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [docs, setDocs] = useState<Array<AgentDocument & { preview?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const insertSticker = (e: string) => {
    const el = inputRef.current;
    const at = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    setText((t) => t.slice(0, at) + e + t.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + e.length, at + e.length);
    });
  };
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (data) {
      setMessages(data.messages);
      setConversationId(data.conversationId);
    }
  }, [data]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  // matnni yozgan sari maydon balandligi o'sadi (1 qatordan 8 qatorgacha)
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
    el.style.overflowY = el.scrollHeight > 192 ? 'auto' : 'hidden';
  }, [text]);

  const attach = async (files: FileList | File[] | null) => {
    if (!files?.length) return;
    setErr(null);
    setUploading(true);
    try {
      for (const f of [...files].slice(0, MAX_FILES - docs.length)) {
        if (f.size > MAX_FILE_BYTES) {
          setErr(`«${f.name}» 5 MB dan katta — kichikroq fayl yuboring`);
          continue;
        }
        const d = await agentApi.file(f);
        const preview = URL.createObjectURL(f);
        setDocs((prev) => [...prev, { ...d, preview }]);
      }
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setUploading(false);
    }
  };

  const send = async (quick?: string) => {
    const message = (quick ?? text).trim();
    if ((!message && !docs.length) || busy) return;
    setErr(null);
    setBusy(true);
    const now = new Date().toISOString();
    const mine: AgentMessage = {
      id: `local-${now}`,
      role: 'user',
      content: message || (docs.every((d) => d.kind === 'image') ? '(rasm yuborildi)' : '(fayl yuborildi)'),
      tokens: 0,
      actions: [],
      documents: docs.filter((d) => d.kind !== 'image' && !d.fileId).map((d) => d.name),
      files: docs
        .filter((d) => d.kind !== 'image' && d.fileId)
        .map((d) => ({ name: d.name, url: d.preview ?? '', size: d.size ?? 0, mime: d.mime ?? '' })),
      images: docs.filter((d) => d.kind === 'image' && d.preview).map((d) => ({ name: d.name, url: d.preview! })),
      createdAt: now,
    };
    setMessages((m) => [...m, mine]);
    const draft = text;
    if (!quick) setText('');
    const sentDocs = quick ? [] : docs;
    if (!quick) setDocs([]);
    try {
      const res = await agentApi.run({
        message,
        conversationId,
        documents: sentDocs.some((d) => d.kind !== 'image')
          ? sentDocs
              .filter((d) => d.kind !== 'image')
              .map((d) => ({ name: d.name, text: d.text, fileId: d.fileId, size: d.size, mime: d.mime }))
          : undefined,
        images: sentDocs.some((d) => d.kind === 'image')
          ? sentDocs.filter((d) => d.kind === 'image' && d.imageId).map((d) => ({ name: d.name, id: d.imageId! }))
          : undefined,
      });
      setConversationId(res.conversationId);
      setMessages((m) => [
        ...m,
        {
          id: `local-r-${Date.now()}`,
          role: 'assistant',
          content: res.reply,
          tokens: res.tokens,
          actions: res.actions,
          documents: [],
          pending: res.pending,
          createdAt: new Date().toISOString(),
        },
      ]);
      void qc.invalidateQueries({ queryKey: ['agent', 'usage'] });
      if (res.actions.some((a) => a.ok)) {
        void qc.invalidateQueries({ queryKey: ['groups'] });
        void qc.invalidateQueries({ queryKey: ['learning'] });
        void qc.invalidateQueries({ queryKey: ['lessons'] });
      }
    } catch (e) {
      setErr((e as ApiError).message);
      setText(quick ? draft : message);
      if (!quick) setDocs(sentDocs);
      setMessages((m) => m.filter((x) => x.id !== mine.id));
    } finally {
      setBusy(false);
    }
  };

  const tools = (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => setUsageOpen(true)}
        title="Token sarfi"
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-secondary"
      >
        <BarChart3 className="h-4 w-4" /> <span className="hidden sm:inline">Token sarfi</span>
      </button>
    </div>
  );

  return (
    <>
      {header(tools)}
      <div className="eco-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda…
          </div>
        ) : !messages.length ? (
          <div className="space-y-2 py-4 text-sm text-muted-foreground">
            <p>
              Savol bering yoki vazifani oddiy so‘z bilan yozing — men o‘zim bajaraman: ma’ruza faylidan dars yarataman
              (nazariya, topshiriq, test), guruh ochaman, talabalarni qo‘shaman. Masalan:
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {EXAMPLES.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setText(e.replace(/^Ma’ruza faylini biriktirib: «|»$/g, '').replace(/^«|»$/g, ''))}
                  className="rounded-xl border border-dashed px-3 py-2 text-left hover:border-primary hover:bg-primary/5"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-4 py-2.5',
                  m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-secondary/60',
                )}
              >
                {m.images?.length ? (
                  <div className={cn('mb-1.5 grid gap-1.5', m.images.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
                    {m.images.map((im) => (
                      <a key={im.url} href={im.url} target="_blank" rel="noopener noreferrer" title={im.name}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={im.url}
                          alt={im.name}
                          loading="lazy"
                          className="max-h-60 w-full rounded-xl bg-background/20 object-cover"
                        />
                      </a>
                    ))}
                  </div>
                ) : null}
                {m.files?.length ? (
                  <div className="mb-1.5 space-y-1.5">
                    {m.files.map((f) => (
                      <FileCard key={f.url || f.name} name={f.name} url={f.url} size={f.size} mime={f.mime} onPrimary={m.role === 'user'} />
                    ))}
                  </div>
                ) : null}
                {m.documents.length ? (
                  <div className="mb-1 flex flex-wrap gap-1">
                    {m.documents.map((d) => (
                      <span key={d} className="inline-flex items-center gap-1 rounded bg-background/20 px-1.5 py-0.5 text-xs">
                        <FileText className="h-3 w-3" /> {d}
                      </span>
                    ))}
                  </div>
                ) : null}
                {m.role === 'assistant' ? (
                  <Markdown source={m.content} className="chat-md text-sm text-foreground" />
                ) : (
                  <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                )}
                <Actions actions={m.actions} />
                {m.pending?.length ? (
                  <Pending
                    items={m.pending}
                    active={!busy && idx === messages.length - 1}
                    onAnswer={(yes) => void send(yes ? 'Ha, tasdiqlayman.' : 'Yo‘q, bekor qil.')}
                  />
                ) : null}
              </div>
            </div>
          ))
        )}
        {busy ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Ishlayapman… (katta fayl bo‘lsa 1–3 daqiqa)
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

      <div className="border-t border-border p-3">
        {err ? <p className="mb-2 text-sm font-medium text-destructive">{err}</p> : null}
        {docs.length ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {docs.map((d, i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-lg bg-secondary px-2 py-1 text-xs">
                {d.kind === 'image' && d.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- lokal (blob) ko'rinish
                  <img src={d.preview} alt="" className="h-8 w-8 rounded object-cover" />
                ) : /\.(xlsx|csv)$/i.test(d.name) ? (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-primary" />
                )}
                <span className="max-w-[160px] truncate">{d.name}</span>
                {d.kind === 'image' ? null : (
                  <span className="text-muted-foreground">
                    · {Math.max(1, Math.round(d.text.length / 1000))} ming belgi{d.images ? ` · ${d.images} rasm` : ''}
                    {d.truncated ? ' · qisqartirildi' : ''}
                  </span>
                )}
                <button type="button" onClick={() => setDocs((p) => p.filter((_, j) => j !== i))} aria-label="Olib tashlash">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-1">
          <button
            type="button"
            title="Fayl biriktirish: Word, Excel, PDF, .txt (5 MB gacha)"
            aria-label="Fayl biriktirish"
            onClick={() => fileRef.current?.click()}
            disabled={busy || uploading || docs.length >= MAX_FILES}
            className="rounded-lg p-2.5 hover:bg-secondary disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".docx,.xlsx,.csv,.pdf,.txt,.md"
            className="hidden"
            onChange={(e) => {
              void attach(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            title="Skrinshot yoki rasm (Ctrl+V bilan ham qo‘yish mumkin)"
            aria-label="Skrinshot yoki rasm qo‘shish"
            onClick={() => imageRef.current?.click()}
            disabled={busy || uploading || docs.length >= MAX_FILES}
            className="rounded-lg p-2.5 hover:bg-secondary disabled:opacity-50"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
          <input
            ref={imageRef}
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              void attach(e.target.files);
              e.target.value = '';
            }}
          />
          <StickerPicker disabled={busy} onPick={insertSticker} />
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
              if (!imgs.length) return;
              e.preventDefault();
              const stamp = new Date().toTimeString().slice(0, 5).replace(':', '-');
              void attach(imgs.map((f, i) => new File([f], `skrinshot-${stamp}${i ? `-${i + 1}` : ''}.png`, { type: f.type })));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder="Xabar yozing…"
            className="max-h-48 min-h-[40px] flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy || (!text.trim() && !docs.length)}
            className="rounded-lg bg-primary p-2.5 text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            aria-label="Yuborish"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
          </button>
        </div>
      </div>

      <Dialog open={usageOpen} onOpenChange={setUsageOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogTitle className="sr-only">Token sarfi</DialogTitle>
          <UsagePanel />
        </DialogContent>
      </Dialog>
    </>
  );
}
