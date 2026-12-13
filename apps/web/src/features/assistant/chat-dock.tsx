'use client';

import {
  AI_FILE_MAX_BYTES,
  AI_FILES_PER_MESSAGE,
  type AiFileDto,
  type AiStatusDto,
  type MyQuestionDto,
  type TeacherStatusDto,
} from '@eco/shared';
import {
  AlertTriangle,
  Bot,
  Camera,
  Check,
  ExternalLink,
  Maximize2,
  Minimize2,
  Paperclip,
  Send,
  Smile,
  X,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { formatDateTime } from '@/shared/lib/format-date';
import { useAuthStore } from '@/shared/stores/auth-store';

import {
  OPEN_HELP_EVENT,
  TEST_EVENT,
  type TestState,
  assistantApi,
  errorText,
  questionsApi,
  streamAssistant,
  uploadChatFile,
} from './api';
import s from './chat-dock.module.css';
import { Markdown } from './markdown';

const TEST_LOCK_TEXT =
  'Siz testni boshlagansiz. PedResearch Lab AI test to‘liq topshirilgandan keyin ishlaydi — avval testni yakunlang.';
const FILE_MB = AI_FILE_MAX_BYTES / 1024 / 1024;
const AI_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,application/pdf';
const T_ACCEPT = `${AI_ACCEPT},text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document`;
const EMOJIS = ['😊', '👍', '🙏', '🤔', '😅', '❤️', '🌱', '🌍', '💧', '🌳', '♻️', '🐝', '✅', '❓', '📎', '🔥'];

type Tab = 'ai' | 'teacher';
type Msg = { id?: string; role: 'user' | 'assistant'; content: string; files: AiFileDto[] };

/** URL'dan joriy mavzu: /learning/<mavzu-id>… */
function lessonOf(path: string | null): string | undefined {
  const m = /\/learning\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(path ?? '');
  return m?.[1];
}

const fmtDateTime = (iso: string) => formatDateTime(new Date(iso));

/** "5 daqiqa oldin" */
function ago(iso: string | null): string {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(1, m)} daqiqa oldin`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} soat oldin`;
  return fmtDateTime(iso);
}

const fmtSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const extOf = (name: string) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] ?? 'fayl').toUpperCase();
const kindOf = (name: string, mime?: string) =>
  mime === 'application/pdf' || /\.pdf$/i.test(name) ? 'pdf' : mime?.startsWith('text/') || /\.txt$/i.test(name) ? 'txt' : 'doc';

/* ---------- biriktirmalar: rasm 2 MB ga sig'guncha siqiladi; skrinshot — ekran yoki tabdan bitta kadr ---------- */
async function shrink(file: File, side: number, q: number): Promise<File> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));
  return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' }) : file;
}

async function fitFile(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    if (file.size > AI_FILE_MAX_BYTES) throw new Error(`«${file.name}» ${FILE_MB} MB dan katta. Kichikroq fayl tanlang.`);
    return file;
  }
  let f = file;
  for (const [side, q] of [[2000, 0.85], [1600, 0.8], [1280, 0.72], [1000, 0.65]] as const) {
    if (f.size <= AI_FILE_MAX_BYTES) break;
    f = await shrink(f, side, q);
  }
  if (f.size > AI_FILE_MAX_BYTES) throw new Error(`Rasm ${FILE_MB} MB ga sig‘madi. Kichikroq rasm tanlang.`);
  return f;
}

const canCapture = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

async function captureScreen(): Promise<File | null> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
    preferCurrentTab: true,
  } as DisplayMediaStreamOptions);
  try {
    const v = document.createElement('video');
    v.srcObject = stream;
    v.muted = true;
    await v.play();
    await new Promise((r) => setTimeout(r, 350));
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
    return blob ? new File([blob], `skrinshot-${stamp}.png`, { type: 'image/png' }) : null;
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}

type Pending = { key: string; name: string; preview: string | null; pct: number; ref?: AiFileDto; error?: string };

/** Biriktirmalar holati: tanlash, joylashtirish (Ctrl+V), skrinshot, yuklash. */
function useAttachments(accept: string, setHidden: (h: boolean) => void) {
  const [items, setItems] = useState<Pending[]>([]);
  const [err, setErr] = useState<string | null>(null);
  // rasm siqilayotgan payt ham «yuklanmoqda» — aks holda xabar rasmsiz ketib qoladi
  const [prepping, setPrepping] = useState(0);
  const count = useRef(0);
  count.current = items.length;

  const add = useCallback(
    async (files: File[]) => {
      setErr(null);
      setPrepping((n) => n + 1);
      try {
        for (const raw of files) {
          if (!accept.split(',').includes(raw.type)) {
            setErr(`Bu turdagi faylni yuborib bo‘lmaydi (rasm, PDF${accept.includes('msword') ? ', Word yoki matn)' : ')'}`);
            continue;
          }
          if (count.current >= AI_FILES_PER_MESSAGE) {
            setErr(`Ko‘pi bilan ${AI_FILES_PER_MESSAGE} ta fayl`);
            break;
          }
          let file: File;
          try {
            file = await fitFile(raw);
          } catch (e) {
            setErr((e as Error).message);
            continue;
          }
          const key = Math.random().toString(36).slice(2);
          const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
          count.current += 1;
          setItems((a) => [...a, { key, name: file.name, preview, pct: 0 }]);
          uploadChatFile(file, (pct) => setItems((a) => a.map((x) => (x.key === key ? { ...x, pct } : x))))
            .then((ref) => setItems((a) => a.map((x) => (x.key === key ? { ...x, ref, pct: 100 } : x))))
            .catch((e) => setItems((a) => a.map((x) => (x.key === key ? { ...x, error: errorText(e) } : x))));
        }
      } finally {
        setPrepping((n) => n - 1);
      }
    },
    [accept],
  );
  const remove = (key: string) =>
    setItems((a) => {
      const x = a.find((i) => i.key === key);
      if (x?.preview) URL.revokeObjectURL(x.preview);
      return a.filter((i) => i.key !== key);
    });
  const clear = () =>
    setItems((a) => {
      a.forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
      return [];
    });
  const shot = async () => {
    setErr(null);
    setHidden(true);
    await new Promise((r) => setTimeout(r, 250));
    try {
      const f = await captureScreen();
      if (f) await add([f]);
    } catch (e) {
      if ((e as DOMException)?.name !== 'NotAllowedError') setErr('Skrinshot olinmadi. Ctrl+V bilan rasm joylashtirib ko‘ring.');
    } finally {
      setHidden(false);
    }
  };
  const uploading = prepping > 0 || items.some((x) => !x.ref && !x.error);
  const refs = items.flatMap((x) => (x.ref ? [x.ref] : []));
  return { items, err, add, remove, clear, shot, uploading, refs };
}
type Attachments = ReturnType<typeof useAttachments>;

const BotAva = () => (
  <span className={s.ava} aria-hidden="true">
    <Bot size={16} />
  </span>
);

function TeacherAva({ t }: { t: TeacherStatusDto | null }) {
  return (
    <span className={`${s.ava} ${s.avaT}`} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {t?.avatarUrl ? <img src={t.avatarUrl} alt="" /> : (t?.fullName.trim()[0] ?? 'U')}
    </span>
  );
}

const Me = () => (
  <span className={s.me} aria-hidden="true">
    Siz
  </span>
);

/** Xabar holati: ✓ — yuborildi, ✓✓ — ustoz o'qidi. */
const Ticks = ({ read }: { read: boolean }) => (
  <span className={s.ticks} data-read={read} title={read ? 'Ustoz o‘qidi' : 'Yuborildi'}>
    {read ? '✓✓' : '✓'}
  </span>
);

/** Xabarga biriktirilgan fayllar: rasm — kichik rasm, boshqasi — fayl kartochkasi. */
function Files({ files }: { files?: AiFileDto[] }) {
  if (!files?.length) return null;
  return (
    <div className={s.files}>
      {files.map((f) =>
        f.mime.startsWith('image/') && f.url ? (
          <a key={f.id} href={f.url} target="_blank" rel="noopener noreferrer" className={s.thumb} title={f.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.url} alt={f.name} loading="lazy" />
          </a>
        ) : (
          <a
            key={f.id}
            href={f.url ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className={s.fileCard}
            title={`${f.name} — ochish`}
          >
            <span className={s.fileIco} data-kind={kindOf(f.name, f.mime)}>
              {extOf(f.name)}
            </span>
            <span className={s.fileMeta}>
              <b>{f.name}</b>
              <small>
                {extOf(f.name)} · {fmtSize(f.size)}
              </small>
            </span>
            <ExternalLink size={15} />
          </a>
        ),
      )}
    </div>
  );
}

/**
 * Suzuvchi yordam oynasi (pastki o'ng burchak): «AI yordamchi» (faqat ekologiya fani mavzulari
 * doirasida) va talabalar uchun «Ustozga savol» (ustoz onlayn holati bilan).
 * Rasm, fayl va skrinshot — 2 MB gacha. Birinchi kirishda oyna o'zi ochilib tanishtiradi.
 */
export function ChatDock() {
  const path = usePathname();
  const lessonId = lessonOf(path);
  const user = useAuthStore((st) => st.user);
  const isStudent = !!user?.roles.includes('STUDENT');
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [tab, setTab] = useState<Tab>('ai');
  const [unread, setUnread] = useState(0);
  const [teacher, setTeacher] = useState<TeacherStatusDto | null>(null);
  const [welcome, setWelcome] = useState(false);
  // test sahifasi ochiq (u xabar beradi) yoki server aytadi: test boshlangan, hali topshirilmagan
  const [testPage, setTestPage] = useState(false);
  const [serverLock, setServerLock] = useState(false);
  const inTest = testPage || serverLock;
  const welcomeKey = user ? `eco_welcome_${user.id}` : null;

  useEffect(() => {
    try {
      setBig(localStorage.getItem('eco-chat-big') === '1');
    } catch {
      /* */
    }
  }, []);
  const toggleBig = () =>
    setBig((v) => {
      try {
        localStorage.setItem('eco-chat-big', v ? '0' : '1');
      } catch {
        /* */
      }
      return !v;
    });

  // birinchi kirish: xush kelibsiz (faqat talaba)
  useEffect(() => {
    if (!welcomeKey || !isStudent) return;
    let seen = true;
    try {
      seen = !!localStorage.getItem(welcomeKey);
    } catch {
      /* */
    }
    if (!seen) {
      setWelcome(true);
      setTab('ai');
      setOpen(true);
    }
  }, [welcomeKey, isStudent]);
  // Tashqaridan ochish (masalan bosh sahifadagi «Ustozga savol» tugmasi).
  useEffect(() => {
    const on = (e: Event) => {
      const want = (e as CustomEvent<Tab>).detail;
      setTab(want === 'teacher' && isStudent ? 'teacher' : 'ai');
      setOpen(true);
    };
    window.addEventListener(OPEN_HELP_EVENT, on);
    return () => window.removeEventListener(OPEN_HELP_EVENT, on);
  }, [isStudent]);
  const doneWelcome = useCallback(() => {
    setWelcome(false);
    try {
      if (welcomeKey) localStorage.setItem(welcomeKey, '1');
    } catch {
      /* */
    }
  }, [welcomeKey]);

  const syncLock = useCallback(() => {
    if (!isStudent) return;
    assistantApi
      .status()
      .then((st) => setServerLock(st.inTest))
      .catch(() => {
        /* */
      });
  }, [isStudent]);

  useEffect(() => {
    if (!isStudent) return;
    const on = (e: Event) => {
      const d = (e as CustomEvent<TestState>).detail;
      setTestPage(!!d);
      (d ? assistantApi.lock(d.quizId, d.started) : assistantApi.unlock()).then(syncLock).catch(() => {
        /* */
      });
    };
    window.addEventListener(TEST_EVENT, on);
    return () => window.removeEventListener(TEST_EVENT, on);
  }, [isStudent, syncLock]);
  // test topshirilgach (yoki boshqa sahifaga o'tganda) qulf holatini qayta so'rash
  useEffect(() => {
    syncLock();
  }, [path, syncLock]);
  useEffect(() => {
    if (open) syncLock();
  }, [open, syncLock]);

  // ustoz javoblari va onlayn holati — har daqiqada
  const poll = useCallback(() => {
    if (!isStudent) return;
    questionsApi
      .mine()
      .then((r) => setUnread(r.unread))
      .catch(() => {
        /* */
      });
    questionsApi
      .teacher()
      .then(setTeacher)
      .catch(() => {
        /* */
      });
    syncLock();
  }, [isStudent, syncLock]);
  useEffect(() => {
    poll();
    const t = setInterval(() => {
      if (!document.hidden) poll();
    }, 60_000);
    return () => clearInterval(t);
  }, [poll]);

  const close = useCallback(() => {
    setOpen(false);
    if (welcome) doneWelcome();
  }, [welcome, doneWelcome]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, close]);

  // /chatbot sahifasining o'zi to'liq suhbat oynasi — suzuvchi tugma u yerda kerak emas.
  // Yordam oynasi faqat talabalar uchun; ustoz va admin «PedResearch Lab chat»dan foydalanadi.
  if (!user || !isStudent || path?.startsWith('/chat')) return null;

  const onTeacher = isStudent && tab === 'teacher';
  const tOnline = !!teacher?.online;
  const sub = !onTeacher
    ? inTest
      ? 'Test tugaguncha kutadi'
      : 'Mavzular bo‘yicha yordam'
    : tOnline
      ? 'Ustoz hozir onlayn'
      : teacher?.lastSeenAt
        ? `Ustoz oxirgi marta ${ago(teacher.lastSeenAt)}`
        : 'Javob shu yerda keladi';

  return (
    <div className={s.dock}>
      <section
        className={s.win}
        data-open={open && !hidden}
        data-big={big}
        aria-hidden={!open}
        aria-label="Yordam oynasi"
      >
        <header className={s.head}>
          <span className={s.headAva}>
            {onTeacher ? <TeacherAva t={teacher} /> : <Bot size={20} />}
            {(!onTeacher && !inTest) || (onTeacher && tOnline) ? <i className={s.headDot} aria-hidden="true" /> : null}
          </span>
          <div className={s.headTxt}>
            <b>{onTeacher ? (teacher?.fullName ?? 'Ustozga savol') : 'PedResearch Lab AI'}</b>
            <span>{sub}</span>
          </div>
          <button
            type="button"
            className={`${s.headBtn} ${s.sizeBtn}`}
            onClick={toggleBig}
            aria-label={big ? 'Kichraytirish' : 'Kattalashtirish'}
            title={big ? 'Kichraytirish' : 'Kattalashtirish'}
            aria-pressed={big}
          >
            {big ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button type="button" className={s.headBtn} onClick={close} aria-label="Yopish">
            <X size={18} />
          </button>
        </header>
        {isStudent ? (
          <div className={s.tabs} role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'ai'} className={s.tab} onClick={() => setTab('ai')}>
              PedResearch Lab AI
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'teacher'}
              className={s.tab}
              onClick={() => setTab('teacher')}
            >
              Ustozga savol
              {tOnline ? <i className={s.onDot} title="Ustoz onlayn" /> : null}
              {unread ? <span className={s.dot}>{unread}</span> : null}
            </button>
          </div>
        ) : null}
        {open ? (
          onTeacher ? (
            <TeacherTab lessonId={lessonId} teacher={teacher} onSeen={() => setUnread(0)} setHidden={setHidden} />
          ) : (
            <AiTab
              lessonId={lessonId}
              inTest={inTest}
              isStudent={isStudent}
              welcome={welcome ? user.firstName : null}
              onWelcomeDone={doneWelcome}
              setHidden={setHidden}
            />
          )
        ) : null}
      </section>
      <button
        type="button"
        className={s.fab}
        data-open={open}
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={open ? 'Yordam oynasini yopish' : isStudent ? 'Yordam: AI va ustozga savol' : 'PedResearch Lab AI'}
        aria-expanded={open}
      >
        <span key={open ? 'x' : 'bot'} className={s.fabIco}>
          {open ? <X size={24} /> : <Bot size={26} />}
        </span>
        {!open ? (
          unread ? (
            <span className={s.badge} aria-label={`${unread} ta yangi javob`}>
              {unread}
            </span>
          ) : (
            <span className={s.online} aria-hidden="true" />
          )
        ) : null}
      </button>
    </div>
  );
}

function EmojiButton({ disabled, onPick }: { disabled?: boolean; onPick: (e: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  return (
    <div ref={ref} style={{ display: 'contents' }}>
      <button
        type="button"
        className={s.tool}
        disabled={disabled}
        aria-expanded={open}
        aria-label="Emoji"
        title="Emoji"
        onClick={() => setOpen((v) => !v)}
      >
        <Smile size={18} />
      </button>
      {open ? (
        <div className={s.emojis} role="listbox" aria-label="Emoji">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                onPick(e);
                setOpen(false);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Composer({
  value,
  onChange,
  onSend,
  disabled,
  busy,
  onStop,
  placeholder,
  label,
  max,
  att,
  accept,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  disabled?: boolean;
  busy?: boolean;
  onStop?: () => void;
  placeholder: string;
  label: string;
  max: number;
  att: Attachments;
  accept: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const ready = !!(value.trim() || att.refs.length) && !att.uploading;
  // matnga qarab o'sadi (120px gacha); skrol faqat undan oshganda chiqadi
  useLayoutEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const h = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(h, 120)}px`;
    el.style.overflowY = h > 120 ? 'auto' : 'hidden';
  }, [value]);
  const insert = (e: string) => {
    const el = taRef.current;
    const at = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? at;
    onChange(value.slice(0, at) + e + value.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + e.length, at + e.length);
    });
  };
  return (
    <>
      {att.items.length ? (
        <div className={s.pend}>
          {att.items.map((x) => (
            <div key={x.key} className={s.pendItem} data-error={!!x.error} title={x.error ?? x.name}>
              {x.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={x.preview} alt="" />
              ) : (
                <span className={s.pendName}>
                  <span className={s.fileIco} data-kind={kindOf(x.name)}>
                    {extOf(x.name)}
                  </span>
                  {x.name}
                </span>
              )}
              {!x.ref && !x.error ? <span className={s.pendBar} style={{ width: `${x.pct}%` }} /> : null}
              {x.error ? <span className={s.pendErr}>!</span> : null}
              <button type="button" onClick={() => att.remove(x.key)} aria-label="Olib tashlash">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      {att.err ? (
        <div className={s.warn} role="alert">
          <AlertTriangle size={16} />
          {att.err}
        </div>
      ) : null}
      <form
        className={s.composer}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSend();
        }}
      >
        <input
          ref={fileRef}
          type="file"
          hidden
          multiple
          accept={accept}
          onChange={(e) => {
            void att.add([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
        <div className={s.tools}>
          <EmojiButton disabled={disabled} onPick={insert} />
          <button
            type="button"
            className={s.tool}
            onClick={() => fileRef.current?.click()}
            disabled={disabled}
            title={`Rasm yoki fayl (${FILE_MB} MB gacha)`}
            aria-label="Fayl biriktirish"
          >
            <Paperclip size={18} />
          </button>
          {canCapture() ? (
            <button
              type="button"
              className={s.tool}
              onClick={() => void att.shot()}
              disabled={disabled}
              title="Ekranni rasmga olish (skrinshot)"
              aria-label="Skrinshot"
            >
              <Camera size={18} />
            </button>
          ) : null}
        </div>
        <textarea
          ref={taRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={1}
          maxLength={max}
          disabled={disabled}
          aria-label={label}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              if (ready) onSend();
            }
          }}
          onPaste={(e) => {
            const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
            if (imgs.length) {
              e.preventDefault();
              void att.add(imgs);
            }
          }}
        />
        {busy && onStop ? (
          <button type="button" className={s.send} onClick={onStop} aria-label="To‘xtatish">
            <span className={s.stopSq} />
          </button>
        ) : (
          <button type="submit" className={s.send} disabled={disabled || !ready} aria-label="Yuborish">
            <Send size={18} />
          </button>
        )}
      </form>
    </>
  );
}

function AiTab({
  lessonId,
  inTest,
  isStudent,
  welcome,
  onWelcomeDone,
  setHidden,
}: {
  lessonId?: string;
  inTest: boolean;
  isStudent: boolean;
  welcome: string | null;
  onWelcomeDone: () => void;
  setHidden: (h: boolean) => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [status, setStatus] = useState<AiStatusDto | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const att = useAttachments(AI_ACCEPT, setHidden);

  const refreshStatus = useCallback(() => {
    assistantApi
      .status()
      .then(setStatus)
      .catch(() => {
        /* */
      });
  }, []);

  useEffect(() => {
    const c = new AbortController();
    assistantApi
      .dock(c.signal)
      .then((d) => {
        setConversationId(d.conversationId);
        setMsgs(
          d.messages.map((m) => ({
            id: m.id,
            role: m.role === 'USER' ? 'user' : 'assistant',
            content: m.content,
            files: m.files,
          })),
        );
      })
      .catch(() => {
        /* */
      });
    assistantApi
      .status(c.signal)
      .then(setStatus)
      .catch(() => {
        /* */
      });
    return () => {
      c.abort();
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [msgs]);

  const send = async (preset?: string) => {
    const q = (preset ?? text).trim();
    const files = preset ? [] : att.refs;
    if ((!q && !files.length) || busy || inTest || att.uploading) return;
    if (welcome !== null) onWelcomeDone();
    setText('');
    setErr(null);
    setBusy(true);
    if (!preset) att.clear();
    setMsgs((m) => [...m, { role: 'user', content: q, files }, { role: 'assistant', content: '', files: [] }]);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      await streamAssistant(
        { content: q, conversationId: conversationId ?? undefined, lessonId: lessonId ?? null, fileIds: files.map((f) => f.id) },
        {
          onMeta: (e) => setConversationId(e.conversationId),
          onDelta: (d) =>
            setMsgs((m) => {
              const c = m.slice();
              const last = c[c.length - 1]!;
              c[c.length - 1] = { ...last, content: last.content + d };
              return c;
            }),
        },
        ctrl.signal,
      );
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) {
        setErr(errorText(e));
        setMsgs((m) => (m[m.length - 1]?.role === 'assistant' && !m[m.length - 1]!.content ? m.slice(0, -1) : m));
      }
    } finally {
      setBusy(false);
      abort.current = null;
      refreshStatus();
    }
  };

  const clear = async () => {
    if (conversationId) await assistantApi.clear(conversationId).catch(() => undefined);
    setConversationId(null);
    setMsgs([]);
  };

  const chips = isStudent
    ? [
        'Bu darsni qisqacha tushuntirib bering',
        'Asosiy atamalarni izohlab bering',
        'Platformadan qanday foydalanaman?',
        'Topshiriqni qanday yuboraman?',
      ]
    : [
        'Dars uchun 5 ta nazorat savoli tuzing',
        'Darsni boshlash uchun qiziqarli savol bering',
        'Platformada guruhga test qanday biriktiriladi?',
      ];

  return (
    <>
      <div className={s.list} ref={list}>
        {welcome !== null ? (
          <Welcome name={welcome} onDone={onWelcomeDone} />
        ) : (
          <div className={s.row}>
            <BotAva />
            <div className={s.bot}>
              {isStudent
                ? 'Salom! Ekologiya fani mavzulari yoki platformadan foydalanish bo‘yicha savolingizni yozing — dars materiallari asosida tushuntirib beraman. Rasm yoki skrinshot ham yuborishingiz mumkin. Test javoblarini aytmayman va fan doirasidan tashqari savollarga javob bermayman.'
                : 'Salom! Dars rejasi, savollar tuzish yoki platformadan foydalanish bo‘yicha yordam beraman. Dars sahifasida bo‘lsangiz, o‘sha dars materialidan foydalanaman.'}
            </div>
          </div>
        )}
        {status && !status.enabled ? (
          <div className={s.note}>
            <AlertTriangle size={18} />
            <p>
              PedResearch Lab AI hali ulanmagan.
              {isStudent ? ' Savolingizni «Ustozga savol» bo‘limida yozing.' : ' Sozlamalar → AI bo‘limida kalitni kiriting.'}
            </p>
          </div>
        ) : null}
        {!msgs.length ? (
          status?.enabled ? (
            <div className={s.chips}>
              {chips.map((x) => (
                <button key={x} type="button" className={s.chip} onClick={() => void send(x)} disabled={inTest || busy}>
                  {x}
                </button>
              ))}
            </div>
          ) : null
        ) : (
          msgs.map((m, i) =>
            m.role === 'user' ? (
              <div key={m.id ?? i} className={`${s.row} ${s.rowMe}`}>
                <div className={s.mine}>
                  <Files files={m.files} />
                  {m.content}
                </div>
                <Me />
              </div>
            ) : (
              <div key={m.id ?? i} className={s.row}>
                <BotAva />
                <div className={s.bot}>
                  {m.content ? (
                    <Markdown source={m.content} className={s.md} />
                  ) : (
                    <span className={s.typing} aria-label="Yozmoqda">
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </div>
              </div>
            ),
          )
        )}
      </div>
      {inTest ? (
        <div className={s.lockNote} role="status">
          <AlertTriangle size={18} />
          <span>{TEST_LOCK_TEXT}</span>
        </div>
      ) : null}
      {err ? (
        <div className={s.warn} role="alert">
          <AlertTriangle size={16} />
          {err}
        </div>
      ) : null}
      <div className={s.meta}>
        <span>{status?.enabled ? `Bugun yana ${status.remaining} ta savol · fayl ${FILE_MB} MB gacha` : ''}</span>
        {msgs.length && !busy ? (
          <button type="button" className={s.link} onClick={() => void clear()}>
            Suhbatni tozalash
          </button>
        ) : null}
      </div>
      <Composer
        value={text}
        onChange={setText}
        onSend={() => void send()}
        disabled={inTest || (status ? !status.enabled : false)}
        busy={busy}
        onStop={() => abort.current?.abort()}
        placeholder={inTest ? 'Testni topshirgach yozing' : 'Savolingizni yozing…'}
        label="AI ga savol"
        max={2000}
        att={att}
        accept={AI_ACCEPT}
      />
    </>
  );
}

/** Birinchi kirish: xush kelibsiz va platforma haqida qisqacha. */
function Welcome({ name, onDone }: { name: string; onDone: () => void }) {
  return (
    <div className={s.row}>
      <BotAva />
      <div className={`${s.bot} ${s.welcome}`}>
        <b className={s.wTitle}>Xush kelibsiz{name ? `, ${name}` : ''}! 👋</b>
        <p>
          <b>PedResearch Lab</b> — ekologiya bo‘yicha o‘quv platformasi. Bu yerda:
        </p>
        <ol className={s.wSteps}>
          <li>
            <b>Darslar</b> — mavzular: nazariya, video, topshiriq va test
          </li>
          <li>
            <b>Topshiriqlar</b> — bajarib, ustozga yuborasiz
          </li>
          <li>
            <b>Video darslar</b> — barcha video darsliklar bir joyda
          </li>
          <li>
            <b>Natijalarim</b> — baholar va o‘sishingiz
          </li>
        </ol>
        <p>
          Savol tug‘ilsa — shu oynada men (AI) javob beraman, yoki «Ustozga savol» bo‘limida ustozingizga yozasiz. Rasm va
          skrinshot ham yuborsa bo‘ladi.
        </p>
        <p className={s.wHint}>
          Platformadan qanday foydalanishni bilmasangiz, «Platformadan qanday foydalanaman?» deb yozing. Test yechayotganingizda
          men javob bermayman — test topshirilgach yana yordam beraman.
        </p>
        <button type="button" className={s.wBtn} onClick={onDone}>
          Tushunarli, boshladik!
        </button>
      </div>
    </div>
  );
}

function TeacherTab({
  lessonId,
  teacher,
  onSeen,
  setHidden,
}: {
  lessonId?: string;
  teacher: TeacherStatusDto | null;
  onSeen: () => void;
  setHidden: (h: boolean) => void;
}) {
  const [items, setItems] = useState<MyQuestionDto[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const att = useAttachments(T_ACCEPT, setHidden);

  const load = useCallback(
    () =>
      questionsApi
        .mine()
        .then((r) => {
          setItems([...r.items].reverse()); // eskisi tepada, yangisi pastda — chat kabi
          if (r.unread)
            questionsApi
              .seen()
              .then(onSeen)
              .catch(() => {
                /* */
              });
        })
        .catch((e) => setErr(errorText(e))),
    [onSeen],
  );
  useEffect(() => {
    void load();
  }, [load]);
  // ochiq turganda ✓✓ va ustoz javobi o'z-o'zidan yangilanadi
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 20_000);
    return () => clearInterval(t);
  }, [load]);
  const lastKey = items ? `${items.length}:${items.filter((x) => x.reply).length}` : '';
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [lastKey]);

  /** javobdagi iqtibos bosilsa — savolga o'tib, qisqa yoritiladi */
  const jump = (id: string) => {
    const el = document.getElementById(`q-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove(s.flash!);
    void el.offsetWidth;
    el.classList.add(s.flash!);
  };

  const send = async () => {
    const q = text.trim();
    if ((q.length < 3 && !att.refs.length) || busy || att.uploading) return;
    setBusy(true);
    setErr(null);
    setSent(false);
    try {
      await questionsApi.ask({ body: q, lessonId: lessonId ?? null, fileIds: att.refs.map((f) => f.id) });
      setText('');
      att.clear();
      setSent(true);
      await load();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={s.list} ref={list}>
        <div className={s.row}>
          <TeacherAva t={teacher} />
          <div className={s.bot}>
            {teacher
              ? `${teacher.online ? 'Ustoz hozir onlayn — ' : ''}Savolingizni yozing, rasm yoki fayl ham biriktirishingiz mumkin. Ustoz javobi shu yerda paydo bo‘ladi, yangi javob kelganda tugmada belgi chiqadi.`
              : 'Siz hali guruhga biriktirilmagansiz — ustozga savol yuborish uchun ustozingiz sizni guruhga qo‘shishi kerak.'}
          </div>
        </div>
        {items === null ? (
          <p className={s.pending}>Yuklanmoqda…</p>
        ) : (
          items.map((q) => (
            <div key={q.id} className={s.thread}>
              {/* Ustozning o'zi yozgan xabari: talaba savoli yo'q — faqat ustoz pufagi. */}
              {!q.body.trim() && q.files.length === 0 ? null : (
              <div className={`${s.row} ${s.rowMe}`}>
                <div className={s.mine} id={`q-${q.id}`}>
                  <Files files={q.files} />
                  {q.body}
                  <span className={s.when}>
                    {q.lesson ? `${q.lesson.orderIndex + 1}-mavzu · ` : ''}
                    {fmtDateTime(q.createdAt)}
                    <Ticks read={q.read} />
                  </span>
                </div>
                <Me />
              </div>
              )}
              {q.reply ? (
                <div className={s.row}>
                  <TeacherAva t={teacher} />
                  <div className={`${s.bot} ${s.fromT}`}>
                    {q.body.trim() || q.files.length ? (
                      <button type="button" className={s.quote} onClick={() => jump(q.id)} title="Savolga o‘tish">
                        <b>Sizning savolingizga javob</b>
                        <span>{q.body || (q.files[0] ? `📎 ${q.files[0].name}` : '')}</span>
                      </button>
                    ) : null}
                    <Markdown source={q.reply} className={s.md} />
                    {q.repliedAt ? <span className={s.when}>{fmtDateTime(q.repliedAt)}</span> : null}
                  </div>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>
      {err ? (
        <div className={s.warn} role="alert">
          <AlertTriangle size={16} />
          {err}
        </div>
      ) : null}
      {sent ? (
        <div className={s.ok}>
          <Check size={16} />
          Savol ustozga yuborildi.
        </div>
      ) : null}
      <Composer
        value={text}
        onChange={setText}
        onSend={() => void send()}
        disabled={busy || !teacher}
        placeholder="Ustozga savolingiz…"
        label="Ustozga savol"
        max={3000}
        att={att}
        accept={T_ACCEPT}
      />
    </>
  );
}
