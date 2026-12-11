import { redirect } from 'next/navigation';

import { LessonDetail } from '@/features/learning/components/lesson-detail';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Mavzu sahifasi: /learning/<lessonId>.
 * Eski kurs sahifasi (/learning/ekologiya) yoki boshqa noto'g'ri ID — darslar ro'yxatiga.
 */
export default async function LessonPage({ params }: { params: Promise<{ lessonId: string }> }) {
  const { lessonId } = await params;
  if (!UUID.test(lessonId)) redirect('/learning');
  return <LessonDetail lessonId={lessonId} />;
}
