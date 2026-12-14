'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';

import { useAuthStore } from '@/shared/stores/auth-store';

/**
 * Dashboard ichidagi barcha sahifalar uchun client-side gate:
 *  1. `mustChangePassword=true` — majburiy emas, faqat yuqorida eslatma (PasswordNudge).
 *  2. STUDENT `/` yoki admin-only sahifalarga tushsa — o'z home sahifasiga.
 *  3. `/` (yangi bosh sahifa) barcha rollarga ochiq — rolga mos modullar ko'rsatiladi.
 *
 * Haqiqiy avtorizatsiya backend tomondan amalga oshiriladi; bu — faqat UX uchun.
 */

const STUDENT_FORBIDDEN_PREFIXES = [
  '/learning/manage',
  '/users',
  '/dashboard',
  '/settings/ai',
  '/teacher',
  '/groups',
  '/stats',
  '/questions',
  '/chat',
];


export function RouteGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);

  useEffect(() => {
    if (!hydrated || !user || !pathname) return;

    // 1) Parol almashtirish majburiy emas — vaqtinchalik parol bilan kirganlarga
    //    yuqorida eslatma (PasswordNudge) chiqadi, sahifa to'silmaydi.

    const isStudent = user.roles.includes('STUDENT') && !user.roles.includes('TEACHER');

    // 2) Admin-only sahifalar — talaba va o'qituvchi uchun bosh sahifaga
    // /stats/me — talabaning o'z natijalari (whitelist), /stats — admin
    const isStudentAllowedStats = pathname === '/stats/me';
    const studentBlocked =
      isStudent &&
      !isStudentAllowedStats &&
      STUDENT_FORBIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (studentBlocked) {
      router.replace('/home');
      return;
    }
  }, [hydrated, user, pathname, router]);

  return <>{children}</>;
}
