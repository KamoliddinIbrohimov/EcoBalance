'use client';

import { Suspense } from 'react';

import { TeacherChat } from '@/features/chat/components/teacher-chat';
import { UnderDevelopment } from '@/shared/components/layout/under-development';
import { useAuthStore } from '@/shared/stores/auth-store';

/** «PedResearch Lab chat» — o‘qituvchi uchun. Talabalar yordam oynasidan foydalanadi. */
export default function ChatPage() {
  const isStaff = useAuthStore((s) => s.user?.roles?.includes('TEACHER') ?? false);
  if (!isStaff) {
    return <UnderDevelopment description="Savollaringizni pastki o‘ng burchakdagi yordam oynasidan yozing." />;
  }
  return (
    <Suspense fallback={null}>
      <TeacherChat />
    </Suspense>
  );
}
