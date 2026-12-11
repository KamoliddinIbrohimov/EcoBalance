-- Dars "turi" (ma'ruza/amaliy/...) endi ishlatilmaydi: har bir dars — oddiy mavzu.
DROP INDEX IF EXISTS "lessons_lesson_type_idx";
ALTER TABLE "lessons" DROP COLUMN IF EXISTS "lesson_type";
DROP TYPE IF EXISTS "LessonType";
