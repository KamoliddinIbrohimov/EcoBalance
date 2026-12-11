import { previewGroupOf } from '../../common/preview';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isTeacher, isStudent } from '../auth/actor';
import { STUDENT_LESSON_WHERE } from '../lessons/lesson-access.service';
import { ASSIGNMENT_SELECT, type AssignmentRow, SUBMISSION_SELECT } from './learning.mappers';

const MANAGED_SUBMISSION_SELECT = {
  ...SUBMISSION_SELECT,
  assignment: {
    select: {
      id: true,
      kind: true,
      titleUz: true,
      maxScore: true,
      latePenaltyPercent: true,
      createdById: true,
      group: { select: { teacherId: true } },
    },
  },
} satisfies Prisma.AssignmentSubmissionSelect;

/**
 * Talabaga ko'rinadigan topshiriqlar (shu guruh a'zosi uchun):
 *  - guruhga bog'langan — o'z guruhiniki; mavzusi bo'lsa, mavzu ko'rinadigan bo'lishi kerak;
 *  - mavzu darajasidagi (groupId = null) — har qanday guruh talabasiga, mavzu ko'rinsa.
 * Guruhsiz va mavzusiz yozuv (bo'lmasligi kerak) hech kimga ko'rinmaydi.
 */
export function studentAssignmentsWhere(groupId: string): Prisma.AssignmentWhereInput {
  return {
    OR: [
      { groupId, OR: [{ lessonId: null }, { lesson: STUDENT_LESSON_WHERE }] },
      { groupId: null, lesson: STUDENT_LESSON_WHERE },
    ],
  };
}

export type ManagedSubmission = Prisma.AssignmentSubmissionGetPayload<{ select: typeof MANAGED_SUBMISSION_SELECT }>;

/** STUDENT_LESSON_WHERE bilan bir xil qoida (yozuv allaqachon yuklangan bo'lsa). */
function isLessonVisible(l: { isPublished: boolean; archivedAt: Date | null }) {
  return l.isPublished && !l.archivedAt;
}

interface Ownable {
  createdById: string;
  /** null — mavzu darajasidagi topshiriq. */
  group: { teacherId: string } | null;
}

/** Talaba guruhi (topshirish/taymer uchun nofaollik va bildirishnoma oluvchisi). */
export interface StudentGroup {
  id: string;
  isActive: boolean;
  teacherId: string;
}

export type StudentAssignmentRow = AssignmentRow & { studentGroup: StudentGroup };

/**
 * Learning domenining egalik qoidalari bir joyda:
 *  - SA — hammasi;
 *  - o'qituvchi — o'zi yaratgan yoki o'z guruhidagi topshiriqlar;
 *  - talaba — o'z guruhining va mavzu darajasidagi (groupId = null) topshiriqlar,
 *    mavzusi talabaga ko'rinsa.
 * Begona resurs — 404 (mavjudligini oshkor qilmaymiz).
 */
@Injectable()
export class LearningAccess {
  constructor(private readonly prisma: PrismaService) {}

  canManage(a: Ownable, actor: Actor): boolean {
    return isTeacher(actor) || a.createdById === actor.id || a.group?.teacherId === actor.id;
  }

  /** Talabaning guruhi (bitta talaba — bitta guruh). */
  async membership(studentId: string) {
    const pv = previewGroupOf(studentId);
    if (pv) {
      const group = await this.prisma.group.findUnique({ where: { id: pv }, select: { isActive: true, teacherId: true } });
      return group ? { groupId: pv, group } : null;
    }
    return this.prisma.groupMember.findUnique({
      where: { studentId },
      select: { groupId: true, group: { select: { isActive: true, teacherId: true } } },
    });
  }

  async managedAssignment(id: string, actor: Actor): Promise<AssignmentRow> {
    const a = await this.prisma.assignment.findUnique({ where: { id }, select: ASSIGNMENT_SELECT });
    if (!a || !this.canManage(a, actor)) throw new NotFoundException('Topshiriq topilmadi');
    return a;
  }

  /**
   * Talabaga ko'rinadigan topshiriq (studentAssignmentsWhere bilan bir xil qoida):
   * talaba biror guruh a'zosi; topshiriq o'z guruhiniki yoki mavzu darajasida;
   * mavzusi (bo'lsa) talabaga ko'rinadi. Mavzu darajasidagi topshiriqda mavzu majburiy.
   */
  async studentAssignment(id: string, actor: Actor): Promise<StudentAssignmentRow> {
    const [a, member] = await Promise.all([
      this.prisma.assignment.findUnique({ where: { id }, select: ASSIGNMENT_SELECT }),
      this.membership(actor.id),
    ]);
    if (!a || !member) throw new NotFoundException('Topshiriq topilmadi');
    const audienceOk = a.groupId === null ? a.lesson !== null : a.groupId === member.groupId;
    const lessonOk = a.lesson === null || isLessonVisible(a.lesson);
    if (!audienceOk || !lessonOk) throw new NotFoundException('Topshiriq topilmadi');
    return { ...a, studentGroup: { id: member.groupId, ...member.group } };
  }

  /** Rolga qarab: boshqaruvchi yoki talaba sifatida ko'ra oladimi. */
  readableAssignment(id: string, actor: Actor): Promise<AssignmentRow> {
    return isStudent(actor) ? this.studentAssignment(id, actor) : this.managedAssignment(id, actor);
  }

  async managedSubmission(id: string, actor: Actor): Promise<ManagedSubmission> {
    const s = await this.prisma.assignmentSubmission.findUnique({ where: { id }, select: MANAGED_SUBMISSION_SELECT });
    if (!s || !this.canManage(s.assignment, actor)) throw new NotFoundException('Javob topilmadi');
    return s;
  }

  async managedGroup(groupId: string, actor: Actor) {
    const group = await this.prisma.group.findUnique({ where: { id: groupId }, select: { id: true, teacherId: true } });
    if (!group || (!isTeacher(actor) && group.teacherId !== actor.id)) throw new NotFoundException('Guruh topilmadi');
    return group;
  }

  /** Talaba — faqat o'zi; o'qituvchi — har qanday talaba. */
  async assertCanViewStudent(studentId: string, actor: Actor): Promise<void> {
    if (isStudent(actor) && studentId !== actor.id) throw new NotFoundException('Talaba topilmadi');
    const user = await this.prisma.user.findUnique({ where: { id: studentId }, select: { id: true } });
    if (!user) throw new NotFoundException('Talaba topilmadi');
  }
}
