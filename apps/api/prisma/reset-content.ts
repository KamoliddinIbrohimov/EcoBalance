/**
 * Lokal bazani "noldan" boshlash: barcha mavzular (darslar), bo'limlar, materiallar,
 * testlar va topshiriqlar o'chiriladi; o'rniga har bir video darslik uchun mavzu
 * yaratiladi (video — mavzuning Video bo'limida). Foydalanuvchilar, guruhlar va
 * sozlamalar saqlanadi.
 *
 *   DATABASE_URL=... S3_ENDPOINT=... S3_ACCESS_KEY=... S3_SECRET_KEY=... \
 *   VIDEOS_DIR=D:/eco_backup_2026-12-10/videos CONFIRM=yes tsx prisma/reset-content.ts
 *
 * Faqat lokal/sinov bazasi uchun. CONFIRM=yes bo'lmasa hech narsa o'chirmaydi.
 */
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { CreateBucketCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const TITLES: Record<string, string> = {
  '1': 'Orol bo‘yi muammolari',
  '3': 'Hayvonot olamini muhofaza qilish',
  '4': 'O‘simlik qoplamini muhofaza qilish',
  '5': 'Qishloq xo‘jaligi va biosfera',
  '6': 'Suv muhitiga moslashish',
  '7': 'Tuproq muhitiga moslashish',
  '8': 'Shaharlarda shovqin',
  '9': 'Biosfera chegaralari',
};

function env(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`${name} o'rnatilmagan`);
  return v;
}

async function main() {
  if (process.env.CONFIRM !== 'yes') throw new Error('CONFIRM=yes kerak (bu skript kontentni o‘chiradi)');
  const dir = env('VIDEOS_DIR');
  const bucket = env('S3_BUCKET_PRIVATE', 'ecobalance-private');
  const s3 = new S3Client({
    region: env('S3_REGION', 'us-east-1'),
    endpoint: env('S3_ENDPOINT'),
    forcePathStyle: true,
    credentials: { accessKeyId: env('S3_ACCESS_KEY'), secretAccessKey: env('S3_SECRET_KEY') },
  });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }

  // 1) Eski kontent (mavzu o'chsa materiallari ham kaskad o'chadi; MinIO obyektlari qoladi)
  const removed = await prisma.$transaction([
    prisma.assignment.deleteMany({}),
    prisma.quiz.deleteMany({}),
    prisma.lesson.deleteMany({}),
  ]);
  console.log(
    `o'chirildi: topshiriq=${removed[0].count} test=${removed[1].count} mavzu=${removed[2].count}`,
  );

  const owner = await prisma.user.findFirst({
    where: { roles: { some: { role: { slug: 'TEACHER' } } } },
    orderBy: { createdAt: 'asc' },
  });

  // 2) Mavzular va videolar
  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.mp4'))
    .sort((a, b) => parseInt(a) - parseInt(b));
  for (const [i, file] of files.entries()) {
    const n = String(parseInt(file));
    const title = TITLES[n] ?? file.replace(/^\d+-dars_/, '').replace(/\.mp4$/i, '').replace(/_/g, ' ');
    const lesson = await prisma.lesson.create({
      data: { orderIndex: i, titleUz: title, isPublished: true },
    });
    const path = join(dir, file);
    const size = statSync(path).size;
    const storageKey = `materials/${lesson.id}/${randomBytes(8).toString('hex')}-${file}`;
    await s3.send(
      new PutObjectCommand({ Bucket: bucket, Key: storageKey, Body: readFileSync(path), ContentType: 'video/mp4' }),
    );
    await prisma.lessonMaterial.create({
      data: {
        lessonId: lesson.id,
        fileName: file,
        storageKey,
        mimeType: 'video/mp4',
        sizeBytes: size,
        uploadedBy: owner?.id ?? null,
      },
    });
    console.log(`+ ${i + 1}. ${title} (${(size / 1048576).toFixed(1)} MB)`);
  }
  console.log(`tayyor: ${files.length} mavzu`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
