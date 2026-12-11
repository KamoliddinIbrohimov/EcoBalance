import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';

import { AccentProvider } from '@/shared/providers/accent-provider';
import { AuthBoot } from '@/shared/providers/auth-boot';
import { QueryProvider } from '@/shared/providers/query-provider';
import { ThemeProvider } from '@/shared/providers/theme-provider';

import '@/styles/globals.css';

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: {
    default: 'PedResearch Lab',
    template: '%s · PedResearch Lab',
  },
  description: 'Ekologik monitoring va uzluksiz ta\'lim platformasi',
  applicationName: 'PedResearch Lab',
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: '/logo-leaf.png', type: 'image/png' },
    ],
    shortcut: '/logo-leaf.png',
    apple: '/logo-leaf.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#16A34A' },
    { media: '(prefers-color-scheme: dark)', color: '#0F172A' },
  ],
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html lang={locale} suppressHydrationWarning className={inter.variable}>
      <body className="min-h-screen font-sans">
        <NextIntlClientProvider messages={messages} locale={locale} timeZone="Asia/Tashkent">
          <ThemeProvider>
            <QueryProvider>
              <AuthBoot>
                <AccentProvider>{children}</AccentProvider>
              </AuthBoot>
            </QueryProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
