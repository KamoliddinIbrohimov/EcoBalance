import type { StudentActivityType } from '@eco/shared';
import { BookCheck, ClipboardCheck, ListChecks, LogIn, MessageCircle } from 'lucide-react';

export const ACTIVITY_KIND: Record<StudentActivityType, { label: string; icon: typeof LogIn; tone: string }> = {
  login: { label: 'platformaga kirdi', icon: LogIn, tone: 'bg-secondary text-muted-foreground' },
  lesson: { label: 'mavzuni tugatdi', icon: BookCheck, tone: 'bg-primary/15 text-primary' },
  assignment: { label: 'topshiriq yubordi', icon: ClipboardCheck, tone: 'bg-sky-500/15 text-sky-600 dark:text-sky-400' },
  quiz: { label: 'test yechdi', icon: ListChecks, tone: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  question: { label: 'ustozga yozdi', icon: MessageCircle, tone: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
};

export function activityWhen(iso: string) {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  if (min < 1) return 'hozirgina';
  if (min < 60) return `${min} daqiqa oldin`;
  const time = d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.toDateString() === new Date().toDateString()) return `bugun, ${time}`;
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return `kecha, ${time}`;
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}, ${time}`;
}
