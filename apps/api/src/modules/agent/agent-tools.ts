import { randomInt, randomUUID } from 'node:crypto';

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';

import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { type Actor, type ClientInfo, isTeacher } from '../auth/actor';
import { LessonsService } from '../lessons/lessons.service';
import { GroupsService } from '../groups/groups.service';
import { MembersService } from '../groups/members.service';
import { AssignmentsService } from '../learning/assignments.service';
import { StatsService } from '../learning/stats.service';
import { QuestionsService } from '../quizzes/questions.service';
import { QuizzesService } from '../quizzes/quizzes.service';
import { UsersService } from '../users/users.service';
import { agentImageKey } from './agent-documents';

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
  list_students: z.object({ groupId: z.string().uuid().optional() }),
  student_stats: z.object({ groupId: z.string().uuid().optional() }),
  recent_activity: z.object({ groupId: z.string().uuid().optional(), days: z.number().int().min(1).max(30).optional() }),
  assign_students: z.object({
    groupId: z.string().uuid(),
    students: z.array(z.string().trim().min(2).max(200)).min(1).max(100),
  }),
  delete_lesson: z.object({ lessonId: z.string().uuid() }),
  confirm_pending: z.object({}),
  add_lesson_image: z.object({
    lessonId: z.string().uuid(),
    imageId: z.string().uuid(),
    position: z.enum(['cover', 'end', 'after']),
    after: z.string().trim().min(3).max(300).optional(),
    caption: z.string().trim().max(200).optional(),
  }),
  lesson_section_link: z.object({
    lessonId: z.string().uuid(),
    section: z.enum(['nazariya', 'video', 'topshiriqlar', 'test']),
  }),
} as const;

const SECTION_LABEL = { nazariya: 'Nazariya', video: 'Video', topshiriqlar: 'Topshiriqlar', test: 'Test' } as const;

export type AgentToolName = keyof typeof INPUTS;

/** Ma'lumot qo'shadigan, o'zgartiradigan yoki o'chiradigan asboblar — ustoz tasdig'isiz bajarilmaydi. */
const WRITE_TOOLS = new Set<AgentToolName>([
  'create_lesson',
  'update_lesson',
  'add_tasks',
  'add_test',
  'create_group',
  'create_students',
  'assign_students',
  'delete_lesson',
  'add_lesson_image',
]);

/** Tasdiq kutayotgan amal: kirishi serverda saqlanadi (model uni qayta yubormaydi — fayl matni ham yo'qolmaydi). */
export interface PendingCall {
  tool: AgentToolName;
  input: unknown;
  preview: string;
  /** Kartochkada ochib ko'rsatiladigan tafsilot (test savollari, talabalar ro'yxati). */
  details?: string[];
}

/** Bitta so'rov davomidagi tasdiq holati. */
export interface ToolContext {
  /** Shu so'rovda tasdiqqa qo'yilganlar. */
  pending: PendingCall[];
  /** Oldingi javobda tasdiq kutgan amallar (confirm_pending ularni bajaradi). */
  confirmable: PendingCall[];
}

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
    description:
      "Talabalar ro'yxati (ism, login, guruh). groupId berilsa — shu guruhdagilar; berilmasa — platformadagi barcha talabalar (guruhsizlari ham).",
    input_schema: { type: 'object', properties: { groupId: { type: 'string' } } },
  },
  {
    name: 'student_stats',
    description:
      "Statistika. groupId'siz — har guruh bo'yicha: talabalar soni, o'rtacha progress, o'rtacha test bali, tekshirilmagan topshiriqlar. groupId bilan — shu guruh talabalari: progress (%), test va topshiriq o'rtacha bali (%), o'qish vaqti, oxirgi faollik, muddati o'tgan topshiriqlar, xavf belgilari.",
    input_schema: { type: 'object', properties: { groupId: { type: 'string' } } },
  },
  {
    name: 'recent_activity',
    description:
      "Talabalarning so'nggi faolligi: kim kirdi, qaysi mavzuni tugatdi, topshiriq yubordi, test yechdi (natijasi bilan), ustozga savol yozdi; hozir onlayn talabalar. days — necha kunlik (standart 7), groupId — bitta guruh.",
    input_schema: { type: 'object', properties: { groupId: { type: 'string' }, days: { type: 'integer' } } },
  },
  {
    name: 'assign_students',
    description:
      "Platformada bor talabalarni guruhga biriktiradi; boshqa guruhda bo'lsa — shu guruhga ko'chiradi (talaba bir vaqtda bitta guruhda bo'ladi). students — login (email) yoki «Familiya Ism». Yangi akkaunt yaratmaydi: yangi talaba uchun create_students.",
    input_schema: {
      type: 'object',
      properties: { groupId: { type: 'string' }, students: { type: 'array', items: { type: 'string' } } },
      required: ['groupId', 'students'],
    },
  },
  {
    name: 'delete_lesson',
    description:
      "Darsni (mavzuni) o'chiradi: arxivga o'tkazadi, talabalarga ko'rinmay qoladi.",
    input_schema: { type: 'object', properties: { lessonId: { type: 'string' } }, required: ['lessonId'] },
  },
  {
    name: 'add_lesson_image',
    description:
      "Ustoz yuborgan rasmni (imageId — xabardagi «rasm:...» ID) mavzuga qo'yadi, matnni qayta yozmaydi. position: 'cover' — mavzu yuzi (muqova; nazariya boshiga qo'yiladi), 'end' — nazariya oxiriga, 'after' — nazariyadagi 'after' matni bor xatboshidan keyin. caption — rasm tagidagi qisqa izoh.",
    input_schema: {
      type: 'object',
      properties: {
        lessonId: { type: 'string' },
        imageId: { type: 'string' },
        position: { type: 'string', enum: ['cover', 'end', 'after'] },
        after: { type: 'string', description: "position='after' bo'lsa: nazariyadagi xatboshidan aynan bir parcha" },
        caption: { type: 'string' },
      },
      required: ['lessonId', 'imageId', 'position'],
    },
  },
  {
    name: 'confirm_pending',
    description:
      "Oldingi javobda tasdiq kutgan amallarni bajaradi. Faqat ustoz shu xabarida aniq rozilik bersa (ha, tasdiqlayman, mayli) chaqir.",
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'lesson_section_link',
    description:
      "Dars ichidagi bo'limga (nazariya, video, topshiriqlar, test) havola kartochkasini ko'rsatadi. Video faylni chat orqali yuklab bo'lmaydi — video so'ralsa, section='video' bilan havola ber: ustoz o'sha bo'limdagi «Video fayllar» qismiga MP4 faylni tashlaydi yoki tanlaydi.",
    input_schema: {
      type: 'object',
      properties: { lessonId: { type: 'string' }, section: { type: 'string', enum: ['nazariya', 'video', 'topshiriqlar', 'test'] } },
      required: ['lessonId', 'section'],
    },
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
  /** confirm_pending — bir nechta amal natijasi. */
  actions?: AgentAction[];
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

const UZ_MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** ISO vaqt → Toshkent vaqti bilan «13-dekabr, 14:28» (model UTC'ni o'zi o'girmasligi uchun). */
export function tashkentTime(iso: string | null): string | null {
  if (!iso) return null;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return `${p.day}-${UZ_MONTHS[Number(p.month) - 1]}, ${p.hour}:${p.minute}`;
}

/** Rasm qayerga qo'yilishi — tasdiq kartasi va natija uchun (masalan: «Kuzatish…» dan keyin). */
function imageWhere(c: { position?: string; after?: string }): string {
  if (c.position === 'cover') return 'mavzu yuziga (muqova)';
  if (c.position === 'after' && c.after) {
    const a = c.after.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim();
    return `matn ichiga — «${a.length > 50 ? `${a.slice(0, 50)}…` : a}» dan keyin`;
  }
  return 'matn oxiriga';
}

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
    private readonly storage: StorageService,
    private readonly stats: StatsService,
  ) {}

  async run(name: string, rawInput: unknown, actor: Actor, client: ClientInfo, ctx: ToolContext): Promise<ToolOutcome> {
    if (!(name in INPUTS)) return { result: `Noma'lum asbob: ${name}`, isError: true };
    const tool = name as AgentToolName;
    const parsed = INPUTS[tool].safeParse(rawInput ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`);
      return { result: `Kirish ma'lumotlari noto'g'ri: ${issues.join('; ')}`, isError: true };
    }
    if (tool === 'confirm_pending') return this.confirmPending(ctx, actor, client);
    if (WRITE_TOOLS.has(tool)) {
      try {
        const { preview, details } = await this.preview(tool, parsed.data as never, actor);
        ctx.pending.push({ tool, input: parsed.data, preview, ...(details?.length ? { details } : {}) });
        return {
          result: JSON.stringify({
            status: 'tasdiq kutilmoqda',
            preview,
            next: "Hali bajarilmadi. Ustozga nima qilinishini 1 gapda ayt va «Tasdiqlaysizmi?» deb so'ra (ro'yxat ekranda kartochkada ko'rinadi). Ustoz rozi bo'lsa — keyingi xabarda confirm_pending.",
          }),
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { result: `Xato: ${msg}`, isError: true };
      }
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
      case 'student_stats':
        return this.studentStats(input, actor);
      case 'recent_activity':
        return this.recentActivity(input, actor);
      case 'assign_students':
        return this.assignStudents(input, actor, client);
      case 'delete_lesson':
        return this.deleteLesson(input, actor, client);
      case 'lesson_section_link':
        return this.sectionLink(input, actor);
      case 'confirm_pending':
        return Promise.resolve({ result: 'confirm_pending alohida bajariladi' });
      case 'add_lesson_image':
        return this.addLessonImage(input, actor, client);
    }
  }

  /** Oldingi javobda tasdiqqa qo'yilgan amallarni bajaradi (bir marta). */
  private async confirmPending(ctx: ToolContext, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const calls = ctx.confirmable.splice(0);
    if (!calls.length) return { result: JSON.stringify({ done: 0, note: 'Tasdiq kutayotgan amal yo‘q' }) };
    const actions: AgentAction[] = [];
    const results: string[] = [];
    for (const c of calls) {
      const parsed = INPUTS[c.tool].safeParse(c.input);
      if (!parsed.success) {
        actions.push({ tool: c.tool, ok: false, summary: `${c.preview} — ma'lumot noto'g'ri` });
        continue;
      }
      try {
        const input = await this.resolveImages(parsed.data, actor);
        const out = await this.exec(c.tool, input as never, actor, client);
        if (out.action) actions.push(out.action);
        results.push(`${c.tool}: ${out.result}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        actions.push({ tool: c.tool, ok: false, summary: `${c.preview} — ${msg}` });
        results.push(`${c.tool}: Xato: ${msg}`);
      }
    }
    return { result: results.join('\n') || 'Bajarilmadi', actions };
  }

  /**
   * Matndagi «rasm:<id>» havolalarini ochiq rasmga aylantiradi: ustozning skrinshoti faqat tasdiqdan keyin
   * (darsga qo'yilganda) ochiq bucket'ga nusxalanadi. Boshqa foydalanuvchining rasmi topilmaydi (kalit egasi bo'yicha).
   */
  private async resolveImages<T>(input: T, actor: Actor): Promise<T> {
    const raw = JSON.stringify(input);
    const ids = [...new Set([...raw.matchAll(/rasm:([0-9a-f-]{36})/gi)].map((m) => m[1]!.toLowerCase()))];
    if (!ids.length) return input;
    let out = raw;
    for (const id of ids) {
      const data = await this.storage.get(agentImageKey(actor.id, id)).catch(() => null);
      if (!data) throw new NotFoundException('Rasm topilmadi — qayta yuboring');
      const key = `lesson-img/${randomUUID()}.jpg`;
      await this.storage.put(key, data, 'image/jpeg', 'public');
      out = out.split(`rasm:${id}`).join(this.storage.publicUrl(key));
    }
    return JSON.parse(out) as T;
  }

  private async addLessonImage(input: z.infer<(typeof INPUTS)['add_lesson_image']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    const row = await this.prisma.lesson.findUniqueOrThrow({ where: { id: ref.id }, select: { theoryUz: true } });
    const theory = (row.theoryUz ?? '').trim();
    // imageId bu yerga resolveImages'dan keyin URL bo'lib keladi
    const url = /^https?:\/\//.test(input.imageId) ? input.imageId : (await this.resolveImages(`rasm:${input.imageId}`, actor));
    const md = `![${(input.caption ?? '').replace(/[[\]]/g, '')}](${url})`;
    let next: string;
    let where: string;
    if (input.position === 'cover') {
      next = theory ? `${md}\n\n${theory}` : md;
      where = 'mavzu yuziga (muqova)';
    } else if (input.position === 'after' && input.after) {
      const blocks = theory.split(/\n{2,}/);
      const i = blocks.findIndex((b) => b.includes(input.after!));
      if (i === -1) throw new BadRequestException('Ko‘rsatilgan matn nazariyada topilmadi');
      blocks.splice(i + 1, 0, md);
      next = blocks.join('\n\n');
      where = imageWhere(input);
    } else {
      next = theory ? `${theory}\n\n${md}` : md;
      where = 'matn oxiriga';
    }
    await this.lessons.update(ref.id, { theoryUz: next }, actor, client);
    return {
      result: JSON.stringify({ ok: true }),
      action: { tool: 'add_lesson_image', ok: true, summary: `«${ref.titleUz}» darsiga rasm qo‘yildi — ${where}`, href: `/learning/${ref.id}?bolim=nazariya` },
    };
  }

  /** Tasdiq kartochkasi uchun: nima qilinishi oddiy tilda (+ ochib ko'rsatiladigan tafsilot). */
  private async preview(tool: AgentToolName, input: never, actor: Actor): Promise<{ preview: string; details?: string[] }> {
    const p = await this.previewText(tool, input, actor);
    const i = input as Record<string, unknown>;
    const qs = (tool === 'add_test' ? i : tool === 'create_lesson' ? (i.test as Record<string, unknown> | undefined) : undefined)?.questions as
      | z.infer<typeof questionSchema>[]
      | undefined;
    const tasks = (tool === 'add_tasks' || tool === 'create_lesson' ? i.tasks : undefined) as z.infer<typeof taskSchema>[] | undefined;
    const details = [
      ...(tasks ?? []).map((t, n) => {
        const body = t.description.replace(/!\[[^\]]*\]\([^)]*\)/g, '[rasm]').replace(/\s+/g, ' ').trim();
        return `Topshiriq ${n + 1}. ${t.title}\n   ${body.length > 220 ? `${body.slice(0, 220)}…` : body}`;
      }),
      ...(qs ?? []).map(
        (q, n) => `${n + 1}. ${q.text}\n${q.options.map((o) => `   ${o.key}) ${o.text}${o.correct ? '  ✓' : ''}`).join('\n')}`,
      ),
    ];
    return { preview: p, ...(details.length ? { details } : {}) };
  }

  private async previewText(tool: AgentToolName, input: never, actor: Actor): Promise<string> {
    const i = input as Record<string, unknown> & { lessonId?: string; groupId?: string };
    const lesson = i.lessonId ? (await this.lessonRef(i.lessonId, actor)).titleUz : '';
    const group = i.groupId
      ? (await this.prisma.group.findUnique({ where: { id: i.groupId }, select: { nameUz: true } }))?.nameUz
      : '';
    if (i.groupId && !group) throw new NotFoundException('Guruh topilmadi');
    const list = (xs: string[], max = 8) => xs.slice(0, max).join(', ') + (xs.length > max ? ` va yana ${xs.length - max} ta` : '');
    switch (tool) {
      case 'create_lesson': {
        const c = i as unknown as z.infer<(typeof INPUTS)['create_lesson']>;
        const parts = [
          c.theory?.trim() && 'nazariya',
          c.tasks?.length && `${c.tasks.length} ta topshiriq`,
          c.test?.questions.length && `${c.test.questions.length} savolli test`,
        ].filter(Boolean);
        return `Yangi dars: «${c.title}»${parts.length ? ` (${parts.join(', ')})` : ''}`;
      }
      case 'update_lesson': {
        const c = i as unknown as z.infer<(typeof INPUTS)['update_lesson']>;
        const what = [c.title && `nomi → «${c.title}»`, c.objective !== undefined && 'maqsadi', c.theory !== undefined && 'nazariyasi'].filter(Boolean);
        return `«${lesson}» darsi: ${what.join(', ') || 'o‘zgarish yo‘q'} yangilanadi`;
      }
      case 'add_tasks': {
        const c = i as unknown as z.infer<(typeof INPUTS)['add_tasks']>;
        return `«${lesson}» darsiga ${c.tasks.length} ta topshiriq`;
      }
      case 'add_test': {
        const c = i as unknown as z.infer<(typeof INPUTS)['add_test']>;
        return `«${lesson}» darsiga ${c.questions.length} ta test savoli`;
      }
      case 'create_group':
        return `Yangi guruh: «${(i as { name: string }).name}»`;
      case 'create_students': {
        const c = i as unknown as z.infer<(typeof INPUTS)['create_students']>;
        return `«${group}» guruhiga ${c.students.length} ta yangi talaba: ${list(c.students.map((s) => `${s.lastName} ${s.firstName}`))}`;
      }
      case 'assign_students': {
        const c = i as unknown as z.infer<(typeof INPUTS)['assign_students']>;
        return `«${group}» guruhiga biriktiriladi: ${list(c.students)}`;
      }
      case 'delete_lesson':
        return `«${lesson}» darsi o‘chiriladi (arxivga o‘tkaziladi)`;
      case 'add_lesson_image': {
        const c = i as unknown as z.infer<(typeof INPUTS)['add_lesson_image']>;
        const where = imageWhere(c);
        return `«${lesson}» darsiga rasm qo‘yiladi — ${where}`;
      }
      default:
        return tool;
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
    if (input.groupId) {
      const rows = await this.members.list(input.groupId, actor);
      return {
        result: JSON.stringify(rows.map((m) => ({ name: `${m.student.lastName} ${m.student.firstName}`, login: m.student.email }))),
      };
    }
    const rows = await this.prisma.user.findMany({
      where: {
        isActive: true,
        roles: { some: { role: { slug: 'STUDENT' } } },
        createdById: isTeacher(actor) ? undefined : actor.id,
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: 300,
      select: { firstName: true, lastName: true, email: true, groupMembership: { select: { group: { select: { nameUz: true } } } } },
    });
    return {
      result: JSON.stringify(
        rows.map((u) => ({ name: `${u.lastName} ${u.firstName}`, login: u.email, group: u.groupMembership?.group.nameUz ?? null })),
      ),
    };
  }

  private async studentStats(input: z.infer<(typeof INPUTS)['student_stats']>, actor: Actor): Promise<ToolOutcome> {
    const fmtTime = (sec: number) => (sec >= 3600 ? `${Math.round(sec / 360) / 10} soat` : `${Math.round(sec / 60)} daqiqa`);
    if (input.groupId) {
      const [g, rows] = await Promise.all([this.stats.group(input.groupId, actor), this.stats.groupStudents(input.groupId, actor)]);
      return {
        result: JSON.stringify({
          group: { students: g.studentCount, avgProgress: g.avgProgressPercent, avgQuizScore: g.avgQuizScore, ungradedSubmissions: g.pendingSubmissions },
          students: rows.map((r) => ({
            name: `${r.student.lastName} ${r.student.firstName}`,
            progress: r.progressPercent,
            quizAvg: r.quizzesAverageScore,
            taskAvg: r.assignmentsAverageScore,
            studyTime: fmtTime(r.totalStudyTimeSec),
            lastActivity: tashkentTime(r.lastActivityAt),
            overdueTasks: r.overdueAssignments,
            risks: r.risks.map((k) => ({ inactive_7d: '7 kundan beri faol emas', low_avg_score: 'o‘rtacha bali past', overdue_2plus: '2+ topshiriq muddati o‘tgan' })[k] ?? k),
          })),
        }),
        action: { tool: 'student_stats', ok: true, summary: 'Guruh talabalari statistikasi', href: `/stats/groups/${input.groupId}` },
      };
    }
    const groups = await this.prisma.group.findMany({
      where: { isActive: true, ...(isTeacher(actor) ? {} : { teacherId: actor.id }) },
      orderBy: { nameUz: 'asc' },
      select: { id: true, nameUz: true },
    });
    const list = await Promise.all(groups.map(async (g) => ({ name: g.nameUz, ...(await this.stats.group(g.id, actor)) })));
    return {
      result: JSON.stringify(
        list.map((g) => ({ group: g.name, groupId: g.groupId, students: g.studentCount, avgProgress: g.avgProgressPercent, avgQuizScore: g.avgQuizScore, ungradedSubmissions: g.pendingSubmissions })),
      ),
      action: { tool: 'student_stats', ok: true, summary: 'Guruhlar statistikasi', href: '/stats' },
    };
  }

  private async recentActivity(input: z.infer<(typeof INPUTS)['recent_activity']>, actor: Actor): Promise<ToolOutcome> {
    const a = await this.stats.activity(actor, { groupId: input.groupId, days: input.days ?? 7, limit: 30 });
    const label = { login: 'kirdi', lesson: 'mavzuni tugatdi', assignment: 'topshiriq yubordi', quiz: 'test yechdi', question: 'ustozga savol yozdi' } as const;
    return {
      result: JSON.stringify({
        onlineNow: a.online.map((o) => o.fullName),
        now: tashkentTime(new Date().toISOString()),
        events: a.items.map((i) => ({ at: tashkentTime(i.at), student: i.student.fullName, group: i.student.group, did: label[i.type], what: i.title, result: i.detail })),
      }),
      action: { tool: 'recent_activity', ok: true, summary: 'So‘nggi faollik', href: '/stats' },
    };
  }

  /** Bor talabalarni guruhga biriktirish / boshqa guruhdan ko'chirish. */
  private async assignStudents(input: z.infer<(typeof INPUTS)['assign_students']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const group = await this.prisma.group.findUnique({ where: { id: input.groupId }, select: { nameUz: true, teacherId: true } });
    if (!group || (!isTeacher(actor) && group.teacherId !== actor.id)) throw new NotFoundException('Guruh topilmadi');
    const pool = await this.prisma.user.findMany({
      where: { isActive: true, roles: { some: { role: { slug: 'STUDENT' } } }, createdById: isTeacher(actor) ? undefined : actor.id },
      select: { id: true, firstName: true, lastName: true, email: true, groupMembership: { select: { groupId: true } } },
    });
    const norm = (v: string) => v.toLocaleLowerCase('uz').replace(/[ʻʼ'‘’`]/g, '').replace(/\s+/g, ' ').trim();
    const added: string[] = [];
    const moved: string[] = [];
    const already: string[] = [];
    const failed: string[] = [];
    for (const raw of input.students) {
      const q = norm(raw);
      const hits = pool.filter((u) => {
        if (norm(u.email) === q) return true;
        const a = norm(`${u.lastName} ${u.firstName}`);
        const b = norm(`${u.firstName} ${u.lastName}`);
        return a === q || b === q;
      });
      if (hits.length !== 1) {
        failed.push(`${raw}: ${hits.length ? 'bir nechta talaba mos keldi — loginini yozing' : 'topilmadi'}`);
        continue;
      }
      const u = hits[0]!;
      const name = `${u.lastName} ${u.firstName}`;
      const from = u.groupMembership?.groupId ?? null;
      try {
        if (from === input.groupId) {
          already.push(name);
          continue;
        }
        if (from) await this.members.remove(from, u.id, actor, client);
        await this.members.add(input.groupId, u.id, actor, client);
        (from ? moved : added).push(name);
        u.groupMembership = { groupId: input.groupId };
      } catch (err) {
        failed.push(`${name}: ${err instanceof Error ? err.message : 'xato'}`);
      }
    }
    const done = added.length + moved.length;
    const parts = [
      added.length ? `${added.length} ta talaba biriktirildi` : '',
      moved.length ? `${moved.length} tasi boshqa guruhdan ko‘chirildi` : '',
      already.length ? `${already.length} tasi allaqachon shu guruhda` : '',
      failed.length ? `${failed.length} tasi topilmadi` : '',
    ].filter(Boolean);
    // hech kim topilmasa — kartochka chiqmaydi (model keyin create_students bilan yaratishi mumkin)
    if (!done && !already.length) return { result: JSON.stringify({ added, moved, already, failed }) };
    return {
      result: JSON.stringify({ added, moved, already, failed }),
      action: {
        tool: 'assign_students',
        ok: done > 0 || already.length > 0,
        summary: `«${group.nameUz}»: ${parts.join(', ') || 'o‘zgarish yo‘q'}`,
        href: '/groups',
      },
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

  private async deleteLesson(input: z.infer<(typeof INPUTS)['delete_lesson']>, actor: Actor, client: ClientInfo): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    await this.lessons.remove(ref.id, false, actor, client);
    return {
      result: JSON.stringify({ deleted: true }),
      action: { tool: 'delete_lesson', ok: true, summary: `«${ref.titleUz}» darsi o‘chirildi (arxivga o‘tkazildi)`, href: '/learning' },
    };
  }

  private async sectionLink(input: z.infer<(typeof INPUTS)['lesson_section_link']>, actor: Actor): Promise<ToolOutcome> {
    const ref = await this.lessonRef(input.lessonId, actor);
    const label = SECTION_LABEL[input.section];
    const hint = input.section === 'video' ? ' — «Video fayllar» qismiga MP4 faylni tashlang' : '';
    return {
      result: JSON.stringify({ shown: true }),
      action: {
        tool: 'lesson_section_link',
        ok: true,
        summary: `«${ref.titleUz}» — ${label} bo‘limi${hint}`,
        href: `/learning/${ref.id}?bolim=${input.section}`,
      },
    };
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
        href: `/learning/${ref.id}${input.theory !== undefined ? '?bolim=nazariya' : ''}`,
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
        href: `/learning/${ref.id}?bolim=topshiriqlar`,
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
        href: `/learning/${ref.id}?bolim=test`,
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
