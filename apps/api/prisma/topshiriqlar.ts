/**
 * Mavzu topshiriqlarini muallifning `topshiriq.docx` fayllaridan (data/topshiriqlar.json) qayta joylaydi:
 *   * har bir mavzuning javobi yo'q eski topshiriqlari o'chiriladi (javobi borlari saqlanadi);
 *   * fayldagi har bir topshiriq mavzuga BITTA Assignment sifatida yaratiladi (groupId = null —
 *     barcha guruhlar, keyin qo'shilgan guruhlar ham ko'radi); javobi bor eski topshiriq
 *     shu nomda qolgan bo'lsa, yangisi yaratilmaydi — u mavzu darajasiga o'tkaziladi;
 *   * talaba javobni platformada yozma ko'rinishda yoki fayl yuklab beradi (TASK turi).
 * Testlar (quiz) o'zgarmaydi. Qayta ishga tushirish xavfsiz.
 *
 *   DATABASE_URL=... CONFIRM=yes tsx prisma/topshiriqlar.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface SourceTask {
  titleUz: string;
  descriptionUz: string;
}

async function main() {
  if (process.env.CONFIRM !== 'yes') throw new Error('CONFIRM=yes kerak');
  const data = JSON.parse(readFileSync(join(__dirname, 'data', 'topshiriqlar.json'), 'utf8')) as {
    lessons: Array<{ n: number; tasks: SourceTask[] }>;
  };
  const owner = await prisma.user.findFirst({
    where: { roles: { some: { role: { slug: 'TEACHER' } } } },
    orderBy: { createdAt: 'asc' },
  });
  if (!owner) throw new Error('O‘qituvchi topilmadi');
  const lessons = await prisma.lesson.findMany({ orderBy: { orderIndex: 'asc' }, select: { id: true, orderIndex: true, titleUz: true } });
  const byN = new Map(lessons.map((l) => [l.orderIndex + 1, l]));

  let removed = 0;
  let kept = 0;
  let created = 0;
  for (const s of data.lessons) {
    const lesson = byN.get(s.n);
    if (!lesson) throw new Error(`${s.n}-mavzu topilmadi`);

    const old = await prisma.assignment.findMany({
      where: { lessonId: lesson.id, kind: 'TASK' },
      select: { id: true, titleUz: true, _count: { select: { submissions: true } } },
    });
    const free = old.filter((a) => a._count.submissions === 0).map((a) => a.id);
    const withAnswers = old.filter((a) => a._count.submissions > 0);
    kept += withAnswers.length;
    if (free.length) removed += (await prisma.assignment.deleteMany({ where: { id: { in: free } } })).count;
    if (withAnswers.length) {
      await prisma.assignment.updateMany({ where: { id: { in: withAnswers.map((a) => a.id) } }, data: { groupId: null } });
    }
    const keptTitles = new Set(withAnswers.map((a) => a.titleUz));

    for (const t of s.tasks) {
      const titleUz = t.titleUz.slice(0, 255);
      if (keptTitles.has(titleUz)) continue;
      await prisma.assignment.create({
        data: {
          lessonId: lesson.id,
          groupId: null,
          createdById: owner.id,
          kind: 'TASK',
          titleUz,
          descriptionUz: t.descriptionUz,
          maxScore: 100,
          allowLate: true,
        },
      });
      created++;
    }
    console.log(`${s.n}. ${lesson.titleUz} — ${s.tasks.length} topshiriq`);
  }
  console.log(`tayyor: ${created} yaratildi (barcha guruhlar uchun), ${removed} eski o‘chirildi, ${kept} javobli saqlandi`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
