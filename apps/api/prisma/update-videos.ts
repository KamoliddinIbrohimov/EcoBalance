/**
 * Mavzulardagi video darsliklarni yangilash (kontentni o'chirmaydi):
 *   * REPLACE_DIR — "N-dars_Nom.mp4" fayllar: storageKey'i "-N-dars_Nom.mp4" bilan tugaydigan
 *     video material o'sha kalit ustiga qayta yoziladi, hajmi yangilanadi;
 *   * NEW_DIR — NEW_LESSONS ro'yxatidagi fayllar: ro'yxat oxiriga yangi mavzu + video materiali
 *     (shu nomdagi dars bor bo'lsa, qayta yaratilmaydi — videosi yo'q bo'lsa qo'shiladi, bor bo'lsa almashtiriladi).
 *   * LESSONS_JSON — NEW_LESSONS o'rniga JSON fayl: [{ file, title, objective?, equipment?, theory?,
 *     beforeTitle? }]. beforeTitle berilsa, yangi mavzu o'sha mavzudan oldinga qo'yiladi.
 *
 *   DATABASE_URL=... S3_ENDPOINT=... S3_ACCESS_KEY=... S3_SECRET_KEY=... \
 *   REPLACE_DIR=D:/holofan_videolar/dec7/fixed NEW_DIR=D:/holofan_videolar/dec7/new \
 *   CONFIRM=yes tsx prisma/update-videos.ts
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type NewLesson = {
  file: string;
  title: string;
  objective?: string;
  equipment?: string;
  theory?: string;
  beforeTitle?: string;
};

const DEFAULT_LESSONS: NewLesson[] = [
  { file: 'Ozbekiston_tabiat_yodgorliklari.mp4', title: 'O‘zbekiston tabiat yodgorliklari' },
  { file: 'Ozbekistonning_ekologik_siyosati.mp4', title: 'O‘zbekistonning hozirgi ekologik siyosati' },
  { file: 'Ekologiyada_qollaniladigan_usullar.mp4', title: 'Ekologiyada qo‘llaniladigan usullar' },
  { file: 'Inson_va_tabiiy_landshaftlar.mp4', title: 'Inson va tabiiy landshaftlar' },
];
const NEW_LESSONS: NewLesson[] = process.env.LESSONS_JSON
  ? (JSON.parse(readFileSync(process.env.LESSONS_JSON, 'utf8')) as NewLesson[])
  : DEFAULT_LESSONS;

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`${name} o'rnatilmagan`);
  return v;
}

async function main() {
  if (process.env.CONFIRM !== 'yes') throw new Error('CONFIRM=yes kerak (bu skript videolarni almashtiradi)');
  const bucket = env('S3_BUCKET_PRIVATE', 'ecobalance-private');
  const s3 = new S3Client({
    region: env('S3_REGION', 'us-east-1'),
    endpoint: env('S3_ENDPOINT'),
    forcePathStyle: true,
    credentials: { accessKeyId: env('S3_ACCESS_KEY'), secretAccessKey: env('S3_SECRET_KEY') },
  });
  const put = (key: string, path: string) =>
    s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: readFileSync(path), ContentType: 'video/mp4' }));

  // 1) Mavjud videolarni almashtirish
  const replaceDir = process.env.REPLACE_DIR;
  if (replaceDir) {
    for (const file of readdirSync(replaceDir).filter((f) => /^\d+-dars_.*\.mp4$/i.test(f))) {
      const path = join(replaceDir, file);
      const m = await prisma.lessonMaterial.findFirst({
        where: { mimeType: { startsWith: 'video/' }, storageKey: { endsWith: `-${file}` } },
      });
      if (!m) {
        console.log(`? ${file}: mos material topilmadi — o'tkazib yuborildi`);
        continue;
      }
      await put(m.storageKey, path);
      const size = statSync(path).size;
      await prisma.lessonMaterial.update({ where: { id: m.id }, data: { sizeBytes: size } });
      console.log(`~ ${file} (${(size / 1048576).toFixed(1)} MB)`);
    }
  }

  // 2) Yangi darslar
  const newDir = process.env.NEW_DIR;
  if (newDir) {
    const uploader = await prisma.user.findFirst({
      where: { roles: { some: { role: { slug: 'TEACHER' } } } },
      orderBy: { createdAt: 'asc' },
    });
    for (const { file, title, objective, equipment, theory, beforeTitle } of NEW_LESSONS) {
      const path = join(newDir, file);
      if (!existsSync(path)) {
        console.log(`? ${file}: fayl yo'q`);
        continue;
      }
      let lesson = await prisma.lesson.findFirst({ where: { titleUz: title, archivedAt: null } });
      if (!lesson) {
        const last = await prisma.lesson.aggregate({ _max: { orderIndex: true } });
        let orderIndex = (last._max.orderIndex ?? -1) + 1;
        const before = beforeTitle
          ? await prisma.lesson.findFirst({ where: { titleUz: beforeTitle, archivedAt: null } })
          : null;
        if (before) {
          // order_index unique: avval katta siljitib, keyin joyiga qaytariladi
          orderIndex = before.orderIndex;
          await prisma.$transaction([
            prisma.$executeRaw`UPDATE lessons SET order_index = order_index + 1000 WHERE order_index >= ${orderIndex}`,
            prisma.$executeRaw`UPDATE lessons SET order_index = order_index - 999 WHERE order_index >= ${orderIndex + 1000}`,
          ]);
        }
        lesson = await prisma.lesson.create({
          data: {
            orderIndex,
            titleUz: title,
            objectiveUz: objective ?? null,
            equipmentUz: equipment ?? null,
            theoryUz: theory ?? null,
            isPublished: true,
          },
        });
      }
      const size = statSync(path).size;
      const existing = await prisma.lessonMaterial.findFirst({
        where: { lessonId: lesson.id, mimeType: { startsWith: 'video/' } },
      });
      if (existing) {
        await put(existing.storageKey, path);
        await prisma.lessonMaterial.update({ where: { id: existing.id }, data: { sizeBytes: size } });
      } else {
        const storageKey = `materials/${lesson.id}/${randomBytes(8).toString('hex')}-${file}`;
        await put(storageKey, path);
        await prisma.lessonMaterial.create({
          data: {
            lessonId: lesson.id,
            fileName: file,
            storageKey,
            mimeType: 'video/mp4',
            sizeBytes: size,
            uploadedBy: uploader?.id ?? null,
          },
        });
      }
      console.log(`+ ${lesson.orderIndex + 1}. ${title} (${(size / 1048576).toFixed(1)} MB)`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
