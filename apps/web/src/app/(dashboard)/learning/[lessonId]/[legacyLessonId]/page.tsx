import { redirect } from 'next/navigation';

/**
 * Eski havolalar (bildirishnoma, bookmark): /learning/<kurs-slug>/<lessonId>
 * yoki /learning/level/<slug> → /learning/<lessonId> (UUID bo'lmasa — ro'yxatga).
 */
export default async function LegacyLessonPage({
  params,
}: {
  params: Promise<{ lessonId: string; legacyLessonId: string }>;
}) {
  const { legacyLessonId } = await params;
  redirect(`/learning/${encodeURIComponent(legacyLessonId)}`);
}
