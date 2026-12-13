import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  type GradebookDto,
  type GradeCellDto,
  type GroupStatsDto,
  percentToMark,
  type StudentActivityDto,
  type StudentActivityItemDto,
  type StudentStatsDto,
} from '@eco/shared';
import { z } from 'zod';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isStudent } from '../auth/actor';
import { effectiveDueAt } from './deadline-policy';
import { STUDENT_LESSON_WHERE } from '../lessons/lesson-access.service';
import { LearningAccess, studentAssignmentsWhere } from './learning-access.service';

export const timelineQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export type TimelineQuery = z.infer<typeof timelineQuerySchema>;

export const activityQuerySchema = z.object({
  groupId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  days: z.coerce.number().int().min(1).max(30).default(7),
  limit: z.coerce.number().int().min(5).max(100).default(40),
});
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

/** Shu vaqt ichida panelda faol bo'lgan talaba — onlayn. */
const ONLINE_MS = 3 * 60 * 1000;

const DAY = 86_400_000;
const avg = (xs: number[]) => (xs.length === 0 ? null : Math.round(xs.reduce((s, x) => s + x, 0) / xs.length));
const latest = (...ts: Array<Date | null | undefined>) => Math.max(0, ...ts.map((t) => t?.getTime() ?? 0));

export interface StudentOverview extends StudentStatsDto {
  totalStudyTimeSec: number;
  weeklyActivity: Record<string, number>;
  overdueAssignments: number;
  risks: string[];
}

/**
 * Statistika talabaning JORIY guruhi kesimida: shu guruhga biriktirilgan
 * (nashr etilgan) darslar, testlar va topshiriqlar. Guruh bo'yicha hisob bitta
 * to'plam so'rovlar bilan — talabalar soniga qarab so'rov ko'paymaydi.
 */
@Injectable()
export class StatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LearningAccess,
  ) {}

  /** Talaba bo'lmasa yoki guruhi yo'q bo'lsa — null. */
  async me(actor: Actor): Promise<StudentStatsDto | null> {
    if (!isStudent(actor)) return null;
    const member = await this.access.membership(actor.id);
    if (!member) return null;
    return (await this.studentStats([actor.id], member.groupId)).get(actor.id) ?? null;
  }

  async studentOverview(studentId: string, actor: Actor): Promise<StudentOverview> {
    await this.access.assertCanViewStudent(studentId, actor);
    const member = await this.access.membership(studentId);
    const overviews = await this.overviews([studentId], member?.groupId ?? null);
    return overviews.get(studentId)!;
  }

  async timeline(studentId: string, q: TimelineQuery, actor: Actor) {
    await this.access.assertCanViewStudent(studentId, actor);
    const rows = await this.prisma.studyEvent.findMany({
      where: { studentId, at: q.from || q.to ? { gte: q.from, lte: q.to } : undefined },
      orderBy: { at: 'desc' },
      take: 200,
    });
    return rows.map((r) => ({ id: r.id, type: r.type, refId: r.refId, meta: r.meta, at: r.at.toISOString() }));
  }

  async group(groupId: string, actor: Actor): Promise<GroupStatsDto> {
    await this.access.managedGroup(groupId, actor);
    const ids = await this.memberIds(groupId);
    const [stats, pendingSubmissions] = await Promise.all([
      this.studentStats(ids, groupId),
      this.prisma.assignmentSubmission.count({
        where: { studentId: { in: ids }, status: 'SUBMITTED', assignment: { OR: [{ groupId }, { groupId: null }] } },
      }),
    ]);
    const list = [...stats.values()];
    return {
      groupId,
      studentCount: ids.length,
      avgProgressPercent: avg(list.map((s) => s.progressPercent)) ?? 0,
      avgQuizScore: avg(list.flatMap((s) => (s.quizzesAverageScore === null ? [] : [s.quizzesAverageScore]))),
      pendingSubmissions,
    };
  }

  async groupStudents(groupId: string, actor: Actor) {
    await this.access.managedGroup(groupId, actor);
    const members = await this.prisma.groupMember.findMany({
      where: { groupId },
      select: { student: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { joinedAt: 'asc' },
    });
    const overviews = await this.overviews(members.map((m) => m.student.id), groupId);
    return members.map(({ student }) => {
      const o = overviews.get(student.id)!;
      return {
        student,
        progressPercent: o.progressPercent,
        quizzesAverageScore: o.quizzesAverageScore,
        assignmentsAverageScore: o.assignmentsAverageScore,
        lastActivityAt: o.lastActivityAt,
        totalStudyTimeSec: o.totalStudyTimeSec,
        overdueAssignments: o.overdueAssignments,
        risks: o.risks,
      };
    });
  }

  /**
   * So'nggi faollik: kim kirdi, qaysi mavzuni tugatdi, topshiriq yubordi, test yechdi, ustozga yozdi;
   * hozir onlayn talabalar. Har manbadan `limit` tadan olinib, vaqt bo'yicha birlashtiriladi.
   */
  async activity(actor: Actor, q: ActivityQuery): Promise<StudentActivityDto> {
    if (q.groupId) await this.access.managedGroup(q.groupId, actor);
    const since = new Date(Date.now() - q.days * DAY);
    const student: Prisma.UserWhereInput = {
      isActive: true,
      roles: { some: { role: { slug: 'STUDENT' } } },
      ...(q.groupId ? { groupMembership: { groupId: q.groupId } } : {}),
      ...(q.studentId ? { id: q.studentId } : {}),
    };
    const take = q.limit;
    const [logins, lessons, subs, quizzes, questions, online] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { action: 'LOGIN', createdAt: { gte: since }, user: student },
        orderBy: { createdAt: 'desc' },
        take,
        select: { userId: true, createdAt: true },
      }),
      this.prisma.studyEvent.findMany({
        where: { type: 'LESSON_COMPLETE', at: { gte: since }, student },
        orderBy: { at: 'desc' },
        take,
        select: { studentId: true, refId: true, at: true },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { submittedAt: { gte: since }, student },
        orderBy: { submittedAt: 'desc' },
        take,
        select: {
          studentId: true,
          submittedAt: true,
          isLate: true,
          status: true,
          score: true,
          assignment: { select: { titleUz: true, lessonId: true, maxScore: true } },
        },
      }),
      this.prisma.quizSubmission.findMany({
        where: { status: 'SUBMITTED', submittedAt: { gte: since }, user: student },
        orderBy: { submittedAt: 'desc' },
        take,
        select: {
          id: true,
          userId: true,
          quizId: true,
          submittedAt: true,
          scorePercent: true,
          passed: true,
          quiz: { select: { titleUz: true, lesson: { select: { orderIndex: true, titleUz: true } } } },
        },
      }),
      this.prisma.question.findMany({
        where: { createdAt: { gte: since }, NOT: { body: '' }, student },
        orderBy: { createdAt: 'desc' },
        take,
        select: { studentId: true, createdAt: true, body: true },
      }),
      this.prisma.user.findMany({
        where: { ...student, lastSeenAt: { gte: new Date(Date.now() - ONLINE_MS) } },
        orderBy: { lastSeenAt: 'desc' },
        select: { id: true, lastSeenAt: true },
      }),
    ]);

    const lessonIds = [...new Set([...lessons.map((l) => l.refId), ...subs.map((x) => x.assignment.lessonId)].filter((x): x is string => !!x))];
    const userIds = [
      ...new Set([
        ...logins.map((l) => l.userId!),
        ...lessons.map((l) => l.studentId),
        ...subs.map((x) => x.studentId),
        ...quizzes.map((x) => x.userId),
        ...questions.map((x) => x.studentId),
        ...online.map((u) => u.id),
      ]),
    ];
    const [lessonRows, users] = await Promise.all([
      lessonIds.length
        ? this.prisma.lesson.findMany({ where: { id: { in: lessonIds } }, select: { id: true, orderIndex: true, titleUz: true } })
        : [],
      userIds.length
        ? this.prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { id: true, firstName: true, lastName: true, groupMembership: { select: { group: { select: { nameUz: true } } } } },
          })
        : [],
    ]);
    const lessonName = new Map(lessonRows.map((l) => [l.id, `${l.orderIndex + 1}-mavzu · ${l.titleUz}`]));
    const who = new Map(
      users.map((u) => [u.id, { id: u.id, fullName: `${u.firstName} ${u.lastName}`.trim(), group: u.groupMembership?.group.nameUz ?? null }]),
    );
    const items: StudentActivityItemDto[] = [];
    const push = (studentId: string | null, it: Omit<StudentActivityItemDto, 'student'>) => {
      const st = studentId ? who.get(studentId) : undefined;
      if (st) items.push({ ...it, student: st });
    };
    // Bir talabaning 30 daqiqa ichidagi qayta kirishlari bitta yozuv (ro'yxat yangidan eskiga).
    const keptLogin = new Map<string, number>();
    for (const l of logins) {
      const t = l.createdAt.getTime();
      const prev = keptLogin.get(l.userId!);
      if (prev !== undefined && prev - t < 30 * 60 * 1000) continue;
      keptLogin.set(l.userId!, t);
      push(l.userId, { type: 'login', at: l.createdAt.toISOString(), title: null, detail: null, href: null });
    }
    for (const l of lessons) {
      push(l.studentId, {
        type: 'lesson',
        at: l.at.toISOString(),
        title: (l.refId && lessonName.get(l.refId)) ?? null,
        detail: null,
        href: l.refId ? `/learning/${l.refId}` : null,
      });
    }
    for (const x of subs) {
      const graded = x.status === 'GRADED' && x.score !== null ? `baholandi: ${x.score}/${x.assignment.maxScore}` : null;
      push(x.studentId, {
        type: 'assignment',
        at: x.submittedAt.toISOString(),
        title: x.assignment.titleUz,
        detail: [x.isLate ? 'kechikkan' : null, graded ?? (x.status === 'SUBMITTED' ? 'tekshirilmagan' : null)].filter(Boolean).join(' · ') || null,
        href: '/assignments',
      });
    }
    for (const x of quizzes) {
      push(x.userId, {
        type: 'quiz',
        at: x.submittedAt!.toISOString(),
        title: x.quiz.lesson ? `${x.quiz.lesson.orderIndex + 1}-mavzu testi` : x.quiz.titleUz,
        detail: x.scorePercent === null ? null : `${x.scorePercent}% · ${x.passed ? 'o‘tdi' : 'o‘tmadi'}`,
        href: `/monitoring/tests/${x.quizId}/results/${x.id}`,
      });
    }
    for (const x of questions) {
      push(x.studentId, {
        type: 'question',
        at: x.createdAt.toISOString(),
        title: x.body.replace(/\s+/g, ' ').slice(0, 80),
        detail: null,
        href: `/chat?student=${x.studentId}`,
      });
    }
    items.sort((a, b) => b.at.localeCompare(a.at));
    return {
      online: online.flatMap((u) => {
        const st = who.get(u.id);
        return st && u.lastSeenAt ? [{ ...st, lastSeenAt: u.lastSeenAt.toISOString() }] : [];
      }),
      items: items.slice(0, q.limit),
    };
  }

  /**
   * Baholar jurnali: guruh talabalari × baholanadigan mavzular (topshirig'i yoki testi bor).
   * Mavzu bahosi — baholangan topshiriqlar o'rtacha foizi va testning oxirgi urinishi o'rtachasi.
   */
  async gradebook(groupId: string, actor: Actor): Promise<GradebookDto> {
    await this.access.managedGroup(groupId, actor);
    const [group, members, lessons] = await Promise.all([
      this.prisma.group.findUniqueOrThrow({ where: { id: groupId }, select: { nameUz: true } }),
      this.prisma.groupMember.findMany({
        where: { groupId },
        select: { student: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
      this.prisma.lesson.findMany({
        where: STUDENT_LESSON_WHERE,
        orderBy: { orderIndex: 'asc' },
        select: { id: true, orderIndex: true, titleUz: true },
      }),
    ]);
    const lessonIds = lessons.map((l) => l.id);
    const ids = members.map((m) => m.student.id);
    const [assignments, quizzes] = await Promise.all([
      this.prisma.assignment.findMany({
        where: { lessonId: { in: lessonIds }, kind: { not: 'QUESTIONNAIRE' }, OR: [{ groupId }, { groupId: null }] },
        select: { id: true, lessonId: true, maxScore: true },
      }),
      this.prisma.quiz.findMany({ where: { lessonId: { in: lessonIds }, isPublished: true }, select: { id: true, lessonId: true } }),
    ]);
    const [subs, quizSubs] = await Promise.all([
      ids.length && assignments.length
        ? this.prisma.assignmentSubmission.findMany({
            where: { studentId: { in: ids }, assignmentId: { in: assignments.map((a) => a.id) } },
            select: { studentId: true, assignmentId: true, score: true, status: true },
          })
        : [],
      ids.length && quizzes.length
        ? this.prisma.quizSubmission.findMany({
            where: { userId: { in: ids }, quizId: { in: quizzes.map((q) => q.id) }, status: 'SUBMITTED' },
            orderBy: { submittedAt: 'desc' },
            select: { userId: true, quizId: true, scorePercent: true },
          })
        : [],
    ]);

    const tasksBy = new Map<string, typeof assignments>();
    for (const a of assignments) tasksBy.set(a.lessonId!, [...(tasksBy.get(a.lessonId!) ?? []), a]);
    const quizzesBy = new Map<string, string[]>();
    for (const q of quizzes) quizzesBy.set(q.lessonId!, [...(quizzesBy.get(q.lessonId!) ?? []), q.id]);
    const graded = lessons.filter((l) => tasksBy.has(l.id) || quizzesBy.has(l.id));
    const subKey = (st: string, a: string) => `${st}:${a}`;
    const subMap = new Map(subs.map((x) => [subKey(x.studentId, x.assignmentId), x]));
    const quizMap = new Map<string, number | null>();
    for (const q of quizSubs) if (!quizMap.has(subKey(q.userId, q.quizId))) quizMap.set(subKey(q.userId, q.quizId), q.scorePercent);

    const students = members
      .map(({ student }) => {
        const cells: Record<string, GradeCellDto> = {};
        let pendingTasks = 0;
        for (const l of graded) {
          const tasks = tasksBy.get(l.id) ?? [];
          const mine = tasks.map((a) => ({ a, s: subMap.get(subKey(student.id, a.id)) }));
          const scored = mine.filter((x) => x.s && x.s.score !== null && x.s.status === 'GRADED');
          pendingTasks += mine.filter((x) => x.s?.status === 'SUBMITTED').length;
          const taskPercent = avg(scored.map((x) => (x.a.maxScore > 0 ? ((x.s!.score ?? 0) / x.a.maxScore) * 100 : 0)));
          const quizScores = (quizzesBy.get(l.id) ?? []).flatMap((q) => {
            const v = quizMap.get(subKey(student.id, q));
            return v === undefined || v === null ? [] : [v];
          });
          const quizPercent = avg(quizScores);
          cells[l.id] = {
            percent: avg([taskPercent, quizPercent].filter((v): v is number => v !== null)),
            taskPercent,
            quizPercent,
            tasksTotal: tasks.length,
            tasksSubmitted: mine.filter((x) => x.s).length,
            tasksGraded: scored.length,
          };
        }
        const averagePercent = avg(Object.values(cells).flatMap((c) => (c.percent === null ? [] : [c.percent])));
        return {
          id: student.id,
          fullName: `${student.lastName} ${student.firstName}`.trim(),
          email: student.email,
          cells,
          averagePercent,
          mark: percentToMark(averagePercent),
          pendingTasks,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'uz'));

    return {
      groupId,
      groupName: group.nameUz,
      lessons: graded.map((l) => ({
        id: l.id,
        orderIndex: l.orderIndex,
        title: l.titleUz,
        tasks: tasksBy.get(l.id)?.length ?? 0,
        hasQuiz: quizzesBy.has(l.id),
      })),
      students,
    };
  }

  private async memberIds(groupId: string) {
    const rows = await this.prisma.groupMember.findMany({ where: { groupId }, select: { studentId: true } });
    return rows.map((r) => r.studentId);
  }

  /** Talabaga haqiqatan ko'rinadigan mavzular (nashr etilgan bo'lim/mavzu) — barcha guruhlar uchun bir xil. */
  private async visibleLessonIds() {
    const lessons = await this.prisma.lesson.findMany({ where: STUDENT_LESSON_WHERE, select: { id: true } });
    return lessons.map((l) => l.id);
  }

  private async studentStats(ids: string[], groupId: string | null): Promise<Map<string, StudentStatsDto>> {
    const lessonIds = groupId ? await this.visibleLessonIds() : [];
    const [completed, quizSubs, assignmentSubs, lastViews] = await Promise.all([
      lessonIds.length === 0
        ? []
        : this.prisma.lessonProgress.groupBy({
            by: ['studentId'],
            where: { studentId: { in: ids }, completedAt: { not: null }, lessonId: { in: lessonIds } },
            _count: { _all: true },
          }),
      this.prisma.quizSubmission.findMany({
        where: {
          userId: { in: ids },
          status: 'SUBMITTED',
          quiz: groupId ? { groups: { some: { groupId } } } : undefined,
        },
        select: { userId: true, quizId: true, scorePercent: true, passed: true, submittedAt: true },
        orderBy: { submittedAt: 'desc' },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: { studentId: { in: ids }, assignment: groupId ? { OR: [{ groupId }, { groupId: null }] } : undefined },
        select: { studentId: true, score: true, submittedAt: true, gradedAt: true, assignment: { select: { maxScore: true } } },
      }),
      this.prisma.lessonProgress.groupBy({
        by: ['studentId'],
        where: { studentId: { in: ids } },
        _max: { lastViewedAt: true },
      }),
    ]);

    const result = new Map<string, StudentStatsDto>();
    for (const studentId of ids) {
      const lessonsCompleted = completed.find((c) => c.studentId === studentId)?._count._all ?? 0;
      // Har test bo'yicha faqat oxirgi urinish (ro'yxat submittedAt desc).
      const byQuiz = new Map<string, (typeof quizSubs)[number]>();
      for (const q of quizSubs) if (q.userId === studentId && !byQuiz.has(q.quizId)) byQuiz.set(q.quizId, q);
      const quizzes = [...byQuiz.values()];
      const subs = assignmentSubs.filter((s) => s.studentId === studentId);
      const graded = subs.filter((s) => s.score !== null);
      const lastActivity = latest(
        ...quizzes.map((q) => q.submittedAt),
        ...subs.map((s) => s.gradedAt ?? s.submittedAt),
        lastViews.find((v) => v.studentId === studentId)?._max.lastViewedAt,
      );

      result.set(studentId, {
        studentId,
        lessonsTotal: lessonIds.length,
        lessonsCompleted,
        progressPercent: lessonIds.length === 0 ? 0 : Math.min(100, Math.round((lessonsCompleted / lessonIds.length) * 100)),
        quizzesTaken: quizzes.length,
        quizzesPassed: quizzes.filter((q) => q.passed).length,
        quizzesAverageScore: avg(quizzes.flatMap((q) => (q.scorePercent === null ? [] : [q.scorePercent]))),
        assignmentsSubmitted: subs.length,
        assignmentsGraded: graded.length,
        // Foizda (score/maxScore), xom ball emas.
        assignmentsAverageScore: avg(
          graded.map((s) => (s.assignment.maxScore > 0 ? ((s.score ?? 0) / s.assignment.maxScore) * 100 : 0)),
        ),
        lastActivityAt: lastActivity > 0 ? new Date(lastActivity).toISOString() : null,
      });
    }
    return result;
  }

  /** Statistika + o'qish vaqti, haftalik faollik, muddati o'tganlar, xavf belgilari. */
  private async overviews(ids: string[], groupId: string | null): Promise<Map<string, StudentOverview>> {
    const now = Date.now();
    const [stats, times, events, assignments] = await Promise.all([
      this.studentStats(ids, groupId),
      this.prisma.lessonProgress.groupBy({ by: ['studentId'], where: { studentId: { in: ids } }, _sum: { timeSpentSec: true } }),
      this.prisma.studyEvent.groupBy({
        by: ['studentId', 'type'],
        where: { studentId: { in: ids }, at: { gte: new Date(now - 7 * DAY) } },
        _count: { _all: true },
      }),
      groupId
        ? this.prisma.assignment.findMany({
            where: { dueAt: { not: null }, ...studentAssignmentsWhere(groupId) },
            select: {
              dueAt: true,
              submissions: { where: { studentId: { in: ids } }, select: { studentId: true } },
              accommodations: { where: { studentId: { in: ids } }, select: { studentId: true, extraMinutes: true, newDueAt: true } },
            },
          })
        : [],
    ]);

    const result = new Map<string, StudentOverview>();
    for (const id of ids) {
      const s = stats.get(id)!;
      const overdueAssignments = assignments.filter((a) => {
        if (a.submissions.some((x) => x.studentId === id)) return false;
        const due = effectiveDueAt(a.dueAt, a.accommodations.find((x) => x.studentId === id) ?? null);
        return !!due && due.getTime() < now;
      }).length;
      const weeklyActivity: Record<string, number> = {};
      for (const e of events) if (e.studentId === id) weeklyActivity[e.type] = e._count._all;

      const risks: string[] = [];
      const last = s.lastActivityAt ? new Date(s.lastActivityAt).getTime() : 0;
      if (last && now - last > 7 * DAY) risks.push('inactive_7d');
      if (s.assignmentsAverageScore !== null && s.assignmentsAverageScore < 50) risks.push('low_avg_score');
      if (overdueAssignments >= 2) risks.push('overdue_2plus');

      result.set(id, {
        ...s,
        totalStudyTimeSec: times.find((t) => t.studentId === id)?._sum.timeSpentSec ?? 0,
        weeklyActivity,
        overdueAssignments,
        risks,
      });
    }
    return result;
  }
}
