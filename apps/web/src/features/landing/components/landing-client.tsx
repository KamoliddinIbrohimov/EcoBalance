'use client';

import { BookOpen, FileText, Moon, PlayCircle, Sun, UserRound } from 'lucide-react';
import Image from 'next/image';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';

import s from '../landing.module.css';
import { Hills, Leaf, LeafSpray, TreeLine } from './decor';

interface PublicHome {
  stats: {
    lessons: number;
    videos: number;
    materials: number;
    interactive: number;
    quizzes: number;
  };
  /** Ekologiya fanining nashr etilgan mavzulari (n — umumiy tartib raqami). */
  lessons: Array<{ n: number; title: string; video: boolean }>;
  teachers?: Array<{ id: string; name: string; photoUrl: string | null; role: Loc; bio: Loc }>;
}
type Loc = { uz: string; ru: string; en: string };
const pickLoc = (v: Loc, loc: string) => v[loc as keyof Loc] || v.uz;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* bitta so'rov — statistika va mavzular uni bo'lishadi */
let homePromise: Promise<PublicHome | null> | null = null;
function useHomeData() {
  const [data, setData] = useState<PublicHome | null | undefined>(undefined);
  useEffect(() => {
    homePromise ??= fetch('/api/v1/public/home')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: PublicHome } | null) => j?.data ?? null)
      .catch(() => null);
    let alive = true;
    void homePromise.then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);
  return data;
}

function useInView<T extends HTMLElement>(margin = '0px') {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), {
      rootMargin: margin,
    });
    io.observe(el);
    return () => io.disconnect();
  }, [margin, seen]);
  return [ref, seen] as const;
}

function CountUp({ to, run }: { to: number; run: boolean }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run) return;
    if (reducedMotion()) {
      setV(to);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1200);
      setV(Math.round(to * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, run]);
  return <>{v}</>;
}

/* ---------- Til tanlash: UZ / RU / EN ---------- */
const LOCALES = ['uz', 'ru', 'en'] as const;
export function LangSwitch({ label }: { label: string }) {
  const current = useLocale();
  const pick = (loc: string) => {
    if (loc === current) return;
    // Faqat seans davomida — qayta kirganda standart til (o'zbekcha).
    document.cookie = `eco-lang=${loc}; Path=/; SameSite=Lax`;
    window.location.reload();
  };
  return (
    <div className={s.lang} role="group" aria-label={label}>
      {LOCALES.map((loc) => (
        <button
          key={loc}
          type="button"
          lang={loc}
          aria-pressed={loc === current}
          className={loc === current ? s.langOn : undefined}
          onClick={() => pick(loc)}
        >
          {loc.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/* ---------- Kunduzgi / tungi rejim ---------- */
export function ThemeToggle({ light, dark }: { light: string; dark: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === 'dark';
  const label = isDark ? light : dark;
  return (
    <button
      type="button"
      className={s.themeBtn}
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={label}
      title={label}
    >
      {/* ikkala ikonka ham chiziladi, ko'rinishini CSS (.dark) hal qiladi — gidratsiya farqi yo'q */}
      <Moon size={18} className={s.iconMoon} aria-hidden="true" />
      <Sun size={18} className={s.iconSun} aria-hidden="true" />
    </button>
  );
}

/* ---------- Raqamlar tasmasi (bazadan) ---------- */
export function StatsBand({ title }: { title: string }) {
  const t = useTranslations('landing.stats');
  const data = useHomeData();
  const [ref, seen] = useInView<HTMLElement>();
  const st = data?.stats;
  const rows = [
    { key: 'lessons', n: st?.lessons, icon: BookOpen },
    { key: 'videos', n: st?.videos, icon: PlayCircle },
    { key: 'materials', n: st?.materials, icon: FileText },
  ] as const;
  return (
    <section ref={ref} className={s.bandWrap} aria-label={title}>
      <div className={s.band}>
        <Hills className={s.bandHills} />
        <span className={s.bandGlobe} aria-hidden="true">
          <Image src="/landing/photos/yer.jpg" alt="" fill sizes="90px" />
        </span>
        <LeafSpray className={s.bandLeaf} />
        <TreeLine className={s.bandTrees} />
        <ul className={s.bandList}>
          {rows.map(({ key, n, icon: Icon }) => (
            <li key={key}>
              <Icon size={30} strokeWidth={1.8} aria-hidden="true" />
              <div>
                <b>
                  {n === undefined ? data === undefined ? '…' : '—' : <CountUp to={n} run={seen} />}
                </b>
                <span>{t(key, { n: n ?? 0 })}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------- Mavzular karuseli (bazadan) ---------- */
// Bitta fan — mavzular 5 tadan kartalarga bo'linadi (1–5, 6–10, …).
const CARD_PHOTOS = ['tog-ormon', 'orol', 'suv', 'tuproq', 'atmosfera', 'ormon', 'ari', 'qoplon'];
const PER_CARD = 5;

export function LessonsCarousel() {
  const t = useTranslations('landing.courses');
  const data = useHomeData();
  if (data === undefined) {
    return (
      <div className={s.rail} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${s.course} ${s.skel}`} />
        ))}
        <span className="sr-only">{t('loading')}</span>
      </div>
    );
  }
  if (!data || data.lessons.length === 0) return <p className={s.muted}>{t('empty')}</p>;
  const cards: Array<typeof data.lessons> = [];
  for (let i = 0; i < data.lessons.length; i += PER_CARD) cards.push(data.lessons.slice(i, i + PER_CARD));
  return (
    <div className={s.rail} role="list" aria-label={t('scroll')} tabIndex={0}>
      {cards.map((chunk, i) => {
        const videos = chunk.filter((l) => l.video).length;
        const first = chunk[0]!.n;
        const last = chunk[chunk.length - 1]!.n;
        return (
          <article key={first} className={s.course} role="listitem">
            <figure className={s.courseImg}>
              <Image
                src={`/landing/photos/${CARD_PHOTOS[i % CARD_PHOTOS.length]}.jpg`}
                alt=""
                fill
                sizes="(max-width: 700px) 85vw, 400px"
              />
              <figcaption>
                <span>{t('lessons', { n: chunk.length })}</span>
                {videos ? (
                  <span>
                    <PlayCircle size={13} aria-hidden="true" /> {t('videos', { n: videos })}
                  </span>
                ) : null}
              </figcaption>
            </figure>
            <h3>{t('range', { from: first, to: last })}</h3>
            <ol className={s.courseLessons}>
              {chunk.map((l) => (
                <li key={l.n}>
                  <span className={s.lessonN}>{String(l.n).padStart(2, '0')}</span>
                  <span className={s.lessonT}>{l.title}</span>
                  {l.video ? (
                    <PlayCircle size={14} className={s.lessonV} aria-label={t('hasVideo')} />
                  ) : null}
                </li>
              ))}
            </ol>
          </article>
        );
      })}
    </div>
  );
}

/* ---------- O'qituvchilar (admin to'ldiradi; bo'sh bo'lsa ko'rinmaydi) ---------- */
export function TeachersSection() {
  const t = useTranslations('landing.teachers');
  const locale = useLocale();
  const home = useHomeData();
  const list = home?.teachers ?? [];
  return (
    <section id="ustozlar" className={s.section}>
      <div className={s.secHead}>
        <h2 className={s.h2}>
          <Leaf className={s.h2Leaf} />
          {t('title')}
          <Leaf className={`${s.h2Leaf} ${s.h2LeafR}`} />
        </h2>
        <p className={s.secLead}>{t('lead')}</p>
      </div>
      {home && list.length === 0 ? (
        <div className={s.teacherEmpty}>
          <span className={s.teacherEmptyIcon}>
            <UserRound aria-hidden="true" />
          </span>
          <div>
            <h3>{t('emptyTitle')}</h3>
            <p>{t('emptyText')}</p>
          </div>
        </div>
      ) : null}
      {!home ? (
        <div className={s.teachers}>
          <div className={`${s.teacher} ${s.skel}`} style={{ minHeight: 180 }} />
          <div className={`${s.teacher} ${s.skel}`} style={{ minHeight: 180 }} />
        </div>
      ) : null}
      {list.length > 0 ? (
        <div className={s.teachers}>
          {list.map((p) => {
            const role = pickLoc(p.role, locale);
            const bio = pickLoc(p.bio, locale);
            return (
              <article key={p.id} className={s.teacher}>
                <div className={s.teacherPhoto}>
                  {p.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photoUrl} alt={p.name} loading="lazy" />
                  ) : (
                    <UserRound aria-hidden="true" />
                  )}
                </div>
                <div className={s.teacherInfo}>
                  <h3>{p.name}</h3>
                  {role ? <p className={s.teacherRole}>{role}</p> : null}
                  {bio ? <p className={s.teacherBio}>{bio}</p> : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
