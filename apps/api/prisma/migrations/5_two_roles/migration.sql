-- Rollar ikkita qoladi: TEACHER (platformaning to'liq egasi) va STUDENT.
-- Bosh administrator hisoblari o'qituvchiga aylantiriladi, SUPER_ADMIN roli o'chiriladi.

-- 0) "Faqat bitta SUPER_ADMIN" trigger'i endi kerak emas (enum o'zgargach xato beradi).
DROP TRIGGER IF EXISTS user_roles_super_admin_singleton_trigger ON "user_roles";
DROP FUNCTION IF EXISTS enforce_super_admin_singleton();

-- 1) O'qituvchi roli bo'lmasa — yaratiladi.
INSERT INTO "roles" ("id", "slug", "name_uz", "created_at", "updated_at")
SELECT gen_random_uuid(), 'TEACHER', 'O‘qituvchi', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "roles" WHERE "slug" = 'TEACHER');

-- 2) SUPER_ADMIN foydalanuvchilarga TEACHER roli beriladi.
INSERT INTO "user_roles" ("user_id", "role_id", "created_at")
SELECT ur."user_id", t."id", now()
FROM "user_roles" ur
JOIN "roles" a ON a."id" = ur."role_id" AND a."slug" = 'SUPER_ADMIN'
CROSS JOIN "roles" t
WHERE t."slug" = 'TEACHER'
ON CONFLICT DO NOTHING;

-- 3) SUPER_ADMIN roli (va unga bog'langan user_roles, role_permissions) o'chiriladi.
DELETE FROM "roles" WHERE "slug" = 'SUPER_ADMIN';

-- 4) Enum qayta yaratiladi.
ALTER TYPE "RoleSlug" RENAME TO "RoleSlug_old";
CREATE TYPE "RoleSlug" AS ENUM ('TEACHER', 'STUDENT');
ALTER TABLE "roles" ALTER COLUMN "slug" TYPE "RoleSlug" USING "slug"::text::"RoleSlug";
DROP TYPE "RoleSlug_old";
