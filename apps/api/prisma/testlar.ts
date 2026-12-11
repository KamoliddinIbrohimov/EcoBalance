/**
 * Mavzu testlarini (data/testlar.json) joylaydi — muallif fayllarida test bo'lmagan mavzular uchun
 * ma'ruza matni asosida tuzilgan SINGLE_CHOICE savollar:
 *   * mavzuda test allaqachon bo'lsa (masalan, 1, 3, 4-mavzular) — tegilmaydi;
 *   * test nashr etilgan holda yaratiladi va barcha guruhlarga biriktiriladi
 *     (keyin ochilgan guruhlarga GroupsService.create → bindLessonQuizzes biriktiradi).
 * Qayta ishga tushirish xavfsiz.
 *
 *   DATABASE_URL=... CONFIRM=yes tsx prisma/testlar.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface Option {
  key: string;
  textUz: string;
  isCorrect: boolean;
}

async function main() {
  if (process.env.CONFIRM !== 'yes') throw new Error('CONFIRM=yes kerak');
  const data = JSON.parse(readFileSync(join(__dirname, 'data', 'testlar.json'), 'utf8')) as {
    lessons: Array<{ n: number; titleUz: string; questions: Array<{ textUz: string; options: Option[] }> }>;
  };
  const owner = await prisma.user.findFirst({
    where: { roles: { some: { role: { slug: 'TEACHER' } } } },
    orderBy: { createdAt: 'asc' },
  });
  if (!owner) throw new Error('O‘qituvchi topilmadi');
  const groups = await prisma.group.findMany({ select: { id: true } });
  const lessons = await prisma.lesson.findMany({ select: { id: true, orderIndex: true, titleUz: true } });
  const byN = new Map(lessons.map((l) => [l.orderIndex + 1, l]));

  let created = 0;
  for (const s of data.lessons) {
    const lesson = byN.get(s.n);
    if (!lesson) throw new Error(`${s.n}-mavzu topilmadi`);
    for (const q of s.questions) {
      if (q.options.length !== 4 || q.options.filter((o) => o.isCorrect).length !== 1) {
        throw new Error(`${s.n}-mavzu: noto‘g‘ri savol — ${q.textUz}`);
      }
    }
    if (await prisma.quiz.findFirst({ where: { lessonId: lesson.id } })) {
      console.log(`${s.n}. ${lesson.titleUz} — test bor, o‘tkazib yuborildi`);
      continue;
    }
    await prisma.quiz.create({
      data: {
        lessonId: lesson.id,
        titleUz: s.titleUz,
        passPercent: 60,
        isPublished: true,
        visibility: 'LIBRARY',
        ownerId: owner.id,
        questions: {
          create: s.questions.map((q, i) => ({
            orderIndex: i,
            type: 'SINGLE_CHOICE' as const,
            textUz: q.textUz,
            options: q.options.map(({ key, textUz, isCorrect }) => ({ key, textUz, isCorrect })) as unknown as object,
          })),
        },
        groups: { create: groups.map((g) => ({ groupId: g.id })) },
      },
    });
    created++;
    console.log(`${s.n}. ${lesson.titleUz} — ${s.questions.length} savol`);
  }
  console.log(`tayyor: ${created} test yaratildi (${groups.length} guruhga biriktirildi)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
