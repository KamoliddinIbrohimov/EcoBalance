import { randomInt } from 'node:crypto';

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, type ClientInfo, isTeacher } from '../auth/actor';
import { LessonsService } from '../lessons/lessons.service';
import { GroupsService } from '../groups/groups.service';
import { MembersService } from '../groups/members.service';
import { AssignmentsService } from '../learning/assignments.service';
import { QuestionsService } from '../quizzes/questions.service';
import { QuizzesService } from '../quizzes/quizzes.service';
import { UsersService } from '../users/users.service';

/* ---------------- kirish sxemalari (model chiqishi — ishonchsiz, har doim tekshiriladi) ---------------- */

const taskSchema = z.object({
  title: z.string().trim().min(2).max(255),
  description: z.string().trim().min(1).max(10_000),
  maxScore: z.number().int().min(1).max(1000).optional(),
});
const optionSchema = z.object({ key: z.string().trim().min(1).max(3), text: z.string().trim().min(1).max(1000), correct: z.boolean() });
const questionSchema = z.object({ text: z.string().trim().min(2).max(2000), options: z.array(optionSchema).min(2).max(6) });
const testSchema = z.object({
  title: z.string().trim().min(2).max(255).optional(),
  passPercent: z.number().int().min(0).max(100).optional(),
  questions: z.array(questionSchema).min(1).max(60),
});

const INPUTS = {
  platform_overview: z.object({}),
  get_lesson: z.object({ lessonId: z.string().uuid() }),
  create_lesson: z.object({
    title: z.string().trim().min(2).max(255),
    objective: z.string().trim().max(2000).optional(),
    theory: z.string().max(50_000).optional(),
    tasks: z.array(taskSchema).max(30).optional(),
    test: testSchema.optional(),
  }),
  update_lesson: z.object({
    lessonId: z.string().uuid(),
    title: z.string().trim().min(2).max(255).optional(),
    objective: z.string().trim().max(2000).optional(),
    theory: z.string().max(50_000).optional(),
  }),
  add_tasks: z.object({ lessonId: z.string().uuid(), tasks: z.array(taskSchema).min(1).max(30) }),
  add_test: z.object({ lessonId: z.string().uuid() }).merge(testSchema),
  create_group: z.object({
    name: z.string().trim().min(2).max(255),
    description: z.string().trim().max(4000).optional(),
  }),
  create_students: z.object({
    groupId: z.string().uuid(),
    students: z
      .array(z.object({ firstName: z.string().trim().min(2).max(100), lastName: z.string().trim().min(2).max(100) }))
      .min(1)
      .max(60),
  }),
  list_students: z.object({ groupId: z.string().uuid() }),
} as const;

export type AgentToolName = keyof typeof INPUTS;

/** Modelga beriladigan asbob tavsiflari (JSON Schema). */
export const AGENT_TOOLS: Array<{ name: AgentToolName; description: string; input_schema: Record<string, unknown> }> = [
  {
    name: 'platform_overview',
    description:
      "Platformadagi mavzular (darslar: tartib raqami, nomi, nazariya hajmi, topshiriq va testlar soni) va guruhlar (talabalar soni). Biror narsa yaratish yoki o'zgartirishdan oldin ID'larni shu yerdan oling.",
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_lesson',
    description:
      "Bitta mavzuni to'liq o'qiydi: maqsad, nazariya matni, topshiriqlar (sharti bilan) va test savollari (to'g'ri javobi bilan). Mavzu asosida test yoki topshiriq tuzishdan, nazariyani tahrirlashdan oldin shu bilan matnni oling.",
    input_schema: { type: 'object', properties: { lessonId: { type: 'string' } }, required: ['lessonId'] },
  },
  {
    name: 'create_lesson',
    description:
      "Yangi mavzu (dars) qo'shadi va platforma tuzilmasi bo'yicha to'ldiradi: nazariya (faqat ma'ruza matni va rasmlar, markdown), topshiriqlar (mavzuga biriktiriladi — barcha guruhlarga ko'rinadi) va test (bitta to'g'ri javobli savollar, barcha guruhlarga biriktiriladi va nashr etiladi). Mavzu ro'yxat oxiriga qo'shiladi.",
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Mavzu nomi' },
        objective: { type: 'string', description: "Darsning maqsadi (1–3 gap)" },
        theory: {
          type: 'string',
          description:
            "Nazariya — faqat ma'ruza matni, markdown: ### bo'lim sarlavhalari, ro'yxatlar, **qalin**, jadval. Manbadagi rasmlar ![tavsif](url) qatorlarini o'z joyida saqlang. Topshiriq, test, nazorat savollari va javoblarni bu yerga qo'shmang.",
        },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string', description: 'Topshiriq sharti, markdown. Javoblarini yozmang.' },
              maxScore: { type: 'integer', description: 'Maksimal ball (standart 100)' },
            },
            required: ['title', 'description'],
          },
        },
        test: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            passPercent: { type: 'integer', description: "O'tish foizi (standart 60)" },
            questions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  text: { type: 'string' },
                  options: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { key: { type: 'string', description: 'A, B, C, D' }, text: { type: 'string' }, correct: { type: 'boolean' } },
                      required: ['key', 'text', 'correct'],
                    },
                  },
                },
                required: ['text', 'options'],
              },
            },
          },
          required: ['questions'],
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_lesson',
    description: "Mavjud darsning nomi, maqsadi yoki nazariyasini almashtiradi (berilgan maydonlargina o'zgaradi).",
    input_schema: {
      type: 'object',
      properties: {
        lessonId: { type: 'string' },
        title: { type: 'string' },
        objective: { type: 'string' },
        theory: { type: 'string', description: "To'liq yangi nazariya matni (markdown, faqat ma'ruza)" },
      },
      required: ['lessonId'],
    },
  },
  {
    name: 'add_tasks',
    description: "Mavzuga topshiriqlar qo'shadi (mavzu darajasida — barcha guruhlarga ko'rinadi).",
    input_schema: {
      type: 'object',
      properties: {
        lessonId: { type: 'string' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: { title: { type: 'string' }, description: { type: 'string' }, maxScore: { type: 'integer' } },
            required: ['title', 'description'],
          },
        },
      },
      required: ['lessonId', 'tasks'],
    },
  },
  {
    name: 'add_test',
    description:
      "Mavzu testiga savollar qo'shadi. Har mavzuda bitta test: mavzuda test bo'lsa savollar shu testning oxiriga qo'shiladi, bo'lmasa test yaratiladi. Test nashr etiladi va barcha guruhlarga beriladi. Mavjud savollarni takrorlamaslik uchun avval get_lesson bilan tekshiring.",
    input_schema: {
      type: 'object',
      properties: {
        lessonId: { type: 'string' },
        title: { type: 'string' },
        passPercent: { type: 'integer' },
        questions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              options: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { key: { type: 'string' }, text: { type: 'string' }, correct: { type: 'boolean' } },
                  required: ['key', 'text', 'correct'],
                },
              },
            },
            required: ['text', 'options'],
          },
        },
      },
      required: ['lessonId', 'questions'],
    },
  },
  {
    name: 'create_group',
    description: "Yangi guruh yaratadi (barcha nashr etilgan mavzular va ularning testlari guruhga avtomatik ochiladi).",
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        description: { type: 'string' },
      },
      required: ['name'],
    },
  },
  {
    name: 'create_students',
    description:
      "Talabalar akkauntlarini yaratadi va guruhga qo'shadi. Login va vaqtinchalik parollar ustozga ekranda alohida ko'rsatiladi (sizga berilmaydi). Ism-familiyalarni faqat ustoz bergan ro'yxatdan oling — o'ylab topmang.",
    input_schema: {
      type: 'object',
      properties: {
        groupId: { type: 'string' },
        students: {
          type: 'array',
          items: {
            type: 'object',
            properties: { firstName: { type: 'string' }, lastName: { type: 'string' } },
            required: ['firstName', 'lastName'],
          },
        },
      },
      required: ['groupId', 'students'],
    },
  },
  {
    name: 'list_students',
    description: "Guruhdagi talabalar ro'yxati (ism, login).",
    input_schema: { type: 'object', properties: { groupId: { type: 'string' } }, required: ['groupId'] },
  },
];

/** Ekranda ko'rsatiladigan natija (modelga emas, ustozga). */
export interface AgentAction {
  tool: AgentToolName;
  ok: boolean;
  summary: string;
  href?: string;
  credentials?: Array<{ name: string; login: string; password: string }>;
}

export interface ToolOutcome {
  /** Modelga qaytadigan qisqa JSON matn. */
  result: string;
  action?: AgentAction;
  isError?: boolean;
}

const LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'q',
  л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ў: 'o', ф: 'f', х: 'x', ҳ: 'h', ц: 'ts',
  ч: 'ch', ш: 'sh', ъ: '', ь: '', ы: 'i', э: 'e', ю: 'yu', я: 'ya',
};
const slugName = (s: string) =>
  s
    .toLowerCase()
    .split('')
    .map((c) => LATIN[c] ?? c)
    .join('')
    .replace(/[‘’ʻʼ`']/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 20) || 'talaba';

/** Parol siyosati: ≥10 belgi, katta va kichik harf, raqam. */
function tempPassword(): string {
  const up = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const low = 'abcdefghijkmnpqrstuvwxyz';
  const dig = '23456789';
  const all = up + low + dig;
  const pick = (set: string) => set[randomInt(set.length)]!;
  const chars = [pick(up), pick(low), pick(dig), ...Array.from({ length: 9 }, () => pick(all))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

export const STUDENT_EMAIL_DOMAIN = 'talaba.local';

@Injectable()
export class AgentTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonsService,
    private readonly groups: GroupsService,
    private readonly members: MembersService,
    private readonly assignments: AssignmentsService,
    private readonly quizzes: QuizzesService,
    private readonly questions: QuestionsService,
    private readonly users: UsersService,
  ) {}

  async run(name: string, rawInput: unknown, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    if (!(name in INPUTS)) return { result: `Noma'lum asbob: ${name}`, isError: true };
    const tool = name as AgentToolName;
    const parsed = INPUTS[tool].safeParse(rawInput ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
      return { result: `Kirish ma'lumotlari noto'g'ri: ${issues.join('; ')}`, isError: true };
    }
    try {
      return await this.exec(tool, parsed.data as never, actor, client);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { result: `Xato: ${msg}`, isError: true, action: { tool, ok: false, summary: msg } };
    }
  }

  private exec(tool: AgentToolName, input: never, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    switch (tool) {
      case 'platform_overview':
        return this.overview(actor);
      case 'get_lesson':
        return this.getLesson(input, actor);
      case 'create_lesson':
        return this.createLesson(input, actor, client);
      case 'update_lesson':
        return this.updateLesson(input, actor, client);
      case 'add_tasks':
        return this.addTasks(input, actor, client);
      case 'add_test':
        return this.addTest(input, actor, client);
      case 'create_group':
        return this.createGroup(input, actor, client);
      case 'create_students':
        return this.createStudents(input, actor, client);
      case 'list_students':
        return this.listStudents(input, actor);
    }
  }

  /* ---------------- o'qish ---------------- */

  async overview(actor: Actor): Promise<ToolOutcome> {
    const admin = isTeacher(actor);
    const [lessons, groups] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { archivedAt: null },
        orderBy: { orderIndex: 'asc' },
        select: {
          id: true,
          orderIndex: true,
          titleUz: true,
          theoryUz: true,
          isPublished: true,
          _count: { select: { assignments: true, quizzes: true } },
        },
      }),
      this.prisma.group.findMany({
        where: admin ? {} : { teacherId: actor.id },
        orderBy: { createdAt: 'asc' },
        select: { id: true, nameUz: true, isActive: true, _count: { select: { members: true } } },
      }),
    ]);
    const data = {
      lessons: lessons.map((l) => ({
        id: l.id,
        n: l.orderIndex + 1,
        title: l.titleUz,
        published: l.isPublished,
        theoryChars: l.theoryUz?.length ?? 0,
        tasks: l._count.assignments,
        tests: l._count.quizzes,
      })),
      groups: groups.map((g) => ({
        id: g.id,
        name: g.nameUz,
        active: g.isActive,
        students: g._count.members,
      })),
    };
    return { result: JSON.stringify(data) };
  }

  private async listStudents(input: z.infer<(typeof INPUTS)['list_students']>, actor: Actor): Promise<ToolOutcome> {
    const rows = await this.members.list(input.groupId, actor);
    return {
      result: JSON.stringify(rows.map((m) => ({ name: `${m.student.lastName} ${m.student.firstName}`, login: m.student.email }))),
    };
  }

  private async getLesson(input: z.infer<(typeof INPUTS)['get_lesson']>, actor: Actor): Promise<ToolOutcome> {
    if (!isTeacher(actor)) throw new NotFoundException('Dars topilmadi');
    const l = await this.prisma.lesson.findFirst({
      where: { id: input.lessonId, archivedAt: null },
      select: {
        id: true,
        orderIndex: true,
        titleUz: true,
        objectiveUz: true,
        theoryUz: true,
        isPublished: true,
        assignments: {
          where: { kind: 'TASK' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { titleUz: true, descriptionUz: true, maxScore: true, groupId: true, _count: { select: { submissions: true } } },
        },
        quizzes: {
          orderBy: { createdAt: 'asc' },
          select: {
            titleUz: true,
            passPercent: true,
            isPublished: true,
            questions: { orderBy: { orderIndex: 'asc' }, select: { textUz: true, options: true } },
          },
        },
      },
    });
    if (!l) throw new NotFoundException('Dars topilmadi');
    const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n)}… [qisqartirildi]` : s ?? '');
    const data = {
      id: l.id,
      n: l.orderIndex + 1,
      title: l.titleUz,
      published: l.isPublished,
      objective: l.objectiveUz ?? '',
      theory: clip(l.theoryUz, 40_000),
      tasks: l.assignments.map((a) => ({
        title: a.titleUz,
        description: clip(a.descriptionUz, 3000),
        maxScore: a.maxScore,
        allGroups: a.groupId === null,
        answers: a._count.submissions,
      })),
      tests: l.quizzes.map((q) => ({
        title: q.titleUz,
        passPercent: q.passPercent,
        published: q.isPublished,
        questions: q.questions.map((qq) => ({
          text: qq.textUz,
          options: (Array.isArray(qq.options) ? (qq.options as Array<{ key?: string; textUz?: string; isCorrect?: boolean }>) : []).map(
            (o) => `${o.key ?? '?'}) ${o.textUz ?? ''}${o.isCorrect ? ' ✓' : ''}`,
          ),
        })),
      })),
    };
    return { result: JSON.stringify(data) };
  }

  /* ---------------- darslar ---------------- */

  private async lessonRef(lessonId: string, actor: Actor) {
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, archivedAt: null },
      select: { id: true, titleUz: true },
    });
    if (!lesson || !isTeacher(actor)) throw new NotFoundException('Dars topilmadi');
    return lesson;
  }

  private async createLesson(input: z.infer<(typeof INPUTS)['create_lesson']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const lesson = await this.lessons.create(
      {
        titleUz: input.title,
        objectiveUz: input.objective || null,
        theoryUz: input.theory?.trim() || null,
        procedureUz: [],
        isPublished: true,
      },
      actor,
      client,
    );
    const parts: string[] = [];
    let tasksMade = 0;
    let testQuestions = 0;
    if (input.tasks?.length) tasksMade = (await this.makeTasks(lesson.id, input.tasks, actor, client)).made;
    if (input.test) testQuestions = (await this.makeTest(lesson.id, input.test, actor, client)).questions;
    if (input.theory) parts.push('nazariya');
    if (tasksMade) parts.push(`${tasksMade} ta topshiriq`);
    if (testQuestions) parts.push(`${testQuestions} savolli test`);
    const href = `/learning/${lesson.id}`;
    return {
      result: JSON.stringify({ lessonId: lesson.id, n: lesson.orderIndex + 1, tasks: tasksMade, testQuestions }),
      action: {
        tool: 'create_lesson',
        ok: true,
        summary: `«${lesson.titleUz}» darsi qo‘shildi${parts.length ? `: ${parts.join(', ')}` : ''}`,
        href,
      },
    };
  }

  private async updateLesson(input: z.infer<(typeof INPUTS)['update_lesson']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    const lesson = await this.lessons.update(
      input.lessonId,
      {
        ...(input.title ? { titleUz: input.title } : {}),
        ...(input.objective !== undefined ? { objectiveUz: input.objective || null } : {}),
        ...(input.theory !== undefined ? { theoryUz: input.theory.trim() || null } : {}),
      },
      actor,
      client,
    );
    const changed = [input.title && 'nomi', input.objective !== undefined && 'maqsadi', input.theory !== undefined && 'nazariyasi'].filter(Boolean);
    return {
      result: JSON.stringify({ ok: true }),
      action: {
        tool: 'update_lesson',
        ok: true,
        summary: `«${lesson.titleUz}» darsining ${changed.join(', ')} yangilandi`,
        href: `/learning/${ref.id}`,
      },
    };
  }

  /** Mavzu darajasidagi topshiriqlar (groupId = null) — barcha guruh talabalariga, yangi guruhlarga ham. */
  private async makeTasks(lessonId: string, tasks: z.infer<typeof taskSchema>[], actor: Actor, client: ClientInfo) {
    for (const t of tasks) {
      await this.assignments.create(
        {
          groupId: null,
          lessonId,
          kind: 'TASK',
          titleUz: t.title,
          descriptionUz: t.description,
          maxScore: t.maxScore ?? 100,
          allowLate: true,
          latePenaltyPercent: 0,
        },
        actor,
        client,
      );
    }
    return { made: tasks.length, allGroups: true };
  }

  private async makeTest(
    lessonId: string,
    test: z.infer<typeof testSchema>,
    actor: Actor,
    client: ClientInfo,
  ) {
    for (const [i, q] of test.questions.entries()) {
      if (q.options.filter((o) => o.correct).length !== 1) {
        throw new BadRequestException(`${i + 1}-savolda aniq bitta to'g'ri javob bo'lishi kerak`);
      }
    }
    // Har mavzuda bitta test (o'qituvchi sahifasidagi kabi): bor bo'lsa — savollar oxiriga qo'shiladi.
    const existing = await this.prisma.quiz.findFirst({
      where: { lessonId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, _count: { select: { questions: true } } },
    });
    const quiz =
      existing ??
      (await this.quizzes.create(
        { lessonId, titleUz: test.title || 'Test', passPercent: test.passPercent ?? 60, descriptionUz: null },
        actor,
        client,
      ));
    const start = existing?._count.questions ?? 0;
    for (const [i, q] of test.questions.entries()) {
      await this.questions.add(
        quiz.id,
        {
          type: 'SINGLE_CHOICE',
          textUz: q.text,
          orderIndex: start + i,
          options: q.options.map((o) => ({ key: o.key.toUpperCase(), textUz: o.text, isCorrect: o.correct })),
        },
        actor,
      );
    }
    // Nashr etilgan mavzu testi barcha guruhlarga avtomatik biriktiriladi (QuizzesService.update).
    await this.quizzes.update(quiz.id, { isPublished: true }, actor, client);
    const groups = await this.prisma.groupQuiz.count({ where: { quizId: quiz.id } });
    return { quizId: quiz.id, questions: test.questions.length, total: start + test.questions.length, appended: !!existing, groups };
  }

  private async addTasks(input: z.infer<(typeof INPUTS)['add_tasks']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    const r = await this.makeTasks(ref.id, input.tasks, actor, client);
    return {
      result: JSON.stringify(r),
      action: {
        tool: 'add_tasks',
        ok: true,
        summary: `«${ref.titleUz}» darsiga ${r.made} ta topshiriq qo‘shildi (barcha guruhlar uchun)`,
        href: `/learning/${ref.id}`,
      },
    };
  }

  private async addTest(input: z.infer<(typeof INPUTS)['add_test']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    const r = await this.makeTest(ref.id, input, actor, client);
    return {
      result: JSON.stringify(r),
      action: {
        tool: 'add_test',
        ok: true,
        summary: r.appended
          ? `«${ref.titleUz}» darsi testiga ${r.questions} ta savol qo‘shildi (jami ${r.total} ta)`
          : `«${ref.titleUz}» darsiga ${r.questions} savolli test qo‘shildi va ${r.groups} ta guruhga berildi`,
        href: `/learning/${ref.id}`,
      },
    };
  }

  /* ---------------- guruh va talabalar ---------------- */

  private async createGroup(input: z.infer<(typeof INPUTS)['create_group']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const group = await this.groups.create({ nameUz: input.name, descriptionUz: input.description ?? null }, actor, client);
    return {
      result: JSON.stringify({ groupId: group.id }),
      action: {
        tool: 'create_group',
        ok: true,
        summary: `«${group.nameUz}» guruhi yaratildi`,
        href: '/groups',
      },
    };
  }

  private async createStudents(input: z.infer<(typeof INPUTS)['create_students']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const group = await this.prisma.group.findUnique({ where: { id: input.groupId }, select: { nameUz: true, teacherId: true } });
    if (!group || (!isTeacher(actor) && group.teacherId !== actor.id)) throw new NotFoundException('Guruh topilmadi');
    const self = await this.prisma.user.findUnique({ where: { id: actor.id }, select: { organizationId: true } });
    const credentials: NonNullable<AgentAction['credentials']> = [];
    const failed: string[] = [];
    for (const s of input.students) {
      const name = `${s.lastName} ${s.firstName}`;
      const base = `${slugName(s.lastName)}.${slugName(s.firstName)}`;
      const password = tempPassword();
      let created = false;
      for (let attempt = 0; attempt < 4 && !created; attempt++) {
        const login = `${base}${attempt ? randomInt(10, 99) : ''}@${STUDENT_EMAIL_DOMAIN}`;
        try {
          const user = await this.users.create(
            {
              firstName: s.firstName,
              lastName: s.lastName,
              email: login,
              password,
              organizationId: self?.organizationId ?? null,
              roleSlugs: ['STUDENT'],
              isActive: true,
            } as never,
            actor,
            client,
          );
          await this.members.add(input.groupId, user.id, actor, client);
          credentials.push({ name, login, password });
          created = true;
        } catch (err) {
          if (!(err instanceof Error && /allaqachon/.test(err.message)) || attempt === 3) {
            failed.push(`${name}: ${err instanceof Error ? err.message : 'xato'}`);
            break;
          }
        }
      }
    }
    return {
      // Parollar modelga berilmaydi — faqat ekranda ustozga.
      result: JSON.stringify({ created: credentials.length, failed }),
      action: {
        tool: 'create_students',
        ok: credentials.length > 0,
        summary: `«${group.nameUz}» guruhiga ${credentials.length} ta talaba qo‘shildi${failed.length ? `, ${failed.length} tasi qo‘shilmadi` : ''}`,
        href: '/groups',
        credentials,
      },
    };
  }
}
