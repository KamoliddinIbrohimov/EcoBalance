import type { LessonMaterial, Prisma } from '@prisma/client';
import type { LessonDto, LessonMaterialDto } from '@eco/shared';

export const LESSON_SELECT = {
  id: true,
  orderIndex: true,
  titleUz: true,
  objectiveUz: true,
  equipmentUz: true,
  theoryUz: true,
  procedureUz: true,
  isPublished: true,
  archivedAt: true,
  estimatedMinutes: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.LessonSelect;

export type LessonRow = Prisma.LessonGetPayload<{ select: typeof LESSON_SELECT }>;

/** Markdown rasm: `![alt](url)` yoki `![alt](url "sarlavha")`. */
const MD_IMAGE = /!\[[^\]]*\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^)]*["'])?\s*\)/g;

/**
 * Mavzu muqovasi — nazariyadagi birinchi rasm. Faqat http(s) yoki ildizga
 * nisbiy ("/...", lekin "//..." emas) manzillar; topilmasa null.
 */
export function lessonCoverUrl(theory: string | null | undefined): string | null {
  if (!theory) return null;
  for (const m of theory.matchAll(MD_IMAGE)) {
    const url = m[1]!;
    if (/^https?:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//'))) return url;
  }
  return null;
}

export function toLessonDto(row: LessonRow): LessonDto {
  // procedureUz JSONB — eski yozuvlarda massiv bo'lmasligi yoki aralash bo'lishi mumkin.
  const procedure = Array.isArray(row.procedureUz)
    ? row.procedureUz.filter((v): v is string => typeof v === 'string')
    : [];
  return {
    ...row,
    procedureUz: procedure,
    coverUrl: lessonCoverUrl(row.theoryUz),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Yopiq (release ochilmagan) mavzu: sarlavha qoladi, mazmun kesiladi. */
export function stripLessonBody(dto: LessonDto): LessonDto {
  return { ...dto, objectiveUz: null, equipmentUz: null, theoryUz: null, procedureUz: [] };
}

export function toMaterialDto(r: LessonMaterial): LessonMaterialDto {
  return {
    id: r.id,
    lessonId: r.lessonId,
    fileName: r.fileName,
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
    uploadedBy: r.uploadedBy,
    createdAt: r.createdAt.toISOString(),
  };
}
