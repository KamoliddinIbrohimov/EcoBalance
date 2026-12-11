import {
  ArrowRight,
  ClipboardCheck,
  Droplet,
  GraduationCap,
  MonitorPlay,
  Play,
  Sprout,
  Trees,
  UserRound,
  Users,
  Waves,
  Wind,
  PawPrint,
  Laptop,
  MessagesSquare,
} from 'lucide-react';
import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { Hills, Leaf, LeafSpray, TreeLine } from '@/features/landing/components/decor';
import {
  LessonsCarousel,
  LangSwitch,
  StatsBand,
  TeachersSection,
  ThemeToggle,
} from '@/features/landing/components/landing-client';
import s from '@/features/landing/landing.module.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('landing.meta');
  return { title: t('title'), description: t('description') };
}

const CARDS = [
  { key: 'interactive', icon: Laptop, tone: s.toneGreen },
  { key: 'video', icon: MonitorPlay, tone: s.toneBlue },
  { key: 'tests', icon: ClipboardCheck, tone: s.toneLime },
  { key: 'ai', icon: MessagesSquare, tone: s.toneMint },
] as const;

/* Mavzu kartalari: surat va belgi (matn tarjimadan) */
const MODULES = [
  { photo: 'atmosfera', icon: Wind, pos: 'center 85%' },
  { photo: 'suv', pos: 'center', icon: Droplet },
  { photo: 'tuproq', pos: 'center', icon: Sprout },
  { photo: 'qoplon', pos: 'center', icon: PawPrint },
  { photo: 'orol', pos: 'center', icon: Waves },
  { photo: 'ormon', pos: 'center', icon: Trees },
] as const;

const ROLES = [
  { key: 'student', icon: GraduationCap },
  { key: 'teacher', icon: Users },
] as const;

function SectionHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <div className={s.secHead}>
      <h2 className={s.h2}>
        <Leaf className={s.h2Leaf} aria-hidden="true" />
        {title}
        <Leaf className={`${s.h2Leaf} ${s.h2LeafR}`} aria-hidden="true" />
      </h2>
      {lead ? <p className={s.secLead}>{lead}</p> : null}
    </div>
  );
}

/* Topografik chiziqlar: deterministik, serverda hisoblanadi */
function contours(cx: number, cy: number, rings: number, seed: number) {
  const paths: string[] = [];
  for (let r = 0; r < rings; r++) {
    const base = 40 + r * 34;
    const pts: string[] = [];
    const n = 64;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const wob =
        Math.sin(a * 3 + seed + r * 0.35) * (6 + r * 1.6) +
        Math.cos(a * 5 - seed * 0.7 + r * 0.2) * (3 + r * 0.9);
      const rad = base + wob;
      pts.push(`${(cx + Math.cos(a) * rad * 1.25).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
    }
    paths.push(`M${pts.join('L')}Z`);
  }
  return paths;
}
const TOPO_A = contours(420, 300, 11, 1.3);
const TOPO_B = contours(80, 560, 7, 4.1);

export default async function WelcomePage() {
  const t = await getTranslations('landing');
  const modules = t.raw('modules.items') as Array<{ name: string; text: string }>;
  const year = new Date().getFullYear();

  return (
    <div className={s.root} id="top">
      {/* ---------- Navigatsiya ---------- */}
      <header className={s.nav}>
        <div className={s.navIn}>
          <Link href="/" className={s.brand} aria-label="PedResearch Lab">
            <Image src="/logo-leaf.png" alt="" width={40} height={40} priority />
            <span className={s.brandTxt}>
              <b>PedResearch Lab</b>
              <small>{t('nav.brandSub')}</small>
            </span>
          </Link>
          <nav className={s.links} aria-label={t('nav.menu')}>
            <a href="#top" className={s.linkOn}>
              {t('nav.home')}
            </a>
            <a href="#mavzular">{t('nav.topics')}</a>
            <a href="#darslar">{t('nav.lessons')}</a>
            <a href="#ustozlar">{t('nav.teachers')}</a>
            <a href="#kim-uchun">{t('nav.roles')}</a>
          </nav>
          <div className={s.tools}>
            <LangSwitch label={t('nav.language')} />
            <ThemeToggle light={t('nav.light')} dark={t('nav.dark')} />
            <Link href="/login" className={s.loginPill}>
              <UserRound size={16} aria-hidden="true" />
              <span>{t('nav.login')}</span>
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        {/* ---------- Hero ---------- */}
        <section className={s.hero}>
          <svg className={s.topo} viewBox="0 0 900 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
            <g className={s.topoA}>
              {TOPO_A.map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
            <g className={s.topoB}>
              {TOPO_B.map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
          </svg>

          <div className={s.heroIn}>
            <div className={s.heroText}>
              <h1 className={s.h1}>
                {t('hero.title1')}
                <span className={s.accent}>
                  {t('hero.titleAccent')}
                  <Sprout className={s.accentIcon} aria-hidden="true" />
                </span>
              </h1>
              <p className={s.lead}>{t('hero.lead')}</p>
              <div className={s.ctas}>
                <Link href="/login" className={s.btnPrimary}>
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                  {t('hero.ctaStart')}
                </Link>
                <a href="#mavzular" className={s.btnGhost}>
                  {t('hero.ctaMore')}
                  <ArrowRight size={18} aria-hidden="true" />
                </a>
              </div>
              <p className={s.note}>{t('hero.note')}</p>
            </div>

            <div className={s.collage} aria-hidden="true">
              <figure className={`${s.ph} ${s.phMain}`}>
                <Image src="/landing/photos/tog-ormon.jpg" alt="" fill sizes="(max-width: 900px) 70vw, 34vw" priority />
              </figure>
              <figure className={`${s.ph} ${s.phEarth}`}>
                <Image src="/landing/photos/yer.jpg" alt="" fill sizes="200px" priority />
              </figure>
              <figure className={`${s.ph} ${s.phWater}`}>
                <Image src="/landing/photos/suv.jpg" alt="" fill sizes="(max-width: 900px) 40vw, 18vw" />
              </figure>
              <figure className={`${s.ph} ${s.phBee}`}>
                <Image src="/landing/photos/ari.jpg" alt="" fill sizes="180px" />
              </figure>
              <span className={`${s.chip} ${s.chip1}`}>{t('hero.chipAtm')}</span>
              <span className={`${s.chip} ${s.chip2}`}>{t('hero.chipBio')}</span>
              <span className={`${s.chip} ${s.chip3}`}>{t('hero.chipHyd')}</span>
            </div>
          </div>
          <svg
            className={s.heroWave}
            viewBox="0 0 1440 120"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M0 70 C 240 120, 480 20, 760 56 S 1200 110, 1440 40 L1440 120 L0 120 Z" />
          </svg>
        </section>

        {/* ---------- Imkoniyat kartalari ---------- */}
        <section className={s.cardsWrap} aria-label={t('nav.home')}>
          <div className={s.cards}>
            {CARDS.map(({ key, icon: Icon, tone }) => (
              <article key={key} className={`${s.card} ${tone} ${s.reveal}`}>
                <span className={s.cardIcon}>
                  <Icon size={30} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <div>
                  <h3>{t(`cards.${key}.title`)}</h3>
                  <p>{t(`cards.${key}.text`)}</p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* ---------- Raqamlar ---------- */}
        <StatsBand title={t('stats.title')} />

        {/* ---------- Mavzular va modullar ---------- */}
        <section id="mavzular" className={s.section}>
          <LeafSpray className={`${s.spray} ${s.sprayML}`} />
          <LeafSpray className={`${s.spray} ${s.sprayMR}`} />
          <SectionHead title={t('modules.title')} lead={t('modules.lead')} />
          <div className={s.modules}>
            {MODULES.map(({ photo, pos, icon: Icon }, i) => {
              const it = modules[i];
              if (!it) return null;
              return (
                <article key={photo} className={`${s.module} ${s.reveal}`}>
                  <figure className={s.moduleImg}>
                    <Image
                      src={`/landing/photos/${photo}.jpg`}
                      alt={it.name}
                      fill
                      sizes="(max-width: 640px) 90vw, (max-width: 1100px) 30vw, 200px"
                      style={{ objectPosition: pos }}
                    />
                  </figure>
                  <span className={s.moduleIcon}>
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <h3>{it.name}</h3>
                  <p>{it.text}</p>
                  <a href="#darslar" className={s.moduleBtn}>
                    {t('modules.more')}
                    <ArrowRight size={14} aria-hidden="true" />
                  </a>
                </article>
              );
            })}
          </div>
          <div className={s.divider} aria-hidden="true">
            <span />
            <Image src="/landing/photos/yer.jpg" alt="" width={34} height={34} />
            <span />
          </div>
        </section>

        {/* ---------- O'qituvchilar (admin to'ldiradi) ---------- */}
        <TeachersSection />

        {/* ---------- Mavzular (bazadan) ---------- */}
        <section id="darslar" className={s.section}>
          <SectionHead title={t('courses.title')} lead={t('courses.lead')} />
          <LessonsCarousel />
        </section>

        {/* ---------- Kim uchun ---------- */}
        <section id="kim-uchun" className={s.section}>
          <SectionHead title={t('roles.title')} />
          <div className={s.roles}>
            {ROLES.map(({ key, icon: Icon }) => (
              <article key={key} className={`${s.role} ${s.reveal}`}>
                <span className={s.roleIcon}>
                  <Icon size={26} aria-hidden="true" />
                </span>
                <h3>{t(`roles.${key}.title`)}</h3>
                <ul>
                  {(t.raw(`roles.${key}.points`) as string[]).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* ---------- CTA ---------- */}
        <section className={s.ctaWrap}>
          <div className={s.cta}>
            <Image src="/landing/photos/ormon.jpg" alt="" fill sizes="100vw" className={s.ctaBg} />
            <LeafSpray className={`${s.spray} ${s.sprayCta}`} />
            <div className={s.ctaIn}>
              <h2>{t('cta.title')}</h2>
              <p>{t('cta.text')}</p>
              <Link href="/login" className={s.btnLight}>
                {t('cta.button')}
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className={s.footer}>
        <Hills className={s.footHills} />
        <TreeLine className={s.footTrees} />
        <div className={s.footIn}>
          <div className={s.footBrand}>
            <span className={s.brand}>
              <Image src="/logo-leaf.png" alt="" width={34} height={34} />
              <span className={s.brandTxt}>
                <b>PedResearch Lab</b>
                <small>{t('nav.brandSub')}</small>
              </span>
            </span>
            <p>{t('footer.tagline')}</p>
          </div>
          <p className={s.credits}>{t('footer.credits')}</p>
          <p className={s.copy}>© {year} PedResearch Lab</p>
        </div>
      </footer>
    </div>
  );
}
