'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { Markdown } from '@/features/assistant/markdown';
import { Dialog, DialogContent, DialogTitle } from '@/shared/components/ui/dialog';
import type { ApiError } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';

import { agentApi, type AgentAction, type AgentDocument, type AgentMessage } from './api';
import { UsagePanel } from './usage-panel';

const EXAMPLES = [
  'Ma’ruza faylini biriktirib: «Shu faylni yangi mavzu qilib joylashtir»',
  '5-darsga nazariya asosida 10 ta test savoli tuzib qo‘sh',
  '«Ekologiya-2026» guruhini yarat',
  'Guruhga talabalar qo‘sh: Karimov Aziz, Rahimova Dilnoza',
];

function Credentials({ rows }: { rows: NonNullable<AgentAction['credentials']> }) {
  const [copied, setCopied] = useState(false);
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
      </div>
      <ul className="mt-2 space-y-1.5">
        {rows.map((r, i) => (
          <li key={r.login} className="rounded-md bg-background/70 px-2.5 py-2 text-xs">
            <div className="font-medium text-foreground">
              {rows.length > 1 ? `${i + 1}. ` : ''}
              {r.name}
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
  const [docs, setDocs] = useState<AgentDocument[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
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

  const attach = async (files: FileList | null) => {
    if (!files?.length) return;
    setErr(null);
    setUploading(true);
    try {
      for (const f of [...files].slice(0, 3 - docs.length)) {
        const d = await agentApi.file(f);
        setDocs((prev) => [...prev, d]);
      }
    } catch (e) {
      setErr((e as ApiError).message);
    } finally {
      setUploading(false);
    }
  };

  const send = async () => {
    const message = text.trim();
    if ((!message && !docs.length) || busy) return;
    setErr(null);
    setBusy(true);
    const now = new Date().toISOString();
    const mine: AgentMessage = {
      id: `local-${now}`,
      role: 'user',
      content: message || '(fayl yuborildi)',
      tokens: 0,
      actions: [],
      documents: docs.map((d) => d.name),
      createdAt: now,
    };
    setMessages((m) => [...m, mine]);
    setText('');
    const sentDocs = docs;
    setDocs([]);
    try {
      const res = await agentApi.run({
        message,
        conversationId,
        documents: sentDocs.length ? sentDocs.map((d) => ({ name: d.name, text: d.text })) : undefined,
      });
      setConversationId(res.conversationId);
      setMessages((m) => [
        ...m,
        { id: `local-r-${Date.now()}`, role: 'assistant', content: res.reply, tokens: res.tokens, actions: res.actions, documents: [], createdAt: new Date().toISOString() },
      ]);
      void qc.invalidateQueries({ queryKey: ['agent', 'usage'] });
      if (res.actions.some((a) => a.ok)) {
        void qc.invalidateQueries({ queryKey: ['groups'] });
        void qc.invalidateQueries({ queryKey: ['learning'] });
        void qc.invalidateQueries({ queryKey: ['lessons'] });
      }
    } catch (e) {
      setErr((e as ApiError).message);
      setText(message);
      setDocs(sentDocs);
      setMessages((m) => m.filter((x) => x.id !== mine.id));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setMessages([]);
    setConversationId(null);
    setErr(null);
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
      <button
        type="button"
        onClick={reset}
        disabled={busy}
        title="Yangi suhbat"
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-secondary disabled:opacity-50"
      >
        <Plus className="h-4 w-4" /> <span className="hidden sm:inline">Yangi suhbat</span>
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
          messages.map((m) => (
            <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              <div
                className={cn(
                  'max-w-[85%] rounded-2xl px-4 py-2.5',
                  m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-secondary/60',
                )}
              >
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
                {m.role === 'assistant' && m.tokens ? (
                  <div className="mt-1 text-right text-[10px] text-muted-foreground">{m.tokens.toLocaleString('uz-UZ')} token</div>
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
                <FileText className="h-3.5 w-3.5 text-primary" />
                {d.name}
                <span className="text-muted-foreground">
                  · {Math.round(d.text.length / 1000)} ming belgi{d.images ? ` · ${d.images} rasm` : ''}
                  {d.truncated ? ' · qisqartirildi' : ''}
                </span>
                <button type="button" onClick={() => setDocs((p) => p.filter((_, j) => j !== i))} aria-label="Olib tashlash">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <button
            type="button"
            title="Word (.docx), .txt yoki .md fayl biriktirish"
            onClick={() => fileRef.current?.click()}
            disabled={busy || uploading || docs.length >= 3}
            className="rounded-lg p-2.5 hover:bg-secondary disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Paperclip className="h-5 w-5" />}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".docx,.txt,.md"
            className="hidden"
            onChange={(e) => {
              void attach(e.target.files);
              e.target.value = '';
            }}
          />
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
            placeholder="Savol yoki vazifani yozing… (Enter — yuborish, Shift+Enter — yangi qator)"
            className="max-h-48 min-h-[44px] flex-1 resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
