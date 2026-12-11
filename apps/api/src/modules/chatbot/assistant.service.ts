import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AiDockDto, AiFileDto, AiStatusDto, StreamMessageInput } from '@eco/shared';

import type { StreamSink } from '../../common/http/sse';
import { type Env, InjectEnv } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { type Actor, isStudent } from '../auth/actor';
import { LessonAccess, STUDENT_LESSON_WHERE } from '../lessons/lesson-access.service';
import { AiService } from './ai.service';
import { AiUnavailableError } from './ai-unavailable';
import {
  ASSISTANT_TEXT,
  DRAFT_SUFFIX,
  STUDENT_RULES,
  TEACHER_RULES,
  buildHistory,
  deriveTitle,
  plainText,
  tashkentDayStart,
  testQuestionHit,
} from './assistant-rules';
import { MESSAGE_SELECT, toMessageDto } from './conversations.service';
import { KnowledgeService } from './knowledge.service';
import type { AiAttachment, AiSystem, AiTurn } from './providers/ai-provider';

/** Ustoz va administrator uchun kunlik chegara. */
const STAFF_DAILY_LIMIT = 100;
/** AI'ga yuboriladigan oxirgi xabarlar. */
const HISTORY_LIMIT = 12;
/** Yordamchi oynasida ko'rsatiladigan xabarlar. */
const DOCK_LIMIT = 40;
/** Test qulfi eng ko'pi bilan shuncha turadi (topshirilmasa ham). */
const TEST_LOCK_MS = 90 * 60 * 1000;
/** Dars kontekstidagi matnlar chegarasi (belgi). */
const THEORY_CHARS = 30_000;
const MATERIAL_CHARS = 20_000;
/** Mavzu topshiriqlari matni chegarasi (belgi). */
const TASK_CHARS = 12_000;

interface TestLock {
  quizId: string;
  at: number;
  started: boolean;
}

/** Fayllarni o'qib AI'ga beradigan tashqi qism (biriktirmalar servisi). */
export interface AttachmentReader {
  resolveOwned(userId: string, ids: string[]): Promise<AiFileDto[]>;
  read(ownerId: string, file: AiFileDto): Promise<AiAttachment | null>;
  withUrls(ownerId: string, files: AiFileDto[]): Promise<AiFileDto[]>;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * anatomiyakreativ yordamchisi tamoyili: qat'iy qoidalar + platforma qo'llanmasi +
 * joriy dars konteksti, javob oqim bilan, kunlik limit, test paytida qulf,
 * test savolini nusxa qilib so'rashdan himoya.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);
  private readonly testLocks = new Map<string, TestLock>();
  private attachments: AttachmentReader | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly access: LessonAccess,
    private readonly knowledge: KnowledgeService,
    @InjectEnv() private readonly env: Env,
  ) {}

  /** Biriktirmalar moduli o'zini shu yerda ro'yxatdan o'tkazadi. */
  useAttachments(reader: AttachmentReader) {
    this.attachments = reader;
  }

  private limitFor(actor: Actor) {
    return isStudent(actor) ? this.env.AI_DAILY_LIMIT : STAFF_DAILY_LIMIT;
  }

  /** Bugun (Toshkent vaqti) yuborilgan savollar — o'chirilgan suhbatlar ham hisobga kiradi. */
  private usedToday(userId: string) {
    return this.prisma.aiMessage.count({
      where: { role: 'USER', conversation: { userId }, createdAt: { gte: tashkentDayStart() } },
    });
  }

  async status(actor: Actor): Promise<AiStatusDto> {
    const [cfg, used] = await Promise.all([this.ai.resolve(), this.usedToday(actor.id)]);
    const limit = this.limitFor(actor);
    return {
      enabled: !!cfg.apiKey,
      inTest: isStudent(actor) ? await this.inTest(actor.id) : false,
      remaining: Math.max(0, limit - used),
      limit,
    };
  }

  /** Yordamchi oynasi: eng so'nggi (o'chirilmagan) suhbat. */
  async dock(actor: Actor): Promise<AiDockDto> {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { userId: actor.id, deletedAt: null, kind: 'ASSISTANT' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (!conv) return { conversationId: null, messages: [] };
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: DOCK_LIMIT,
      select: MESSAGE_SELECT,
    });
    return { conversationId: conv.id, messages: await this.withFileUrls(actor.id, rows.reverse().map(toMessageDto)) };
  }

  /** Xabarlardagi fayllarga ko'rish havolasi. */
  async withFileUrls<T extends { files: AiFileDto[] }>(ownerId: string, items: T[]): Promise<T[]> {
    if (!this.attachments) return items;
    return Promise.all(
      items.map(async (m) => (m.files.length ? { ...m, files: await this.attachments!.withUrls(ownerId, m.files) } : m)),
    );
  }

  /* ---------------- test rejimi ---------------- */

  /**
   * Test sahifasi ochildi (started=false) yoki talaba javob belgilay boshladi
   * (started=true). Faqat talabaning guruhiga berilgan test qulflaydi.
   */
  async lockForTest(actor: Actor, quizId: string, started: boolean): Promise<void> {
    if (!isStudent(actor)) return;
    const groupId = await this.access.activeGroupId(actor.id);
    if (!groupId) return;
    const assigned = await this.prisma.groupQuiz.findUnique({
      where: { quizId_groupId: { quizId, groupId } },
      select: { quizId: true },
    });
    if (!assigned) return;
    const prev = this.testLocks.get(actor.id);
    // Boshlangan boshqa test qulfi saqlanadi — boshqa test sahifasini ochib-yopish uni bekor qilmaydi.
    if (prev && prev.quizId !== quizId && prev.started && (await this.inTest(actor.id))) return;
    const same = prev?.quizId === quizId;
    this.testLocks.set(actor.id, {
      quizId,
      at: same ? prev.at : Date.now(),
      started: started || (same && prev.started),
    });
  }

  /** Test sahifasidan chiqdi: boshlanmagan bo'lsa qulf ochiladi, boshlangan bo'lsa topshirilguncha qoladi. */
  unlockTest(actor: Actor): void {
    if (!this.testLocks.get(actor.id)?.started) this.testLocks.delete(actor.id);
  }

  async inTest(userId: string): Promise<boolean> {
    const lock = this.testLocks.get(userId);
    if (!lock) return false;
    const expired = Date.now() - lock.at > TEST_LOCK_MS;
    // Qayta yechish mumkin — qulf qo'yilganidan keyingi topshirish hisoblanadi.
    const submitted =
      !expired &&
      (await this.prisma.quizSubmission.count({
        where: { quizId: lock.quizId, userId, status: 'SUBMITTED', submittedAt: { gte: new Date(lock.at) } },
      })) > 0;
    if (expired || submitted) {
      this.testLocks.delete(userId);
      return false;
    }
    return true;
  }

  /** Hali topshirilmagan guruh testlarining savol matnlari. */
  private async openQuizPrompts(userId: string): Promise<string[]> {
    const groupId = await this.access.activeGroupId(userId);
    if (!groupId) return [];
    const rows = await this.prisma.quizQuestion.findMany({
      where: {
        type: 'SINGLE_CHOICE',
        quiz: {
          isPublished: true,
          groups: { some: { groupId } },
          submissions: { none: { userId, status: 'SUBMITTED' } },
        },
      },
      select: { textUz: true },
    });
    return rows.map((r) => r.textUz);
  }

  /* ---------------- kontekst ---------------- */

  /** Mavzu sahifasidan yozilgan bo'lsa: mavzular ro'yxati + joriy mavzu matni. */
  private async lessonContext(actor: Actor, lessonId: string): Promise<string | null> {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        orderIndex: true,
        titleUz: true,
        objectiveUz: true,
        equipmentUz: true,
        theoryUz: true,
        procedureUz: true,
        isPublished: true,
        archivedAt: true,
        materials: {
          where: { contentText: { not: null } },
          orderBy: { createdAt: 'asc' },
          select: { fileName: true, contentText: true },
        },
      },
    });
    if (!lesson || lesson.archivedAt || !(await this.access.canView(lesson, actor))) return null;
    if (!(await this.access.isLessonOpenFor(actor, lesson))) return null;
    const student = isStudent(actor);
    const lessons = await this.prisma.lesson.findMany({
      where: student ? STUDENT_LESSON_WHERE : { archivedAt: null },
      orderBy: { orderIndex: 'asc' },
      select: { orderIndex: true, titleUz: true },
    });

    const tasks = await this.lessonTasks(actor, lesson.id);

    const procedure = Array.isArray(lesson.procedureUz)
      ? lesson.procedureUz.filter((p): p is string => typeof p === 'string')
      : [];
    let materials = '';
    for (const m of lesson.materials) {
      const left = MATERIAL_CHARS - materials.length;
      if (left <= 200) break;
      materials += `\n\n### Fayl: ${m.fileName}\n${clip(m.contentText!.trim(), left)}`;
    }
    const parts = [
      `Ekologiya fani mavzulari:\n${lessons.map((l) => `${l.orderIndex + 1}. ${l.titleUz}`).join('\n')}`,
      `Talaba hozir ${lesson.orderIndex + 1}-mavzu sahifasida: «${lesson.titleUz}». Javoblaringni shu mavzu matniga tayan.`,
      lesson.objectiveUz ? `Maqsad: ${plainText(lesson.objectiveUz)}` : '',
      lesson.equipmentUz ? `Kerakli jihozlar: ${plainText(lesson.equipmentUz)}` : '',
      lesson.theoryUz ? `Nazariy qism:\n${clip(plainText(lesson.theoryUz), THEORY_CHARS)}` : '',
      procedure.length ? `Amaliy topshiriqlar:\n${procedure.map((p, i) => `${i + 1}) ${plainText(p)}`).join('\n')}` : '',
      tasks,
      materials ? `Dars fayllari matni:${materials}` : '',
    ];
    return parts.filter(Boolean).join('\n\n');
  }

  /**
   * Mavzu topshiriqlari (shartlari) — AI talabaga yo'l-yo'riq bera olishi uchun.
   * Talabaga: mavzu darajasidagi va o'z guruhining topshiriqlari; ustozga: hammasi.
   */
  private async lessonTasks(actor: Actor, lessonId: string): Promise<string> {
    let where: Prisma.AssignmentWhereInput = { lessonId, kind: 'TASK' };
    if (isStudent(actor)) {
      const groupId = await this.access.activeGroupId(actor.id);
      where = { ...where, OR: [{ groupId: null }, ...(groupId ? [{ groupId }] : [])] };
    }
    const rows = await this.prisma.assignment.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { titleUz: true, descriptionUz: true },
    });
    let out = '';
    for (const [i, t] of rows.entries()) {
      const left = TASK_CHARS - out.length;
      if (left <= 200) break;
      const body = t.descriptionUz ? plainText(t.descriptionUz) : '';
      out += `\n${i + 1}) ${t.titleUz}${body ? `\n${clip(body, Math.min(left, 2500))}` : ''}`;
    }
    return out
      ? `Mavzu topshiriqlari (talaba platformada yozma yoki fayl bilan topshiradi; o'rniga bajarib berma, yo'l-yo'riq ber):${out}`
      : '';
  }

  /** Mavzu tanlanmagan bo'lsa: foydalanuvchiga ko'rinadigan mavzular ro'yxati. */
  private async overviewContext(actor: Actor): Promise<string> {
    const student = isStudent(actor);
    if (student && !(await this.access.studentHasAccess(actor))) {
      return "Talaba hali guruhga biriktirilmagan — mavzular ustoz guruhga qo'shgandan keyin ko'rinadi.";
    }
    const lessons = await this.prisma.lesson.findMany({
      where: student ? STUDENT_LESSON_WHERE : { archivedAt: null },
      orderBy: { orderIndex: 'asc' },
      select: { orderIndex: true, titleUz: true },
    });
    if (lessons.length === 0) return 'Hozircha mavzular yo‘q.';
    return `Ekologiya fani mavzulari:\n${lessons.map((l) => `${l.orderIndex + 1}. ${l.titleUz}`).join('\n')}`;
  }

  private async buildSystem(actor: Actor, lessonId: string | null, question: string, custom: string | null) {
    const base = isStudent(actor) ? STUDENT_RULES : TEACHER_RULES;
    const rules = custom ? `${base}\n\nAdministrator qo'shimcha ko'rsatmasi:\n${custom}` : base;
    const [lessonText, chunks] = await Promise.all([
      lessonId ? this.lessonContext(actor, lessonId) : null,
      question ? this.knowledge.search(question) : [],
    ]);
    const context = lessonText ?? (await this.overviewContext(actor));
    const extra = chunks.length
      ? `Savolga mos mavzu materiallaridan parchalar:\n${chunks.map((c, i) => `[${i + 1}] ${c.source}\n${c.text}`).join('\n\n')}`
      : undefined;
    const system: AiSystem = { rules, context, extra };
    return { system, lessonId: lessonText ? lessonId : null };
  }

  /* ---------------- suhbat ---------------- */

  /**
   * Savolga oqim bilan javob (SSE). Avval cheklovlar: AI ulanganmi, test rejimi,
   * kunlik limit, test savolini nusxa qilib so'rash. Savol darhol, javob yakunda
   * (to'xtatilsa ham, yozilgan qismi) bazaga yoziladi.
   */
  async stream(actor: Actor, input: StreamMessageInput, sink: StreamSink, signal: AbortSignal): Promise<void> {
    const student = isStudent(actor);
    const cfg = await this.ai.ready(student ? ASSISTANT_TEXT.notConfigured : ASSISTANT_TEXT.notConfiguredStaff);
    if (student && (await this.inTest(actor.id))) throw new ForbiddenException(ASSISTANT_TEXT.testLock);
    const limit = this.limitFor(actor);
    if ((await this.usedToday(actor.id)) >= limit) {
      throw new HttpException(
        student ? ASSISTANT_TEXT.limit(limit) : ASSISTANT_TEXT.limitStaff(limit),
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const files = input.fileIds.length ? await this.resolveFiles(actor.id, input.fileIds) : [];
    const content = input.content;
    if (input.conversationId) {
      const owned = await this.prisma.aiConversation.findFirst({
        where: { id: input.conversationId, userId: actor.id, deletedAt: null, kind: 'ASSISTANT' },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException('Suhbat topilmadi');
    }

    const [{ system, lessonId }, prompts, prior] = await Promise.all([
      this.buildSystem(actor, input.lessonId ?? null, content, cfg.systemPrompt),
      student && content ? this.openQuizPrompts(actor.id) : [],
      input.conversationId
        ? this.prisma.aiMessage.findMany({
            where: { conversationId: input.conversationId },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            take: HISTORY_LIMIT,
            select: { role: true, content: true, files: true },
          })
        : [],
    ]);
    const hit = student && content ? testQuestionHit(content, prompts) : null;

    const conversationId =
      input.conversationId ??
      (
        await this.prisma.aiConversation.create({
          data: { userId: actor.id, title: deriveTitle(content || files[0]?.name || '') },
          select: { id: true },
        })
      ).id;
    const userMessage = await this.prisma.aiMessage.create({
      data: {
        conversationId,
        role: 'USER',
        content,
        lessonId,
        files: files.length ? (files as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
      },
      select: { id: true, createdAt: true },
    });
    sink.meta({ conversationId, userMessageId: userMessage.id });

    let answer = '';
    let tokens = 0;
    try {
      if (hit) {
        answer = ASSISTANT_TEXT.testHit;
        sink.delta(answer);
        sink.done();
        return;
      }

      // Oldingi xabarlardagi fayllar qayta yuborilmaydi (narx) — faqat izoh.
      const note = (f: Prisma.JsonValue) => {
        const n = Array.isArray(f) ? f.length : 0;
        return n ? `\n[foydalanuvchi ${n} ta rasm/fayl biriktirgan]` : '';
      };
      const turns: AiTurn[] = buildHistory([
        ...prior.reverse().map((r) => ({
          role: r.role === 'USER' ? ('user' as const) : ('assistant' as const),
          content: (r.content || '…') + note(r.files),
        })),
        { role: 'user', content: content || ASSISTANT_TEXT.onlyFiles },
      ]);
      const last = turns[turns.length - 1]!;
      if (files.length && this.attachments) {
        const read = await Promise.all(files.map((f) => this.attachments!.read(actor.id, f)));
        last.attachments = read.filter((a): a is AiAttachment => !!a);
      }

      const res = await this.ai.stream(
        cfg,
        system,
        turns,
        (text) => {
          answer += text;
          sink.delta(text);
        },
        signal,
      );
      tokens = res.tokens;
      if (signal.aborted) return;
      if (res.refused && !answer.trim()) {
        answer = ASSISTANT_TEXT.refusal;
        sink.delta(answer);
      } else if (!answer.trim()) {
        answer = ASSISTANT_TEXT.failed;
        sink.delta(answer);
      }
      sink.done();
    } catch (err) {
      if (signal.aborted) return;
      if (!(err instanceof AiUnavailableError)) this.logger.error({ err }, 'Yordamchi xatosi');
      sink.error(err instanceof AiUnavailableError ? err.message : ASSISTANT_TEXT.failed);
    } finally {
      const now = new Date(Math.max(Date.now(), userMessage.createdAt.getTime() + 1));
      await this.prisma.$transaction([
        ...(answer
          ? [
              this.prisma.aiMessage.create({
                data: { conversationId, role: 'ASSISTANT', content: answer, tokens, lessonId, createdAt: now },
              }),
            ]
          : []),
        this.prisma.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: now } }),
      ]);
    }
  }

  private async resolveFiles(userId: string, ids: string[]): Promise<AiFileDto[]> {
    if (!this.attachments) throw new HttpException('Fayl biriktirish hozircha ishlamaydi', HttpStatus.BAD_REQUEST);
    const files = await this.attachments.resolveOwned(userId, ids);
    const aiReadable = (m: string) => m.startsWith('image/') || m === 'application/pdf';
    if (files.some((f) => !aiReadable(f.mime))) {
      throw new HttpException(ASSISTANT_TEXT.aiFileKinds, HttpStatus.BAD_REQUEST);
    }
    return files;
  }

  /** Ustoz uchun: talaba savoliga javob qoralamasi (oqimsiz). */
  async draftReply(
    question: string,
    lessonId: string | null,
    teacher: Actor,
    student: { id: string; files: AiFileDto[] },
  ): Promise<string> {
    const cfg = await this.ai.ready(ASSISTANT_TEXT.notConfiguredStaff);
    const { system } = await this.buildSystem(teacher, lessonId, question, cfg.systemPrompt);
    // Javob talabaga boradi — talaba qoidalari (test javobi yo'q, tayyor topshiriq yo'q) amal qiladi.
    system.rules = `${STUDENT_RULES}${DRAFT_SUFFIX}`;
    const turn: AiTurn = { role: 'user', content: `Talabaning savoli:\n${question || '(faqat rasm/fayl yuborilgan)'}` };
    if (student.files.length && this.attachments) {
      const read = await Promise.all(student.files.map((f) => this.attachments!.read(student.id, f)));
      turn.attachments = read.filter((a): a is AiAttachment => !!a);
    }
    const res = await this.ai.complete(cfg, system, [turn]);
    return res.refused ? '' : res.text.trim();
  }
}
