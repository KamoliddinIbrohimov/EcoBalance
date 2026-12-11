-- Mavzu topshiriqlari guruhga emas, MAVZUGA tegishli bo'ladi.
--
-- Avval har bir mavzu topshirig'i har guruh uchun alohida nusxa qilib
-- yaratilardi (yangi guruh topshiriqlarni ko'rmasdi, ustoz mavzu sahifasida
-- har topshiriqni guruhlar soni marta ko'rardi). Endi:
--   * group_id NULL — mavzu darajasidagi topshiriq, barcha guruh talabalariga
--     ko'rinadi (mavzu ko'rinish qoidalari amal qiladi);
--   * group_id bor — eski ma'no (faqat shu guruh uchun), masalan mavzusiz
--     topshiriqlar.
--
-- Haqiqiy javoblari bor bazada ham xavfsiz: nusxalarning javoblari va
-- uzaytirishlari bitta qoldirilgan topshiriqqa ko'chiriladi.
-- Mavzusiz (lesson_id NULL) topshiriqlarga tegilmaydi.

-- 1) group_id ixtiyoriy.
ALTER TABLE "assignments" ALTER COLUMN "group_id" DROP NOT NULL;

-- 2) Nusxalar: (lesson_id, kind, title_uz, description_uz, quiz_id) bir xil
--    bo'lgan mavzu topshiriqlari. Har to'plamdan eng birinchi yaratilgani
--    (created_at, keyin id) qoladi. Nusxalar orasida farq qiluvchi sozlamalar
--    (due_at, max_score, allow_late, starts_at/ends_at, ilova fayl va h.k.) —
--    qoldirilgan topshiriqniki olinadi. PARTITION BY NULL'larni teng hisoblaydi.
CREATE TEMP TABLE "_assignment_dupes" AS
SELECT t."id" AS "dup_id", t."survivor_id"
FROM (
  SELECT
    a."id",
    first_value(a."id") OVER (
      PARTITION BY a."lesson_id", a."kind", a."title_uz", coalesce(a."description_uz", ''), a."quiz_id"
      ORDER BY a."created_at", a."id"
    ) AS "survivor_id"
  FROM "assignments" a
  WHERE a."lesson_id" IS NOT NULL
) t
WHERE t."id" <> t."survivor_id";

-- 3) Javoblar: (assignment_id, student_id) unique. Bitta talabaning bir
--    to'plamda bir nechta javobi bo'lsa (guruh almashtirgan talaba) — eng
--    so'nggi yangilangani (submitted_at / graded_at / attempt_started_at
--    eng kechi) qoladi, qolganlari (revision'lari bilan) o'chiriladi.
CREATE TEMP TABLE "_submission_ranked" AS
SELECT
  s."id",
  row_number() OVER (
    PARTITION BY coalesce(d."survivor_id", s."assignment_id"), s."student_id"
    ORDER BY greatest(s."submitted_at", s."graded_at", s."attempt_started_at") DESC, s."id" DESC
  ) AS "rn"
FROM "assignment_submissions" s
LEFT JOIN "_assignment_dupes" d ON d."dup_id" = s."assignment_id"
WHERE s."assignment_id" IN (
  SELECT "dup_id" FROM "_assignment_dupes"
  UNION
  SELECT "survivor_id" FROM "_assignment_dupes"
);

DELETE FROM "assignment_submissions" s
USING "_submission_ranked" r
WHERE r."id" = s."id" AND r."rn" > 1;

UPDATE "assignment_submissions" s
SET "assignment_id" = d."survivor_id"
FROM "_assignment_dupes" d
WHERE s."assignment_id" = d."dup_id";

-- 4) Uzaytirishlar: (assignment_id, student_id) unique — eng so'nggi
--    yaratilgani qoladi (jadvalda updated_at yo'q).
CREATE TEMP TABLE "_accommodation_ranked" AS
SELECT
  c."id",
  row_number() OVER (
    PARTITION BY coalesce(d."survivor_id", c."assignment_id"), c."student_id"
    ORDER BY c."created_at" DESC, c."id" DESC
  ) AS "rn"
FROM "assignment_accommodations" c
LEFT JOIN "_assignment_dupes" d ON d."dup_id" = c."assignment_id"
WHERE c."assignment_id" IN (
  SELECT "dup_id" FROM "_assignment_dupes"
  UNION
  SELECT "survivor_id" FROM "_assignment_dupes"
);

DELETE FROM "assignment_accommodations" c
USING "_accommodation_ranked" r
WHERE r."id" = c."id" AND r."rn" > 1;

UPDATE "assignment_accommodations" c
SET "assignment_id" = d."survivor_id"
FROM "_assignment_dupes" d
WHERE c."assignment_id" = d."dup_id";

-- 5) Nusxaga ishora qiluvchi o'quv hodisalari va bildirishnoma havolalari
--    qoldirilgan topshiriqqa yo'naltiriladi (FK yo'q, lekin havola buzilmasin).
UPDATE "study_events" e
SET "ref_id" = d."survivor_id"
FROM "_assignment_dupes" d
WHERE e."type" = 'ASSIGNMENT_SUBMIT' AND e."ref_id" = d."dup_id";

UPDATE "notifications" n
SET "data" = jsonb_set(n."data", '{assignmentId}', to_jsonb(d."survivor_id"::text))
FROM "_assignment_dupes" d
WHERE jsonb_typeof(n."data") = 'object'
  AND n."data" ->> 'assignmentId' = d."dup_id"::text;

-- 6) Nusxalar o'chiriladi (javob/uzaytirishlari allaqachon ko'chirilgan).
DELETE FROM "assignments" a
USING "_assignment_dupes" d
WHERE a."id" = d."dup_id";

-- 7) Barcha mavzu topshiriqlari — mavzu darajasida (barcha guruhlar uchun).
UPDATE "assignments" SET "group_id" = NULL WHERE "lesson_id" IS NOT NULL;

DROP TABLE "_accommodation_ranked";
DROP TABLE "_submission_ranked";
DROP TABLE "_assignment_dupes";
