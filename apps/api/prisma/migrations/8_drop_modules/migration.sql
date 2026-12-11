-- Bo'limlar (modules) tushunchasi butunlay olib tashlanadi: mavzular — yagona
-- tartiblangan ro'yxat, guruh release qoidalari faqat mavzu darajasida.
--
-- Bo'limlari bor bazada ham xavfsiz: hech bir mavzu yoki topshiriq qatori
-- o'chirilmaydi; bo'lim orqali berilgan yopiqlik saqlanib qoladi.

-- 1) Nashr etilmagan bo'limdagi mavzular talabaga yashirin edi — bo'lim
--    yo'qolgach ular avtomatik ochilib ketmasin.
UPDATE "lessons" l
SET "is_published" = false
FROM "modules" md
WHERE md."id" = l."module_id"
  AND l."is_published" = true
  AND md."is_published" = false;

-- 2) Bo'lim darajasidagi release qoidasi uning mavzulariga ko'chiriladi
--    (mavzuning o'z qoidasi bo'lsa — u ustun edi, tegilmaydi).
INSERT INTO "group_lesson_releases" ("id", "group_id", "lesson_id", "module_id", "opens_at", "closes_at", "status", "created_at", "updated_at")
SELECT gen_random_uuid(), r."group_id", l."id", NULL, r."opens_at", r."closes_at", r."status", now(), now()
FROM "group_lesson_releases" r
JOIN "lessons" l ON l."module_id" = r."module_id"
WHERE r."lesson_id" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "group_lesson_releases" x
    WHERE x."group_id" = r."group_id" AND x."lesson_id" = l."id"
  );

-- 3) Faqat bo'limga tegishli (lesson_id NULL) release qatorlari o'chiriladi.
DELETE FROM "group_lesson_releases" WHERE "lesson_id" IS NULL;

-- 4) (group_id, lesson_id) takrorlari (eski unique'da NULL module_id teng
--    hisoblanmagan) — eng so'nggi yangilangani qoladi.
DELETE FROM "group_lesson_releases" r
USING "group_lesson_releases" newer
WHERE newer."group_id" = r."group_id"
  AND newer."lesson_id" = r."lesson_id"
  AND (newer."updated_at", newer."id") > (r."updated_at", r."id");

-- 5) group_lesson_releases: module_id tashlanadi, lesson_id majburiy,
--    unique — (group_id, lesson_id).
DROP INDEX IF EXISTS "group_release_unique";
ALTER TABLE "group_lesson_releases" DROP CONSTRAINT IF EXISTS "group_lesson_releases_module_id_fkey";
DROP INDEX IF EXISTS "group_lesson_releases_module_id_idx";
ALTER TABLE "group_lesson_releases" DROP COLUMN "module_id";
ALTER TABLE "group_lesson_releases" ALTER COLUMN "lesson_id" SET NOT NULL;
CREATE UNIQUE INDEX "group_release_unique" ON "group_lesson_releases"("group_id", "lesson_id");

-- 6) lessons.module_id
ALTER TABLE "lessons" DROP CONSTRAINT IF EXISTS "lessons_module_id_fkey";
DROP INDEX IF EXISTS "lessons_module_id_idx";
ALTER TABLE "lessons" DROP COLUMN "module_id";

-- 7) assignments.module_id (FK yo'q edi)
DROP INDEX IF EXISTS "assignments_module_id_idx";
ALTER TABLE "assignments" DROP COLUMN "module_id";

-- 8) Bo'limlar jadvali
DROP TABLE "modules";
