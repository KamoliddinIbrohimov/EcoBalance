import { previewGroupOf } from '../../common/preview';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  AiFileDto,
  AskQuestionInput,
  ChatStudentDto,
  InboxDto,
  InboxQuery,
  InboxQuestionDto,
  MyQuestionDto,
  MyQuestionsDto,
  TeacherMessageInput,
  TeacherStatusDto,
} from '@eco/shared';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isTeacher } from '../auth/actor';
import { LESSON_VISIBILITY_SELECT, LessonAccess } from '../lessons/lesson-access.service';
import { LandingTeachersService } from '../platform/landing-teachers.service';
import { AssistantService } from './assistant.service';
import { ChatFilesService } from './chat-files.service';

/** Shu vaqt ichida faol bo'lgan ustoz — onlayn. */
const ONLINE_MS = 3 * 60 * 1000;
const MINE_LIMIT = 50;
const INBOX_LIMIT = 100;

const LESSON_SELECT = {
  select: { id: true, orderIndex: true, titleUz: true },
} as const;

const QUESTION_SELECT = {
  id: true,
  studentId: true,
  body: true,
  files: true,
  reply: true,
  repliedAt: true,
  readAt: true,
  createdAt: true,
  lessonId: true,
  lesson: LESSON_SELECT,
} satisfies Prisma.QuestionSelect;

type Row = Prisma.QuestionGetPayload<{ select: typeof QUESTION_SELECT }>;

const filesOf = (v: Prisma.JsonValue): AiFileDto[] => (Array.isArray(v) ? (v as unknown as AiFileDto[]) : []);
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim();

/**
 * «Ustozga savol»: talaba savoli guruh ustoziga boradi, javob yordam oynasida
 * chiqadi. ✓ — yuborildi, ✓✓ — ustoz o'qidi; ustoz onlayn belgisi lastSeenAt'dan.
 */
@Injectable()
export class QuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: LessonAccess,
    private readonly files: ChatFilesService,
    private readonly assistant: AssistantService,
    private readonly landingTeachers: LandingTeachersService,
  ) {}

  private async base(r: Row): Promise<Omit<MyQuestionDto, 'read'>> {
    const files = filesOf(r.files);
    return {
      id: r.id,
      body: r.body,
      files: files.length ? await this.files.withUrls(r.studentId, files) : [],
      lesson: r.lesson
        ? { id: r.lesson.id, orderIndex: r.lesson.orderIndex, titleUz: r.lesson.titleUz }
        : null,
      reply: r.reply,
      repliedAt: r.repliedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  /* ---------------- talaba ---------------- */

  private async groupTeacherId(studentId: string): Promise<string | null> {
    const pv = previewGroupOf(studentId);
    if (pv) return (await this.prisma.group.findUnique({ where: { id: pv }, select: { teacherId: true } }))?.teacherId ?? null;
    const m = await this.prisma.groupMember.findUnique({
      where: { studentId },
      select: { group: { select: { isActive: true, teacherId: true } } },
    });
    return m?.group.isActive ? m.group.teacherId : null;
  }

  async teacherOf(studentId: string): Promise<TeacherStatusDto | null> {
    const id = await this.groupTeacherId(studentId);
    if (!id) return null;
    const t = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, firstName: true, lastName: true, avatarUrl: true, lastSeenAt: true },
    });
    if (!t) return null;
    return {
      id: t.id,
      fullName: fullName(t),
      avatarUrl: t.avatarUrl ?? (await this.landingTeachers.photoFor(t.firstName, t.lastName)),
      online: !!t.lastSeenAt && Date.now() - t.lastSeenAt.getTime() < ONLINE_MS,
      lastSeenAt: t.lastSeenAt?.toISOString() ?? null,
    };
  }

  async mine(studentId: string): Promise<MyQuestionsDto> {
    const [rows, unread] = await Promise.all([
      this.prisma.question.findMany({
        where: { studentId },
        orderBy: { createdAt: 'desc' },
        take: MINE_LIMIT,
        select: QUESTION_SELECT,
      }),
      this.prisma.question.count({ where: { studentId, repliedAt: { not: null }, seenAt: null } }),
    ]);
    const items = await Promise.all(rows.map(async (r) => ({ ...(await this.base(r)), read: !!r.readAt })));
    return { items, unread };
  }

  /** Talaba ustoz javoblarini ko'rdi. */
  async markSeen(studentId: string): Promise<void> {
    await this.prisma.question.updateMany({
      where: { studentId, repliedAt: { not: null }, seenAt: null },
      data: { seenAt: new Date() },
    });
  }

  async ask(actor: Actor, input: AskQuestionInput): Promise<MyQuestionDto> {
    const teacherId = await this.groupTeacherId(actor.id);
    if (!teacherId) {
      throw new BadRequestException("Siz hali guruhga biriktirilmagansiz — savolni ustoz guruhga qo'shgandan keyin yuborasiz");
    }
    const files = await this.files.resolveOwned(actor.id, input.fileIds);
    const lessonId = input.lessonId ? await this.visibleLesson(actor, input.lessonId) : null;
    const row = await this.prisma.question.create({
      data: {
        studentId: actor.id,
        teacherId,
        lessonId,
        body: input.body,
        files: files.length ? (files.map(({ id, name, mime, size }) => ({ id, name, mime, size })) as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
      select: QUESTION_SELECT,
    });
    return { ...(await this.base(row)), read: false };
  }

  /** Dars talabaga ko'rinmasa — savol darssiz saqlanadi. */
  private async visibleLesson(actor: Actor, lessonId: string): Promise<string | null> {
    const lesson = await this.prisma.lesson.findUnique({ where: { id: lessonId }, select: LESSON_VISIBILITY_SELECT });
    if (!lesson || lesson.archivedAt || !lesson.isPublished) return null;
    if (!(await this.access.canView(lesson, actor))) return null;
    return (await this.access.isLessonOpenFor(actor, lesson)) ? lesson.id : null;
  }

  /* ---------------- ustoz ---------------- */

  private inboxWhere(actor: Actor): Prisma.QuestionWhereInput {
    return isTeacher(actor) ? {} : { teacherId: actor.id };
  }

  async openCount(actor: Actor): Promise<number> {
    return this.prisma.question.count({ where: { ...this.inboxWhere(actor), repliedAt: null } });
  }

  /** Ustoz hali ochib ko'rmagan savollar (chat ro'yxati ochilganda o'qilgan bo'ladi). */
  async unreadCount(actor: Actor): Promise<number> {
    return this.prisma.question.count({ where: { ...this.inboxWhere(actor), readAt: null } });
  }

  /** Ro'yxat ochilganda yangi savollar "o'qildi" (talabada ✓✓) bo'ladi. */
  async inbox(actor: Actor, q: InboxQuery): Promise<InboxDto> {
    const where: Prisma.QuestionWhereInput = {
      ...this.inboxWhere(actor),
      ...(q.status === 'open' ? { repliedAt: null } : q.status === 'answered' ? { repliedAt: { not: null } } : {}),
    };
    const [rows, open] = await Promise.all([
      this.prisma.question.findMany({
        where,
        orderBy: q.status === 'open' ? { createdAt: 'asc' } : { createdAt: 'desc' },
        take: INBOX_LIMIT,
        select: {
          ...QUESTION_SELECT,
          teacherId: true,
          student: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              avatarUrl: true,
              groupMembership: { select: { group: { select: { nameUz: true } } } },
            },
          },
        },
      }),
      this.openCount(actor),
    ]);
    // «O'qildi» belgisi faqat savol yuborilgan ustoz ochganda qo'yiladi.
    const unreadIds = rows.filter((r) => !r.readAt && r.teacherId === actor.id).map((r) => r.id);
    const now = new Date();
    if (unreadIds.length) {
      await this.prisma.question.updateMany({ where: { id: { in: unreadIds }, readAt: null }, data: { readAt: now } });
    }
    const items: InboxQuestionDto[] = await Promise.all(
      rows.map(async (r) => ({
        ...(await this.base(r)),
        readAt: (r.readAt ?? (unreadIds.includes(r.id) ? now : null))?.toISOString() ?? null,
        student: {
          id: r.student.id,
          fullName: fullName(r.student),
          avatarUrl: r.student.avatarUrl,
          group: r.student.groupMembership?.group.nameUz ?? null,
        },
      })),
    );
    return { items, open };
  }

  async chatStudent(id: string): Promise<ChatStudentDto> {
    const u = await this.prisma.user.findFirst({
      where: { id, roles: { some: { role: { slug: 'STUDENT' } } } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        avatarUrl: true,
        groupMembership: { select: { group: { select: { nameUz: true } } } },
      },
    });
    if (!u) throw new NotFoundException('Talaba topilmadi');
    return { id: u.id, fullName: fullName(u), avatarUrl: u.avatarUrl, group: u.groupMembership?.group.nameUz ?? null };
  }

  /**
   * Ustozning o'zi boshlagan xabari: savol matni bo'sh (`body: ''`, fayl yo'q), xabar `reply`da.
   * Talaba chatida faqat ustoz pufagi chiqadi, o'qilmagan javoblar soniga qo'shiladi.
   */
  async message(actor: Actor, input: TeacherMessageInput): Promise<void> {
    await this.chatStudent(input.studentId);
    const now = new Date();
    await this.prisma.question.create({
      data: { studentId: input.studentId, teacherId: actor.id, body: '', reply: input.text, repliedAt: now, readAt: now, createdAt: now },
    });
  }

  private async loadForTeacher(actor: Actor, id: string) {
    const row = await this.prisma.question.findFirst({
      where: { id, ...this.inboxWhere(actor) },
      select: QUESTION_SELECT,
    });
    if (!row) throw new NotFoundException('Savol topilmadi');
    return row;
  }

  async reply(actor: Actor, id: string, reply: string): Promise<void> {
    await this.loadForTeacher(actor, id);
    const now = new Date();
    await this.prisma.question.update({
      where: { id },
      // Javob tahrirlansa talabaga yana "yangi javob" bo'lib chiqadi.
      data: { reply, repliedAt: now, seenAt: null, readAt: { set: now } },
    });
  }

  /** AI javob qoralamasi — ustoz tahrirlab yuboradi. */
  async draft(actor: Actor, id: string): Promise<{ draft: string }> {
    const row = await this.loadForTeacher(actor, id);
    const draft = await this.assistant.draftReply(row.body, row.lessonId, actor, {
      id: row.studentId,
      files: filesOf(row.files),
    });
    return { draft };
  }
}
