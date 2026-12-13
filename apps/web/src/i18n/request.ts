import { cookies } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';

export const LOCALES = ['uz', 'ru', 'en'] as const;
export type AppLocale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: AppLocale = 'uz';
/**
 * Tanlangan til faqat brauzer seansi davomida saqlanadi (Max-Age yo'q) — saytga
 * qayta kirganda doim o'zbekcha. Nomi 'eco-locale'dan o'zgartirilgan: eski 1 yillik
 * cookie'lar e'tiborga olinmaydi.
 */
export const LOCALE_COOKIE = 'eco-lang';

export default getRequestConfig(async () => {
  const jar = await cookies();
  const raw = jar.get(LOCALE_COOKIE)?.value;
  const locale: AppLocale = (LOCALES as readonly string[]).includes(raw ?? '')
    ? (raw as AppLocale)
    : DEFAULT_LOCALE;

  return {
    locale,
    timeZone: 'Asia/Tashkent',
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
