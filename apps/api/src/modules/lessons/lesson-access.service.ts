import { Injectable } from '@nestjs/common';
import type { GroupLessonRelease, Prisma } from '@prisma/client';

import { previewGroupOf } from '../../common/preview';
import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isStudent } from '../auth/actor';

/** Talabaga ko'rinadigan mavzu: nashr etilgan va arxivlanmagan. */
export const STUDENT_LESSON_WHERE = {
  isPublished: true,
  archivedAt: null,
} satisfies Prisma.LessonWhereInput;

/** Ko'rinish tekshiruvi uchun mavzuning minimal ko'rinishi. */
export interface LessonVisibility {
  id: string;
  isPublished: boolean;
  archivedAt: Date | null;
}

export const LESSON_VISIBILITY_SELECT = {
  id: true,
  isPublished: true,
  archivedAt: true,
} satisfies Prisma.LessonSelect;

type ReleaseState = Pick<GroupLessonRelease, 'status' | 'opensAt' | 'closesAt'>;

/**
 * LOCKED — doim yopiq. closesAt o'tgan bo'lsa — yopiq. OPEN — ochiq.
 * SCHEDULED — opensAt yetib kelgandan keyin ochiq.
 */
export function isReleaseOpen(r: ReleaseState, now = Date.now()): boolean {
  if (r.status === 'LOCKED') return false;
  if (r.closesAt && r.closesAt.getTime() < now) return false;
  if (r.status === 'OPEN') return true;
  return !!r.opensAt && r.opensAt.getTime() <= now;
}

/** Guruhning mavzu release'lari. */
export class ReleaseLookup {
  private readonly byLesson = new Map<string, ReleaseState>();

  constructor(releases: GroupLessonRelease[]) {
    for (const r of releases) this.byLesson.set(r.lessonId, r);
  }

  /** Release yo'q — mavzu standart bo'yicha ochiq. */
  isOpen(lesson: { id: string }): boolean {
    const rel = this.byLesson.get(lesson.id);
    return !rel || isReleaseOpen(rel);
  }
}

/**
 * Mavzular kontentiga kirish siyosati (mavzular, materiallar):
 * - o'qituvchi — hammasi (ko'rish va tahrirlash);
 * - talaba — FAOL guruhda bo'lsa, nashr etilgan va arxivlanmagan mavzular;
 *   guruh release'lari (LOCKED/SCHEDULED) mazmunni yopadi.
 * Ko'rinmaydigan resurs uchun 404.
 */
@Injectable()
export class LessonAccess {
  constructor(private readonly prisma: PrismaService) {}

  /** Talabaning faol guruhi; guruhsiz yoki guruh nofaol bo'lsa null. */
  async activeGroupId(studentId: string): Promise<string | null> {
    const pv = previewGroupOf(studentId);
    if (pv) return pv;
    const member = await this.prisma.groupMember.findUnique({
      where: { studentId },
      select: { groupId: true, group: { select: { isActive: true } } },
    });
    return member?.group.isActive ? member.groupId : null;
  }

  /** Talaba faol guruhda bo'lmasa — mavzular unga umuman ko'rinmaydi. */
  async studentHasAccess(actor: Actor): Promise<boolean> {
    return !isStudent(actor) || !!(await this.activeGroupId(actor.id));
  }

  /** Mavzu (mazmuni emas, mavjudligi) shu foydalanuvchiga ko'rinadimi. */
  async canView(lesson: LessonVisibility, actor: Actor): Promise<boolean> {
    if (!isStudent(actor)) return true;
    if (!lesson.isPublished || lesson.archivedAt) return false;
    return this.studentHasAccess(actor);
  }

  /** Talaba guruhining release'lari; guruh yo'q bo'lsa — bo'sh (hammasi ochiq). */
  async releasesFor(studentId: string): Promise<ReleaseLookup> {
    const groupId = await this.activeGroupId(studentId);
    const rows = groupId ? await this.prisma.groupLessonRelease.findMany({ where: { groupId } }) : [];
    return new ReleaseLookup(rows);
  }

  /** Talaba uchun mavzu mazmunining ochiqligi (ko'rinish oldindan tekshirilgan bo'lishi kerak). */
  async isLessonOpenFor(actor: Actor, lesson: { id: string }): Promise<boolean> {
    if (!isStudent(actor)) return true;
    return (await this.releasesFor(actor.id)).isOpen(lesson);
  }
}
