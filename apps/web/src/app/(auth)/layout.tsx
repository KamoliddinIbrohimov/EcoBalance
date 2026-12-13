import Image from 'next/image';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { LanguageSwitcher } from '@/shared/components/layout/language-switcher';
import { Logo } from '@/shared/components/layout/logo';
import { ThemeToggle } from '@/shared/components/layout/theme-toggle';

import s from './auth-panel.module.css';

/* Topografik chiziqlar: deterministik, serverda hisoblanadi */
function contours(cx: number, cy: number, rings: number, seed: number) {
  const paths: string[] = [];
  for (let r = 0; r < rings; r++) {
    const base = 40 + r * 34;
    const pts: string[] = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const rad =
        base +
        Math.sin(a * 3 + seed + r * 0.35) * (6 + r * 1.6) +
        Math.cos(a * 5 - seed * 0.7 + r * 0.2) * (3 + r * 0.9);
      pts.push(`${(cx + Math.cos(a) * rad * 1.25).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
    }
    paths.push(`M${pts.join('L')}Z`);
  }
  return paths;
}
const TOPO_A = contours(420, 300, 11, 1.3);
const TOPO_B = contours(80, 560, 7, 4.1);

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('landing.hero');
  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)] lg:grid-cols-2">
      {/* Brand side: kunduzgi — yashil, tungi — to'q o'rmon rangi */}
      <div className={`${s.panel} hidden lg:flex lg:flex-col lg:justify-between lg:p-12`}>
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
        <div className={s.glowA} aria-hidden="true" />
        <div className={s.glowB} aria-hidden="true" />

        <Link href="/welcome" aria-label="Bosh sahifaga o‘tish" className={s.brandCard}>
          <Logo />
        </Link>

        <div className={s.collage} aria-hidden="true">
          <figure className={`${s.ph} ${s.phMain}`}>
            <Image src="/landing/photos/tog-ormon.jpg" alt="" fill sizes="360px" priority />
          </figure>
          <figure className={`${s.ph} ${s.phEarth}`}>
            <Image src="/landing/photos/yer.jpg" alt="" fill sizes="120px" />
          </figure>
          <figure className={`${s.ph} ${s.phWater}`}>
            <Image src="/landing/photos/suv.jpg" alt="" fill sizes="170px" />
          </figure>
          <figure className={`${s.ph} ${s.phBee}`}>
            <Image src="/landing/photos/ari.jpg" alt="" fill sizes="110px" />
          </figure>
          <span className={`${s.chip} ${s.chip1}`}>{t('chipAtm')}</span>
          <span className={`${s.chip} ${s.chip2}`}>{t('chipBio')}</span>
          <span className={`${s.chip} ${s.chip3}`}>{t('chipHyd')}</span>
        </div>

        <div className={s.quote}>
          <p>&ldquo;Tabiatni asrash — kelajakni asrash demakdir&rdquo;</p>
          <p>Ekologik monitoring, ta&apos;lim va tahlil — hammasi bitta platformada.</p>
        </div>
      </div>

      {/* Form side */}
      <div className="flex min-h-screen min-w-0 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3 sm:px-6 lg:justify-end lg:border-b-0">
          <Link href="/welcome" aria-label="Bosh sahifaga o‘tish" className="min-w-0 lg:hidden">
            {/* telefonda (tor ekranda) shior sig'maydi — sarlavha gorizontal toshmasin */}
            <Logo taglineClassName="hidden min-[440px]:block" />
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </header>
        <div className="flex flex-1 items-center justify-center p-6 lg:p-12">
          <div className="w-full max-w-md">{children}</div>
        </div>
      </div>
    </div>
  );
}
