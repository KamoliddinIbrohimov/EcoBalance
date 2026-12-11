'use client';

import type { LessonDto } from '@eco/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bird,
  CheckCircle2,
  ChartColumn,
  ClipboardList,
  Droplets,
  Globe2,
  GraduationCap,
  Leaf,
  Lightbulb,
  type LucideIcon,
  MessageCircleQuestion,
  Mountain,
  PlayCircle,
  Sprout,
  UserRound,
  Users,
  UsersRound,
  Volume2,
  Waves,
  Wheat,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';

import { openHelp, questionsApi } from '@/features/assistant/api';
import { LessonCover } from '@/features/learning/components/lesson-cover';
import { useLessons } from '@/features/learning/hooks/use-learning';
import { apiClient } from '@/shared/lib/api-client';
import { cn } from '@/shared/lib/cn';
import { useAuthStore } from '@/shared/stores/auth-store';

/* ------------------------------------------------------------------ */
/* Ma'lumotlar                                                          */
/* ------------------------------------------------------------------ */

interface PublicHome {
  stats: { lessons: number; videos: number; materials: number; quizzes: number };
  teachers: { id: string; name: string; photoUrl?: string | null; role: { uz: string }; bio: { uz: string } }[];
}
interface Progress {
  lessonId: string;
  completedAt: string | null;
}

/** Mavzuga mos belgi va rang (dars nomidagi kalit so'z bo'yicha). */
const THEMES: { match: RegExp; icon: LucideIcon; tone: string }[] = [
  { match: /orol|dengiz/i, icon: Waves, tone: 'bg-info-soft text-info' },
  { match: /hayvon|qush/i, icon: Bird, tone: 'bg-warning-soft text-warning' },
  { match: /o.simlik|o'rmon|daraxt/i, icon: Sprout, tone: 'bg-primary-soft text-primary' },
  { match: /qishloq|dehqon|hosil/i, icon: Wheat, tone: 'bg-warning-soft text-warning' },
  { match: /suv/i, icon: Droplets, tone: 'bg-info-soft text-info' },
  { match: /tuproq/i, icon: Mountain, tone: 'bg-warning-soft text-warning' },
  { match: /shovqin|shahar/i, icon: Volume2, tone: 'bg-destructive/10 text-destructive' },
  { match: /biosfera|yer/i, icon: Globe2, tone: 'bg-success-soft text-success' },
];
function themeOf(title: string) {
  return THEMES.find((t) => t.match.test(title)) ?? { icon: Leaf, tone: 'bg-primary-soft text-primary' };
}

/** Har kuni almashadigan eko-maslahatlar. */
const TIPS = [
  'Tish yuvayotganda jo‘mrakni yopib qo‘ying — har safar bir necha litr suv tejaladi.',
  'Bozorga mato xalta bilan boring: bir martalik plastik paketlar tabiatda yuzlab yil parchalanmaydi.',
  'Xonadan chiqayotganda chiroqni o‘chiring — tejalgan elektr havoga chiqadigan chiqindini kamaytiradi.',
  'Chiqindini saralang: qog‘oz, plastik va shisha qayta ishlansa, poligonlarga kamroq yuk tushadi.',
  'Qisqa masofaga piyoda yoki velosipedda boring — havo ham, sog‘liq ham yutadi.',
  'Qog‘ozning ikkala tomonidan foydalaning — bu daraxtlarni asrashning eng oddiy yo‘li.',
  'Hovli yoki mahallada daraxt eking: u soya beradi, changni ushlaydi va havoni tozalaydi.',
];
const FACTS = [
  'Yer yuzasining qariyb 71 foizini suv qoplagan, ammo chuchuk suv umumiy suvning atigi 2,5–3 foizini tashkil qiladi.',
  'Tabiiy sharoitda 1 sm unumdor tuproq qatlami hosil bo‘lishi uchun yuzlab yil kerak bo‘ladi.',
  'Orol dengizi 1960-yillardan boshlab suvining katta qismini yo‘qotdi — bu XX asrning eng yirik ekologik falokatlaridan biri.',
  'Uzoq vaqt 85 dB dan baland shovqin eshitish qobiliyatiga zarar yetkazishi mumkin.',
  'Changlatuvchi hasharotlar — asalarilar va boshqalar — ko‘plab oziq-ovqat ekinlarining hosili uchun muhim.',
];

function dayIndex(len: number) {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const day = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
  return day % len;
}

function greeting(h: number) {
  if (h < 6) return 'Xayrli tun';
  if (h < 11) return 'Xayrli tong';
  if (h < 18) return 'Xayrli kun';
  return 'Xayrli kech';
}

/* ------------------------------------------------------------------ */
/* Sahifa                                                               */
/* ------------------------------------------------------------------ */

/** Bosh sahifa — ekologiya ruhida: darslar «xaritasi», eko-maslahat, ustoz. */
export function EcoHome() {
  const user = useAuthStore((s) => s.user);
  const roles = user?.roles ?? [];
  const isStaff = roles.includes('TEACHER');
  const isStudent = !isStaff && roles.includes('STUDENT');

  // Vaqtga bog'liq matnlar faqat brauzerda hisoblanadi (SSR bilan farq qilmasin).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const { data: home } = useQuery({
    queryKey: ['public-home'],
    queryFn: async () => (await apiClient.get<{ data: PublicHome }>('/public/home')).data.data,
    staleTime: 5 * 60_000,
  });
  const { data: lessonsRaw, isLoading: lessonsPending } = useLessons();
  const lessons = useMemo(
    () => (lessonsRaw ?? []).filter((l) => !l.archivedAt).sort((a, b) => a.orderIndex - b.orderIndex),
    [lessonsRaw],
  );

  const { data: progress } = useQuery({
    queryKey: ['lessons', 'progress', 'me'],
    queryFn: async () => (await apiClient.get<{ data: Progress[] }>('/lessons/progress/me')).data.data,
    enabled: isStudent,
  });
  const done = useMemo(
    () => new Set((progress ?? []).filter((p) => p.completedAt).map((p) => p.lessonId)),
    [progress],
  );
  const { data: openQuestions = 0 } = useQuery({
    queryKey: ['questions', 'open-count'],
    queryFn: ({ signal }) => questionsApi.openCount(signal),
    enabled: isStaff,
    refetchInterval: 60_000,
  });

  const next = lessons.find((l) => !done.has(l.id)) ?? lessons[0];
  const lessonHref = (l: LessonDto) => `/learning/${l.id}`;
  const teacher = home?.teachers[0];

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-6">
      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden rounded-3xl border border-border/60 bg-primary shadow-sm">
        <Image
          src="/images/home/hm-eco-v2.jpg"
          alt=""
          fill
          priority
          sizes="(max-width: 1100px) 100vw, 1100px"
          className="object-cover object-[center_30%]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-emerald-950/90 via-emerald-900/70 to-emerald-900/10" />
        <div className="relative flex flex-col gap-6 p-6 text-white sm:p-8 md:p-10">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur">
            <Leaf className="h-3.5 w-3.5" />
            Ekologiya · PedResearch Lab
          </span>
          <div className="max-w-xl">
            <h1 className="text-[1.75rem] font-bold leading-tight tracking-tight sm:text-4xl">
              {now ? greeting(now.getHours()) : 'Salom'}
              {user?.firstName ? `, ${user.firstName}` : ''}!
            </h1>
            <p className="mt-2 text-sm text-white/80 sm:text-base">
              Tabiatni o‘rganamiz — uni asrashni o‘rganamiz. Har bir dars: nazariya, video, topshiriq va test.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {isStudent && next ? (
              <Link
                href={lessonHref(next)}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 shadow-sm transition hover:bg-white/90"
              >
                <PlayCircle className="h-4 w-4" />
                {done.size ? `Davom ettirish: ${next.orderIndex + 1}-mavzu` : 'Birinchi mavzuni boshlash'}
              </Link>
            ) : (
              <Link
                href="/learning"
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 shadow-sm transition hover:bg-white/90"
              >
                <GraduationCap className="h-4 w-4" />
                Darslar
              </Link>
            )}
            {isStaff ? (
              <Link
                href="/chat"
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur transition hover:bg-white/20"
              >
                <MessageCircleQuestion className="h-4 w-4" />
                PedResearch Lab chat
                {openQuestions > 0 ? (
                  <span className="rounded-full bg-white px-1.5 text-[11px] font-bold leading-5 text-emerald-900">
                    {openQuestions}
                  </span>
                ) : null}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => openHelp('teacher')}
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold backdrop-blur transition hover:bg-white/20"
              >
                <MessageCircleQuestion className="h-4 w-4" />
                Ustozga savol
              </button>
            )}
          </div>

          <dl className="grid max-w-xl grid-cols-3 gap-2 sm:gap-3">
            {(isStudent
              ? [
                  { k: 'O‘tilgan dars', v: `${done.size}/${lessons.length || home?.stats.lessons || 0}` },
                  { k: 'Video dars', v: home?.stats.videos ?? '—' },
                  { k: 'Test', v: home?.stats.quizzes ?? '—' },
                ]
              : [
                  { k: 'Dars', v: home?.stats.lessons ?? lessons.length },
                  { k: 'Video dars', v: home?.stats.videos ?? '—' },
                  { k: 'Javob kutmoqda', v: openQuestions },
                ]
            ).map((s) => (
              <div key={s.k} className="rounded-2xl bg-white/10 px-3 py-2.5 backdrop-blur sm:px-4">
                <dd className="text-xl font-bold sm:text-2xl">{s.v}</dd>
                <dt className="text-[11px] text-white/75 sm:text-xs">{s.k}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* ---------- Darslar xaritasi ---------- */}
      <section>
        <div className="mb-3 flex items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Ekologiya darslari</h2>
            <p className="text-xs text-muted-foreground">
              Suv, tuproq, o‘simlik va hayvonot dunyosi — hammasi bir tizim.
            </p>
          </div>
          <Link href="/learning" className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-primary hover:underline">
            Barchasi <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        {lessonsPending ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-[220px] animate-pulse rounded-2xl border border-border/60 bg-card" />
            ))}
          </div>
        ) : lessons.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Darslar hali qo‘shilmagan.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {lessons.map((l) => {
              const { icon: Icon, tone } = themeOf(l.titleUz);
              const isDone = done.has(l.id);
              const isNext = isStudent && next?.id === l.id;
              return (
                <Link
                  key={l.id}
                  href={lessonHref(l)}
                  className={cn(
                    'group relative flex flex-col overflow-hidden rounded-2xl border bg-card transition hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md',
                    isNext ? 'border-primary ring-2 ring-primary/15' : 'border-border/70',
                  )}
                >
                  <LessonCover coverUrl={l.coverUrl} title={l.titleUz} position={l.orderIndex + 1} icon={Icon} />
                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('inline-flex h-7 w-7 items-center justify-center rounded-lg', tone)}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      {isDone ? (
                        <CheckCircle2 className="h-5 w-5 text-primary" aria-label="O‘tilgan" />
                      ) : (
                        <span className="text-xs font-semibold text-muted-foreground">{l.orderIndex + 1}-mavzu</span>
                      )}
                    </div>
                    <b className="text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                      {l.titleUz}
                    </b>
                    {isNext ? (
                      <span className="mt-auto text-[11px] font-semibold uppercase tracking-wide text-primary">
                        Keyingi dars
                      </span>
                    ) : null}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* ---------- Eko-maslahat va ustoz ---------- */}
      <section className="grid gap-4 md:grid-cols-2">
        <article className="flex flex-col gap-4 rounded-2xl border border-primary/20 bg-primary-soft/50 p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Lightbulb className="h-4 w-4" />
            Bugungi eko-maslahat
          </div>
          <p className="text-[0.9375rem] font-medium leading-relaxed text-foreground">
            {now ? TIPS[dayIndex(TIPS.length)] : TIPS[0]}
          </p>
          <div className="mt-auto rounded-xl bg-card/80 p-3.5 text-sm text-muted-foreground">
            <span className="font-semibold text-foreground">Bilasizmi? </span>
            {now ? FACTS[dayIndex(FACTS.length)] : FACTS[0]}
          </div>
        </article>

        <article className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <UserRound className="h-4 w-4" />
            {isStudent ? 'Ustozingiz' : 'Fan o‘qituvchisi'}
          </div>
          {teacher ? (
            <>
              <div className="flex items-center gap-3.5">
                <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary-soft text-lg font-bold text-primary">
                  {teacher.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={teacher.photoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    teacher.name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0])
                      .join('')
                  )}
                </span>
                <div className="min-w-0">
                  <b className="block font-semibold text-foreground">{teacher.name}</b>
                  <span className="block text-xs text-muted-foreground">{teacher.role.uz}</span>
                </div>
              </div>
              <p className="line-clamp-3 text-sm text-muted-foreground">{teacher.bio.uz}</p>
              {isStudent ? (
                <button
                  type="button"
                  onClick={() => openHelp('teacher')}
                  className="mt-auto inline-flex w-fit items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                >
                  Savol yuborish <ArrowRight className="h-4 w-4" />
                </button>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Ustoz ma’lumoti hali kiritilmagan.</p>
          )}
        </article>
      </section>

      {/* ---------- Tezkor havolalar ---------- */}
      <nav className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {(isStudent
          ? [
              { href: '/assignments', label: 'Topshiriqlar', icon: ClipboardList },
              { href: '/stats/me', label: 'Natijalarim', icon: ChartColumn },
            ]
          : [
              { href: '/assignments', label: 'Topshiriqlar', icon: ClipboardList },
              { href: '/groups', label: 'Guruhlar', icon: UsersRound },
              { href: '/stats', label: 'Statistika', icon: ChartColumn },
              ...(isStaff ? [{ href: '/users', label: 'Foydalanuvchilar', icon: Users }] : []),
            ]
        ).map((m) => (
          <Link
            key={m.href}
            href={m.href}
            className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3.5 text-sm font-semibold text-foreground transition hover:border-primary/50 hover:text-primary"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <m.icon className="h-4 w-4" />
            </span>
            {m.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
