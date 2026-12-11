/**
 * Idempotent seed: 2 ta rol (o'qituvchi, talaba) va birinchi o'qituvchi hisobi.
 * Mavjud yozuvlarga tegmaydi — prod'da ham xavfsiz.
 *
 * Mavzular (darslar) kontenti seed'da yaratilmaydi: u o'qituvchi paneli yoki
 * prisma/reset-content.ts, platforma26.ts, update-videos.ts skriptlari orqali kiritiladi.
 */
import { ROLE_LABELS_UZ } from '@eco/shared';
import { PrismaClient, RoleSlug } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  for (const slug of Object.values(RoleSlug)) {
    await prisma.role.upsert({
      where: { slug },
      update: {},
      create: { slug, nameUz: ROLE_LABELS_UZ[slug] },
    });
  }

  // Birinchi o'qituvchi (platforma egasi) — SUPER_ADMIN_* env nomlari moslik uchun saqlangan.
  const teacherRole = await prisma.role.findUniqueOrThrow({ where: { slug: 'TEACHER' } });
  const hasTeacher = await prisma.userRole.count({ where: { roleId: teacherRole.id } });
  if (!hasTeacher) {
    const email = (process.env.SUPER_ADMIN_EMAIL ?? 'admin@eco-balance.uz').toLowerCase();
    await prisma.user.create({
      data: {
        email,
        firstName: process.env.SUPER_ADMIN_FIRST_NAME ?? 'Bosh',
        lastName: process.env.SUPER_ADMIN_LAST_NAME ?? 'Administrator',
        passwordHash: await argon2.hash(process.env.SUPER_ADMIN_PASSWORD ?? 'ChangeMe!2026', {
          type: argon2.argon2id,
        }),
        emailVerifiedAt: new Date(),
        roles: { create: { roleId: teacherRole.id } },
      },
    });
    console.log(`✓ o'qituvchi hisobi yaratildi: ${email}`);
  }

  await runDataImportsOnce();
  console.log('✓ seed tayyor');
}

/**
 * Bosh sahifa kartalari uchun ilgari yuklangan (past sifatli) rasmlar sozlamasini
 * olib tashlaydi — standart rasmlar (public/images/home/*-v2.jpg) ko'rinadi.
 */
async function resetHomeMedia() {
  const { count } = await prisma.platformSetting.deleteMany({
    where: { key: { in: ['home_card_eco_image', 'home_card_edu_image'] } },
  });
  console.log(`✓ Bosh sahifa rasmlari standartga qaytarildi (${count} ta sozlama)`);
  return true;
}

/**
 * Bir martalik importlar. Bajarilgani platform_settings'dagi belgi bilan
 * qayd etiladi — keyin admin o'chirsa yoki o'zgartirsa, qayta yaratilmaydi.
 *
 * Eski kurs slug'lariga bog'langan kontent importlari (pdv-*, oliy-ekologiya,
 * ekologiya-fayllar, video-*, raxmatullayeva) 7_drop_courses bilan olib
 * tashlandi: ular prod'da allaqachon bajarilgan, yangi bazada esa kurslar
 * bo'lmagani uchun hech narsa qilmasdi.
 */
async function runDataImportsOnce() {
  const imports: Array<[key: string, run: () => Promise<boolean>]> = [
    ['data_import:home-media-reset-v1', resetHomeMedia],
  ];
  for (const [key, run] of imports) {
    if (await prisma.platformSetting.findUnique({ where: { key } })) continue;
    // Bitta import yiqilsa (masalan, MinIO vaqtincha yo'q) qolganlari bajarilaveradi;
    // belgi qo'yilmaydi — keyingi ishga tushishda qayta urinadi.
    try {
      if (await run()) {
        await prisma.platformSetting.create({ data: { key, value: new Date().toISOString() } });
      }
    } catch (err) {
      console.error(`✗ ${key}:`, err);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
