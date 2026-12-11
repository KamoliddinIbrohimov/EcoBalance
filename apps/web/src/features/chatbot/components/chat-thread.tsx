'use client';

import type { AiMessageDto } from '@eco/shared';
import { CHATBOT_MESSAGE_MAX } from '@eco/shared';
import { Bot, Send } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

import { errorText, streamAssistant } from '@/features/assistant/api';
import { Markdown } from '@/features/assistant/markdown';
import { cn } from '@/shared/lib/cn';

import { useRefreshConversations } from '../hooks/use-chatbot';

interface ChatThreadProps {
  conversationId: string | null;
  messages: AiMessageDto[];
  onConversationCreated?: (id: string) => void;
  emptyState?: React.ReactNode;
  className?: string;
  /** Height utility for the messages area — pass e.g. "h-96" or "flex-1". */
  messagesClassName?: string;
  /** Show the AI attribution line above the input. */
  hint?: string;
  disabled?: boolean;
}

type Live = { user: string; reply: string };

/** Suhbat oynasi: javob SSE oqimida bo'lak-bo'lak keladi, to'xtatish mumkin. */
export function ChatThread({
  conversationId,
  messages,
  onConversationCreated,
  emptyState,
  className,
  messagesClassName = 'flex-1',
  hint,
  disabled = false,
}: ChatThreadProps) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const abort = useRef<AbortController | null>(null);
  const refresh = useRefreshConversations();
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const busy = !!live;

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, live]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  useEffect(() => () => abort.current?.abort(), []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (live || disabled) return;
    const content = draft.trim();
    if (!content) return;
    if (content.length > CHATBOT_MESSAGE_MAX) {
      setError(`Xabar ${CHATBOT_MESSAGE_MAX} belgidan oshmasligi kerak`);
      return;
    }

    setError(null);
    setDraft('');
    setLive({ user: content, reply: '' });
    const ctrl = new AbortController();
    abort.current = ctrl;
    let id = conversationId;
    let saved = false; // server savolni qabul qildi (meta keldi)
    try {
      await streamAssistant(
        { content, conversationId: conversationId ?? undefined, fileIds: [] },
        {
          onMeta: (e) => {
            id = e.conversationId;
            saved = true;
          },
          onDelta: (d) => setLive((l) => (l ? { ...l, reply: l.reply + d } : l)),
        },
        ctrl.signal,
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setError(errorText(err));
        if (!saved) setDraft(content);
      }
    } finally {
      abort.current = null;
      await refresh(id);
      setLive(null);
      if (id && !conversationId) onConversationCreated?.(id);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void handleSubmit(event as unknown as FormEvent);
    }
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div ref={scrollRef} className={cn('min-h-0 space-y-3 overflow-y-auto px-4 py-4', messagesClassName)}>
        {messages.length === 0 && !live
          ? (emptyState ?? (
              <div className="flex h-full items-center justify-center px-6 text-center">
                <div className="max-w-sm space-y-2">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-primary-soft text-primary">
                    <Bot className="h-5 w-5" />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Salom! Sizga qanday yordam bera olaman? Savolingizni pastdagi maydonga yozing.
                  </p>
                </div>
              </div>
            ))
          : null}

        {messages.map((message) => (
          <MessageBubble key={message.id} user={message.role === 'USER'} content={message.content} />
        ))}

        {live ? (
          <>
            <MessageBubble user content={live.user} />
            <MessageBubble user={false} content={live.reply} />
          </>
        ) : null}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-border/60 bg-card px-3 py-3">
        {error ? (
          <div role="alert" className="mb-2 rounded-lg bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
            {error}
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Xabar yozing…"
            rows={1}
            disabled={!!live || disabled}
            maxLength={CHATBOT_MESSAGE_MAX + 1}
            className="max-h-40 min-h-[40px] flex-1 resize-none rounded-xl border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-60"
          />
          {live ? (
            <button
              type="button"
              onClick={() => abort.current?.abort()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
              aria-label="To‘xtatish"
              title="To‘xtatish"
            >
              <span className="h-3 w-3 rounded-[2px] bg-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={busy || disabled || draft.trim().length === 0}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 disabled:opacity-50"
              aria-label="Yuborish"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
        {hint ? <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p> : null}
      </form>
    </div>
  );
}

function MessageBubble({ user, content }: { user: boolean; content: string }) {
  return (
    <div className={cn('flex items-start gap-2.5', user ? 'flex-row-reverse' : 'flex-row')}>
      <div
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
          user ? 'bg-primary text-primary-foreground' : 'bg-primary-soft text-primary',
        )}
      >
        {user ? <span className="text-xs font-semibold">Siz</span> : <Bot className="h-4 w-4" />}
      </div>
      <div
        className={cn(
          'max-w-[85%] break-words rounded-2xl px-3 py-2 text-sm text-foreground',
          user ? 'whitespace-pre-wrap rounded-tr-sm bg-primary/10' : 'rounded-tl-sm bg-secondary/70',
        )}
      >
        {user ? (
          content
        ) : content ? (
          <Markdown source={content} className="chat-md" />
        ) : (
          <span className="inline-flex gap-1 py-1" aria-label="Yozmoqda">
            <i className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground" />
            <i className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground [animation-delay:200ms]" />
            <i className="h-1.5 w-1.5 animate-pulse rounded-full bg-muted-foreground [animation-delay:400ms]" />
          </span>
        )}
      </div>
    </div>
  );
}
