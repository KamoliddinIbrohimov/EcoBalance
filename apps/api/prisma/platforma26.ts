/**
 * «Platforma 26» manbasi (data/platforma26.json) — ekologiya fanining 15 mavzusi (15-mavzu — interaktiv topshiriqlar):
 *   * mavzular manbadagi tartibda (1..15) joylashadi; mavjud mavzular (videosi bilan) nomi
 *     bo'yicha topiladi, yo'qlari yaratiladi;
 *   * nazariya: maqsad, jihozlar, nazariy matn (markdown, jadval va rasmlar bilan);
 *   * topshiriqlar: har bir topshiriq — mavzuga bitta Assignment (groupId = null, barcha guruhlar uchun);
 *   * test: manbada bor darslarga (1, 3, 4) — SINGLE_CHOICE savollar, barcha guruhlarga ochiq.
 * Qayta ishga tushirish xavfsiz: javobi yo'q eski topshiriq/testlar almashtiriladi, javobi borlari qoladi.
 *
 *   DATABASE_URL=... CONFIRM=yes tsx prisma/platforma26.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface Option { key: string; textUz: string; isCorrect: boolean }
interface SourceLesson {
  n: number;
  titleUz: string;
  objectiveUz: string | null;
  equipmentUz: string | null;
  theoryUz: string;
  tasks: Array<{ titleUz: string; descriptionUz: string }>;
  quiz: { titleUz: string; questions: Array<{ textUz: string; options: Option[] }> } | null;
}

/** Mavjud dars nomi → manbadagi raqam. */
const MATCH: Array<[RegExp, number]> = [
  [/bo.limlari va tuzilmasi/i, 1],
  [/qo.llaniladigan usullar/i, 2],
  [/ekologik pasport/i, 3],
  [/landshaft/i, 4],
  [/qishloq/i, 5],
  [/suv muhit/i, 6],
  [/tuproq muhit/i, 7],
  [/shovqin/i, 8],
  [/biosfera chegara/i, 9],
  [/orol/i, 10],
  [/tabiat yodgorlik/i, 11],
  [/hayvonot/i, 12],
  [/o.simlik qoplami/i, 13],
  [/ekologik siyosat/i, 14],
  [/interaktiv topshiriq/i, 15],
];

async function main() {
  if (process.env.CONFIRM !== 'yes') throw new Error('CONFIRM=yes kerak');
  const data = JSON.parse(readFileSync(join(__dirname, 'data', 'platforma26.json'), 'utf8')) as {
    lessons: SourceLesson[];
  };
  const owner = await prisma.user.findFirst({
    where: { roles: { some: { role: { slug: 'TEACHER' } } } },
    orderBy: { createdAt: 'asc' },
  });
  if (!owner) throw new Error('O‘qituvchi topilmadi');
  // Mavzular barcha guruhlarga ochiq.
  const groups = (await prisma.group.findMany({ select: { id: true } })).map((g) => ({ groupId: g.id }));

  const existing = await prisma.lesson.findMany({ where: { archivedAt: null } });
  const byN = new Map<number, (typeof existing)[number]>();
  for (const l of existing) {
    const hit = MATCH.find(([re]) => re.test(l.titleUz));
    if (hit && !byN.has(hit[1])) byN.set(hit[1], l);
    else console.log(`! mos kelmadi (tartib oxirida qoladi): ${l.titleUz}`);
  }

  // 1) Tartib: avval hammasini vaqtincha suramiz (order_index — global unique).
  await prisma.$executeRaw`UPDATE lessons SET order_index = order_index + 1000`;

  const lessonIds = new Map<number, string>();
  for (const s of data.lessons) {
    const fields = {
      orderIndex: s.n - 1,
      titleUz: s.titleUz,
      objectiveUz: s.objectiveUz,
      equipmentUz: s.equipmentUz,
      theoryUz: s.theoryUz,
      procedureUz: [],
      isPublished: true,
    };
    const cur = byN.get(s.n);
    const lesson = cur
      ? await prisma.lesson.update({ where: { id: cur.id }, data: fields })
      : await prisma.lesson.create({ data: fields });
    lessonIds.set(s.n, lesson.id);
  }
  // mos kelmagan qolgan darslar — manbadagi darslardan keyin
  const rest = await prisma.lesson.findMany({
    where: { orderIndex: { gte: 1000 } },
    orderBy: { orderIndex: 'asc' },
  });
  for (const [i, l] of rest.entries()) {
    await prisma.lesson.update({ where: { id: l.id }, data: { orderIndex: data.lessons.length + i } });
  }

  // 2) Topshiriqlar va testlar
  let tasks = 0;
  let quizzes = 0;
  for (const s of data.lessons) {
    const lessonId = lessonIds.get(s.n)!;

    const oldA = await prisma.assignment.findMany({
      where: { lessonId, submissions: { none: {} } },
      select: { id: true },
    });
    if (oldA.length) await prisma.assignment.deleteMany({ where: { id: { in: oldA.map((a) => a.id) } } });
    // Mavzu topshiriqlari — mavzuga bitta (groupId = null, barcha guruhlar uchun).
    // Javobi bor eski topshiriqlar saqlanadi va mavzu darajasiga o'tkaziladi.
    await prisma.assignment.updateMany({ where: { lessonId }, data: { groupId: null } });
    const keep = new Set(
      (await prisma.assignment.findMany({ where: { lessonId }, select: { titleUz: true } })).map((a) => a.titleUz),
    );
    for (const t of s.tasks) {
      if (keep.has(t.titleUz.slice(0, 255))) continue;
      await prisma.assignment.create({
        data: {
          lessonId,
          groupId: null,
          createdById: owner.id,
          kind: 'TASK',
          titleUz: t.titleUz.slice(0, 255),
          descriptionUz: t.descriptionUz,
          maxScore: 100,
          allowLate: true,
        },
      });
      tasks++;
    }

    if (s.quiz) {
      await prisma.quiz.deleteMany({ where: { lessonId, submissions: { none: {} } } });
      const has = await prisma.quiz.findFirst({ where: { lessonId } });
      if (!has) {
        await prisma.quiz.create({
          data: {
            lessonId,
            titleUz: s.quiz.titleUz,
            passPercent: 60,
            isPublished: true,
            visibility: 'LIBRARY',
            ownerId: owner.id,
            questions: {
              create: s.quiz.questions.map((q, i) => ({
                orderIndex: i,
                type: 'SINGLE_CHOICE' as const,
                textUz: q.textUz,
                options: q.options as unknown as object,
              })),
            },
            groups: { create: groups.map((g) => ({ groupId: g.groupId })) },
          },
        });
        quizzes++;
      }
    }
    console.log(`${s.n}. ${s.titleUz}${byN.has(s.n) ? '' : ' (yangi)'} — topshiriq ${s.tasks.length}, test ${s.quiz?.questions.length ?? 0}`);
  }
  console.log(`tayyor: ${data.lessons.length} dars, ${tasks} topshiriq (barcha guruhlar uchun), ${quizzes} test`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
