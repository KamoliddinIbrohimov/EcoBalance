import type { QuizPublicDetailDto } from '@eco/shared';

/**
 * Testdan qaytish manzili: mavzuga biriktirilgan test — o'sha mavzu sahifasiga,
 * mustaqil test — "Ekologik testlar" ro'yxatiga.
 */
export function quizBackLink(quiz: Pick<QuizPublicDetailDto, 'lesson'>): { href: string; label: string } {
  if (quiz.lesson) {
    return {
      href: `/learning/${quiz.lesson.id}`,
      label: `${quiz.lesson.orderIndex + 1}-mavzu`,
    };
  }
  return { href: '/monitoring/tests', label: 'Ekologik testlar' };
}
