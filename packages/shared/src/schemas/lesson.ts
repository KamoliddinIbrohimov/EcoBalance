import { z } from 'zod';

// ---------------------------------------------------------------
// Mavzu (dars)
//
// Platforma bitta fanga (ekologiya) bag'ishlangan: kurs tushunchasi yo'q.
// Mavzular — yagona tartiblangan ro'yxat (orderIndex butun platforma
// bo'yicha noyob).
// ---------------------------------------------------------------

export const lessonSchema = z.object({
  id: z.string().uuid(),
  orderIndex: z.number().int().nonnegative(),
  titleUz: z.string(),
  objectiveUz: z.string().nullable(),
  equipmentUz: z.string().nullable(),
  theoryUz: z.string().nullable(),
  procedureUz: z.array(z.string()),
  isPublished: z.boolean(),
  archivedAt: z.string().datetime().nullable(),
  estimatedMinutes: z.number().int().nullable(),
  /** Muqova: nazariyadagi birinchi rasm manzili (http(s) yoki "/" bilan boshlanadi); rasm bo'lmasa null. */
  coverUrl: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type LessonDto = z.infer<typeof lessonSchema>;

export const createLessonSchema = z.object({
  /** Ko'rsatilmasa — oxiriga (eng katta tartib + 1). */
  orderIndex: z.coerce.number().int().min(0).max(9999).optional(),
  titleUz: z.string().min(2).max(255),
  objectiveUz: z.string().max(2000).nullable().optional(),
  equipmentUz: z.string().max(2000).nullable().optional(),
  theoryUz: z.string().max(50_000).nullable().optional(),
  procedureUz: z.array(z.string().min(1).max(4000)).default([]),
  isPublished: z.boolean().default(true),
  estimatedMinutes: z.coerce.number().int().min(1).max(600).nullable().optional(),
});
export type CreateLessonInput = z.infer<typeof createLessonSchema>;

export const updateLessonSchema = z.object({
  orderIndex: z.coerce.number().int().min(0).max(9999).optional(),
  titleUz: z.string().min(2).max(255).optional(),
  objectiveUz: z.string().max(2000).nullable().optional(),
  equipmentUz: z.string().max(2000).nullable().optional(),
  theoryUz: z.string().max(50_000).nullable().optional(),
  procedureUz: z.array(z.string().min(1).max(4000)).optional(),
  isPublished: z.boolean().optional(),
  estimatedMinutes: z.coerce.number().int().min(1).max(600).nullable().optional(),
});
export type UpdateLessonInput = z.infer<typeof updateLessonSchema>;

// ---------------------------------------------------------------
// Mavzu materiali (fayl)
// ---------------------------------------------------------------

export const lessonMaterialSchema = z.object({
  id: z.string().uuid(),
  lessonId: z.string().uuid(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  uploadedBy: z.string().uuid().nullable(),
  createdAt: z.string().datetime(),
});
export type LessonMaterialDto = z.infer<typeof lessonMaterialSchema>;

export const materialQuerySchema = z.object({
  lessonId: z.string().uuid().optional(),
});
export type MaterialQuery = z.infer<typeof materialQuerySchema>;
