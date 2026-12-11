-- Kurs tushunchasi olib tashlanadi: platforma bitta fanga (ekologiya) bag'ishlangan.
-- Mavzular (lessons) va bo'limlar (modules) — butun platforma bo'yicha yagona
-- tartiblangan ro'yxat; materiallar mavzuga biriktiriladi; guruhlar barcha
-- nashr etilgan mavzularni ko'radi (kurs↔guruh bog'lanishi yo'q).
--
-- Bir nechta kurs yoki arxivlangan mavzular bo'lgan bazada ham xavfsiz:
-- hech bir mavzu/bo'lim/material/topshiriq qatori o'chirilmaydi, faqat kurs
-- ustunlari tashlanadi.

-- 1) Kurs darajasidagi (lesson_id NULL) materiallar mavzuga biriktiriladi.
--    Darsi umuman yo'q kurs uchun yashirin "Umumiy materiallar" mavzusi yaratiladi.
INSERT INTO "lessons" ("id", "course_id", "order_index", "title_uz", "procedure_uz", "is_published", "created_at", "updated_at")
SELECT gen_random_uuid(), c."id", 0, left('Umumiy materiallar — ' || c."name_uz", 255), '[]'::jsonb, false, now(), now()
FROM "courses" c
WHERE EXISTS (SELECT 1 FROM "course_materials" m WHERE m."course_id" = c."id" AND m."lesson_id" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "lessons" l WHERE l."course_id" = c."id");

-- Kursning birinchi (arxivlanmagan bo'lsa afzal) mavzusiga.
UPDATE "course_materials" m
SET "lesson_id" = (
  SELECT l."id" FROM "lessons" l
  WHERE l."course_id" = m."course_id"
  ORDER BY (l."archived_at" IS NOT NULL), l."order_index", l."created_at", l."id"
  LIMIT 1
)
WHERE m."lesson_id" IS NULL;

-- 2) Talabaga ko'rinmagan kurslar (nashr etilmagan yoki oliy ta'limdan boshqa
--    darajadagi) mavzu va bo'limlari endi ham yashirin qoladi — kurs yo'qolgach
--    ular avtomatik ochilib ketmasin.
UPDATE "lessons" l
SET "is_published" = false
FROM "courses" c
WHERE c."id" = l."course_id"
  AND l."is_published" = true
  AND (c."is_published" = false OR c."education_level" <> 'oliy-talim');

UPDATE "modules" md
SET "is_published" = false
FROM "courses" c
WHERE c."id" = md."course_id"
  AND md."is_published" = true
  AND (c."is_published" = false OR c."education_level" <> 'oliy-talim');

-- 3) Mavzular yagona ketma-ketlikka qayta raqamlanadi: avval arxivlanmaganlar
--    (kurs yaratilgan vaqt, kurs ichidagi tartib bo'yicha), so'ng arxivlanganlar.
--    Bitta kursli bazada tartib o'zgarmaydi.
DROP INDEX IF EXISTS "lessons_course_order_unique";

WITH ordered AS (
  SELECT l."id",
         (row_number() OVER (
            ORDER BY (l."archived_at" IS NOT NULL), c."created_at", c."id", l."order_index", l."created_at", l."id"
          ) - 1)::smallint AS rn
  FROM "lessons" l
  JOIN "courses" c ON c."id" = l."course_id"
)
UPDATE "lessons" l SET "order_index" = o.rn FROM ordered o WHERE o."id" = l."id";

CREATE UNIQUE INDEX "lessons_order_unique" ON "lessons"("order_index");

-- 4) Bo'limlar ham yagona ketma-ketlikka.
DROP INDEX IF EXISTS "modules_course_order_unique";

WITH ordered AS (
  SELECT md."id",
         (row_number() OVER (ORDER BY c."created_at", c."id", md."order_index", md."created_at", md."id") - 1)::smallint AS rn
  FROM "modules" md
  JOIN "courses" c ON c."id" = md."course_id"
)
UPDATE "modules" md SET "order_index" = o.rn FROM ordered o WHERE o."id" = md."id";

CREATE UNIQUE INDEX "modules_order_unique" ON "modules"("order_index");

-- 5) Kurs ustunlari tashlanadi (FK va indekslar bilan).
ALTER TABLE "lessons" DROP CONSTRAINT IF EXISTS "lessons_course_id_fkey";
DROP INDEX IF EXISTS "lessons_course_id_idx";
ALTER TABLE "lessons" DROP COLUMN "course_id";

ALTER TABLE "modules" DROP CONSTRAINT IF EXISTS "modules_course_id_fkey";
DROP INDEX IF EXISTS "modules_course_id_idx";
ALTER TABLE "modules" DROP COLUMN "course_id";

ALTER TABLE "assignments" DROP CONSTRAINT IF EXISTS "assignments_course_id_fkey";
DROP INDEX IF EXISTS "assignments_course_id_idx";
ALTER TABLE "assignments" DROP COLUMN "course_id";

ALTER TABLE "course_materials" DROP CONSTRAINT IF EXISTS "course_materials_course_id_fkey";
DROP INDEX IF EXISTS "course_materials_course_id_idx";
ALTER TABLE "course_materials" DROP COLUMN "course_id";

-- 6) Materiallar jadvali: mavzu majburiy, nomi lesson_materials.
ALTER TABLE "course_materials" ALTER COLUMN "lesson_id" SET NOT NULL;
ALTER TABLE "course_materials" RENAME TO "lesson_materials";
ALTER TABLE "lesson_materials" RENAME CONSTRAINT "course_materials_pkey" TO "lesson_materials_pkey";
ALTER TABLE "lesson_materials" RENAME CONSTRAINT "course_materials_lesson_id_fkey" TO "lesson_materials_lesson_id_fkey";
ALTER INDEX "course_materials_storage_key_key" RENAME TO "lesson_materials_storage_key_key";
ALTER INDEX "course_materials_lesson_id_idx" RENAME TO "lesson_materials_lesson_id_idx";

-- 7) Kurs↔guruh bog'lanishi, kurslar va ta'lim darajalari.
DROP TABLE "course_groups";
DROP TABLE "courses";
DROP TABLE "education_level_items";
DROP TYPE "EducationLevel";
