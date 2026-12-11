import { previewGroupOf } from '../../common/preview';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { GroupLessonReleaseStatus } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';

export interface ReleaseWindow {
  status: GroupLessonReleaseStatus;
  opensAt: Date | null;
  closesAt: Date | null;
}

/**
 * LOCKED — doim yopiq. closesAt o'tgach — yopiq. OPEN — ochiq.
 * SCHEDULED — opensAt kelgach ochiq.
 */
export function isReleaseOpenNow(r: ReleaseWindow, now = Date.now()): boolean {
  if (r.status === 'LOCKED') return false;
  if (r.closesAt && r.closesAt.getTime() < now) return false;
  if (r.status === 'OPEN') return true;
  return !!r.opensAt && r.opensAt.getTime() <= now;
}

export function assertOpenBeforeClose(s: { opensAt: Date | null; closesAt: Date | null }) {
  if (s.opensAt && s.closesAt && s.opensAt.getTime() >= s.closesAt.getTime()) {
    throw new BadRequestException('opensAt closesAt dan oldin bo‘lishi kerak');
  }
}

export interface LessonRef {
  id: string;
}

/**
 * Talaba nuqtai nazaridan guruh: boshqa modullar (lessons, learning) uchun.
 * Talaba faqat bitta guruhda bo'ladi. Mavzu uchun release bo'lmasa — ochiq.
 */
@Injectable()
export class StudentGroupService {
  constructor(private readonly prisma: PrismaService) {}

  /** Talabaning guruhi (nofaol bo'lsa ham) yoki null. */
  async groupOf(studentId: string): Promise<{ groupId: string; isActive: boolean } | null> {
    const pv = previewGroupOf(studentId);
    if (pv) return { groupId: pv, isActive: true };
    const m = await this.prisma.groupMember.findUnique({
      where: { studentId },
      select: { groupId: true, group: { select: { isActive: true } } },
    });
    return m ? { groupId: m.groupId, isActive: m.group.isActive } : null;
  }

  /** Faqat faol guruh ID'si — kontentga kirish shu orqali. */
  async activeGroupId(studentId: string): Promise<string | null> {
    const g = await this.groupOf(studentId);
    return g?.isActive ? g.groupId : null;
  }

  /**
   * Guruhning barcha release'lari bitta so'rovda; qaytgan funksiya dars uchun
   * amaldagi release'ni (yoki null — cheklov yo'q) beradi. Ro'yxatlar uchun.
   */
  async releaseResolver(groupId: string): Promise<(lesson: LessonRef) => ReleaseWindow | null> {
    const rows = await this.prisma.groupLessonRelease.findMany({
      where: { groupId },
      select: { lessonId: true, status: true, opensAt: true, closesAt: true },
    });
    const byLesson = new Map(rows.map((r) => [r.lessonId, r]));
    return (lesson) => byLesson.get(lesson.id) ?? null;
  }

  /** Dars shu guruh uchun hozir ochiqmi. */
  async isLessonOpen(groupId: string, lesson: LessonRef): Promise<boolean> {
    const release = await this.prisma.groupLessonRelease.findUnique({
      where: { groupId_lessonId: { groupId, lessonId: lesson.id } },
      select: { status: true, opensAt: true, closesAt: true },
    });
    return !release || isReleaseOpenNow(release);
  }
}
