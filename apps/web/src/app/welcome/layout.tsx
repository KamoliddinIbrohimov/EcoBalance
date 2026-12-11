import { Manrope, Nunito } from 'next/font/google';
import type { ReactNode } from 'react';

/* Ochiq bosh sahifa shriftlari — faqat shu sahifada yuklanadi */
const display = Nunito({ subsets: ['latin', 'cyrillic'], weight: ['700', '800', '900'], variable: '--lp-display', display: 'swap' });
const body = Manrope({ subsets: ['latin', 'cyrillic'], weight: ['400', '500', '600', '700'], variable: '--lp-body', display: 'swap' });

export default function WelcomeLayout({ children }: { children: ReactNode }) {
  return <div className={`${display.variable} ${body.variable}`}>{children}</div>;
}
