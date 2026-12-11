import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infra/prisma.service';
import { StorageService } from '../src/infra/storage.service';
import { configureApp } from '../src/main';
import { AiUnavailableError } from '../src/modules/chatbot/ai-unavailable';
import { ASSISTANT_TEXT } from '../src/modules/chatbot/assistant-rules';
import { KnowledgeService } from '../src/modules/chatbot/knowledge.service';
import {
  AI_PROVIDERS,
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiProvider,
  type AiSystem,
} from '../src/modules/chatbot/providers/ai-provider';
import { FakeStorage, type Http, createLessonRow, createUser, loginAdmin } from './app';

/** Tarmoqsiz soxta provayder: so'rovlarni yozib oladi, javobni test belgilaydi. */
class FakeAi implements AiProvider {
  calls: AiCompletionRequest[] = [];
  async verifyKey() {
    return 'ok' as const;
  }
  reply: (req: AiCompletionRequest) => Promise<AiCompletionResult> = async (req) => ({
    text: `Javob #${this.calls.length}: ${req.history[req.history.length - 1]!.content}`,
    tokens: 42,
  });
  complete(req: AiCompletionRequest) {
    this.calls.push(req);
    return this.reply(req);
  }
  async stream(req: AiCompletionRequest, onDelta: (t: string) => void) {
    this.calls.push(req);
    const res = await this.reply(req);
    // Ikki bo'lakda — mijoz matnni yig'ib olishi tekshiriladi.
    const mid = Math.ceil(res.text.length / 2);
    if (res.text) {
      onDelta(res.text.slice(0, mid));
      onDelta(res.text.slice(mid));
    }
    return res;
  }
}

type Ev = { t: string; text?: string; message?: string; conversationId?: string; userMessageId?: string };

/** SSE javobini hodisalar ro'yxatiga aylantiradi. */
function parseSse(raw: string): Ev[] {
  return raw
    .split('\n\n')
    .map((b) => b.trim())
    .filter((b) => b.startsWith('data: '))
    .map((b) => JSON.parse(b.slice(6)) as Ev);
}
const textOf = (evs: Ev[]) => evs.filter((e) => e.t === 'delta').map((e) => e.text).join('');

const sys = (req: AiCompletionRequest) => req.system as AiSystem;

describe('chatbot', () => {
  const anthropic = new FakeAi();
  const gemini = new FakeAi();
  let app: NestExpressApplication;
  let http: Http;
  let prisma: PrismaClient;
  let admin: string;
  let teacher: Awaited<ReturnType<typeof createUser>>;
  let student: Awaited<ReturnType<typeof createUser>>;
  let other: Awaited<ReturnType<typeof createUser>>;
  let groupId: string;

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const setKey = (aiApiKey: string) =>
    http.patch('/api/v1/settings/ai').set(as(admin)).send({ aiApiKey }).expect(200);

  /** Oqimli savol: SSE bo'lsa hodisalar, aks holda oddiy HTTP javobi. */
  const ask = async (token: string, body: Record<string, unknown>, status = 200) => {
    const res = await http
      .post('/api/v1/chatbot/stream')
      .set(as(token))
      .send(body)
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (data += c));
        r.on('end', () => cb(null, data));
      })
      .expect(status);
    const raw = res.body as string;
    return {
      res,
      events: res.headers['content-type']?.startsWith('text/event-stream') ? parseSse(raw) : [],
      problem: res.headers['content-type']?.includes('json') ? (JSON.parse(raw) as { title: string; status: number }) : null,
    };
  };

  beforeAll(async () => {
    // Kalit faqat DB orqali beriladi — env'dagi haqiqiy kalit testga ta'sir qilmasin.
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.AI_SYSTEM_PROMPT;

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StorageService)
      .useClass(FakeStorage)
      .overrideProvider(AI_PROVIDERS)
      .useValue({ anthropic, gemini })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);

    await prisma.platformSetting.deleteMany({ where: { key: { startsWith: 'AI_' } } });
    admin = (await loginAdmin(http)).token;
    teacher = await createUser(http, admin, 'TEACHER');
    student = await createUser(http, teacher.token, 'STUDENT');
    other = await createUser(http, teacher.token, 'STUDENT');
    groupId = (
      await prisma.group.create({
        data: { nameUz: 'AI guruhi', teacherId: teacher.id, members: { create: { studentId: student.id } } },
      })
    ).id;
  });
  afterAll(async () => {
    await prisma.platformSetting.deleteMany({ where: { key: { startsWith: 'AI_' } } });
    await app.close();
  });
  beforeEach(() => {
    anthropic.calls = [];
    gemini.calls = [];
    anthropic.reply = async (req) => ({
      text: `Javob #${anthropic.calls.length}: ${req.history[req.history.length - 1]!.content}`,
      tokens: 42,
    });
  });

  it("kalit yo'q — 503 o'zbekcha sarlavha bilan, hech narsa yozilmaydi", async () => {
    const st = await http.get('/api/v1/chatbot/status').set(as(student.token)).expect(200);
    expect(st.body.data).toMatchObject({ enabled: false, inTest: false, limit: 30, remaining: 30 });

    const { problem } = await ask(student.token, { content: 'Suv resurslarini qanday tejash mumkin?' }, 503);
    expect(problem).toMatchObject({ status: 503, title: ASSISTANT_TEXT.notConfigured });
    const staff = await ask(teacher.token, { content: 'Dars rejasi' }, 503);
    expect(staff.problem?.title).toBe(ASSISTANT_TEXT.notConfiguredStaff);
    expect(anthropic.calls).toHaveLength(0);
    expect(await prisma.aiConversation.count({ where: { userId: student.id } })).toBe(0);
  });

  it("tarix CRUD; o'chirish yumshoq; begona suhbat — 404", async () => {
    const created = await http.post('/api/v1/chatbot/conversations').set(as(student.token)).send({}).expect(201);
    expect(created.body.data).toMatchObject({ title: 'Yangi suhbat', messageCount: 0 });
    const id = created.body.data.id as string;

    await http.get(`/api/v1/chatbot/conversations/${id}`).set(as(other.token)).expect(404);
    await http.delete(`/api/v1/chatbot/conversations/${id}`).set(as(other.token)).expect(404);

    await http.delete(`/api/v1/chatbot/conversations/${id}`).set(as(student.token)).expect(204);
    await http.get(`/api/v1/chatbot/conversations/${id}`).set(as(student.token)).expect(404);
    await http.delete(`/api/v1/chatbot/conversations/${id}`).set(as(student.token)).expect(404);
    expect((await prisma.aiConversation.findUnique({ where: { id } }))?.deletedAt).toBeInstanceOf(Date);
    const list = await http.get('/api/v1/chatbot/conversations?perPage=50').set(as(student.token)).expect(200);
    expect(list.body.data.map((c: { id: string }) => c.id)).not.toContain(id);
  });

  it('validatsiya', async () => {
    await ask(student.token, { content: '   ' }, 422);
    await ask(student.token, { content: 'x'.repeat(4001) }, 422);
    await ask(student.token, { content: 'Salom', conversationId: 'not-a-uuid' }, 422);
    await http.get('/api/v1/chatbot/conversations/not-a-uuid').set(as(student.token)).expect(400);
    await http.post('/api/v1/chatbot/test-lock').set(as(student.token)).send({}).expect(422);
  });

  it('oqim: yangi suhbat, tarix, qoidalar va mavzu materiallaridan parcha', async () => {
    const lesson = await createLessonRow(prisma, { titleUz: 'Ekologiya asoslari' });
    await prisma.lessonMaterial.create({
      data: {
        lessonId: lesson.id,
        fileName: 'suv.docx',
        storageKey: `materials/${lesson.id}/suv.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: 100,
        contentText: 'Suv resurslarini tejash uchun tomchilatib sug‘orish usuli qo‘llaniladi. Suvni qayta ishlash ham muhim.',
      },
    });
    app.get(KnowledgeService).invalidate();
    await setKey('sk-ant-test-key-0123456789');

    const first = await ask(student.token, { content: 'Suv resurslarini qanday tejash mumkin?' });
    expect(first.res.headers['cache-control']).toContain('no-transform');
    expect(first.res.headers['x-accel-buffering']).toBe('no');
    const meta = first.events[0]!;
    expect(meta.t).toBe('meta');
    expect(first.events.filter((e) => e.t === 'delta')).toHaveLength(2);
    expect(first.events[first.events.length - 1]).toEqual({ t: 'done' });
    expect(textOf(first.events)).toBe('Javob #1: Suv resurslarini qanday tejash mumkin?');

    const conv = await http.get(`/api/v1/chatbot/conversations/${meta.conversationId}`).set(as(student.token)).expect(200);
    expect(conv.body.data).toMatchObject({ title: 'Suv resurslarini qanday tejash mumkin?', messageCount: 2 });
    expect(conv.body.data.messages.map((m: { role: string }) => m.role)).toEqual(['USER', 'ASSISTANT']);
    expect(conv.body.data.messages[0]).toMatchObject({ id: meta.userMessageId, files: [] });

    const call = anthropic.calls[0]!;
    expect(call).toMatchObject({ apiKey: 'sk-ant-test-key-0123456789', model: 'claude-haiku-5-5', effort: 'low' });
    expect(call.maxTokens).toBeGreaterThanOrEqual(2000);
    expect(sys(call).rules).toContain('PedResearch Lab');
    expect(sys(call).rules).toContain("Platformadan foydalanish qo'llanmasi");
    // Guruhdagi talaba — barcha nashr etilgan mavzular ro'yxati.
    expect(sys(call).context).toContain('Ekologiya fani mavzulari');
    expect(sys(call).context).toContain(`${lesson.orderIndex + 1}. Ekologiya asoslari`);
    expect(sys(call).extra).toContain(`${lesson.orderIndex + 1}-mavzu: Ekologiya asoslari > fayl: suv.docx`);
    expect(call.history).toEqual([{ role: 'user', content: 'Suv resurslarini qanday tejash mumkin?' }]);

    const second = await ask(student.token, { content: 'Yana batafsilroq?', conversationId: meta.conversationId });
    expect(second.events[0]).toMatchObject({ t: 'meta', conversationId: meta.conversationId });
    expect(anthropic.calls[1]!.history.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);

    const dock = await http.get('/api/v1/chatbot/dock').set(as(student.token)).expect(200);
    expect(dock.body.data.conversationId).toBe(meta.conversationId);
    expect(dock.body.data.messages).toHaveLength(4);
    const saved = await prisma.aiMessage.findFirst({
      where: { conversationId: meta.conversationId, role: 'ASSISTANT' },
      orderBy: { createdAt: 'desc' },
    });
    expect(saved?.tokens).toBe(42);

    // Begona suhbatga yozib bo'lmaydi.
    await ask(other.token, { content: 'Salom', conversationId: meta.conversationId }, 404);
  });

  it('mavzu sahifasidan: mavzular ro‘yxati va joriy mavzu matni kontekstda; ko‘rinmaydigan mavzu — umumiy ro‘yxat', async () => {
    await setKey('sk-ant-test-key-0123456789');
    const open = await createLessonRow(prisma, {
      titleUz: 'Atmosfera tarkibi',
      objectiveUz: 'Atmosfera qatlamlarini bilish',
      theoryUz: '<p>Atmosfera <b>azot</b> va kisloroddan iborat.</p>',
      procedureUz: ['Havo namunasini kuzating'],
    });
    const hidden = await createLessonRow(prisma, { titleUz: 'Yashirin dars', isPublished: false });
    const otherGroup = await prisma.group.create({ data: { nameUz: 'Boshqa guruh', teacherId: teacher.id } });
    await prisma.assignment.createMany({
      data: [
        { lessonId: open.id, groupId: null, createdById: teacher.id, titleUz: 'Havo sifati jadvali', descriptionUz: '**Jadvalni** to‘ldiring.' },
        { lessonId: open.id, groupId, createdById: teacher.id, titleUz: 'Guruh topshirig‘i' },
        { lessonId: open.id, groupId: otherGroup.id, createdById: teacher.id, titleUz: 'Begona guruh topshirig‘i' },
      ],
    });

    await ask(student.token, { content: 'Atmosfera nimadan iborat?', lessonId: open.id });
    const ctx = sys(anthropic.calls[0]!).context;
    expect(ctx).toContain('Ekologiya fani mavzulari');
    expect(ctx).toContain(`${open.orderIndex + 1}-mavzu sahifasida: «Atmosfera tarkibi»`);
    expect(ctx).toContain('Atmosfera azot va kisloroddan iborat.');
    expect(ctx).toContain('1) Havo namunasini kuzating');
    expect(ctx).toContain('Mavzu topshiriqlari');
    expect(ctx).toContain('Havo sifati jadvali');
    expect(ctx).toContain('Guruh topshirig‘i');
    expect(ctx).not.toContain('Begona guruh topshirig‘i');
    expect(ctx).not.toContain('Yashirin dars');
    const msg = await prisma.aiMessage.findFirst({ where: { content: 'Atmosfera nimadan iborat?' } });
    expect(msg?.lessonId).toBe(open.id);

    await ask(student.token, { content: 'Bu dars haqida?', lessonId: hidden.id });
    const ctx2 = sys(anthropic.calls[1]!).context;
    expect(ctx2).toContain('Ekologiya fani mavzulari');
    expect(ctx2).toContain(`${open.orderIndex + 1}. Atmosfera tarkibi`);
    expect(ctx2).not.toContain('Yashirin dars');

    // Boshqa guruhsiz talaba bu darsni ko'ra olmaydi.
    await ask(other.token, { content: 'Atmosfera?', lessonId: open.id });
    expect(sys(anthropic.calls[2]!).context).not.toContain('Atmosfera tarkibi');
  });

  it("kunlik limit: tugasa 429, o'chirilgan suhbatlar ham hisoblanadi; ustozga 100", async () => {
    await setKey('sk-ant-test-key-0123456789');
    const conv = await prisma.aiConversation.create({
      data: { userId: other.id, title: 'eski', deletedAt: new Date() },
    });
    await prisma.aiMessage.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({ conversationId: conv.id, role: 'USER' as const, content: `q${i}` })),
    });
    const st = await http.get('/api/v1/chatbot/status').set(as(other.token)).expect(200);
    expect(st.body.data).toMatchObject({ enabled: true, remaining: 0, limit: 30 });
    const { problem } = await ask(other.token, { content: 'Yana savol' }, 429);
    expect(problem?.title).toBe(ASSISTANT_TEXT.limit(30));
    expect(anthropic.calls).toHaveLength(0);

    const tst = await http.get('/api/v1/chatbot/status').set(as(teacher.token)).expect(200);
    expect(tst.body.data).toMatchObject({ limit: 100, inTest: false });
    await ask(teacher.token, { content: 'Ekologiya bo‘yicha test savollari tuzib bering' });
    expect(sys(anthropic.calls[0]!).rules).toContain("o'qituvchining AI yordamchisisan");
  });

  it('test rejimi: qulf, nusxa ko‘chirilgan test savoli, topshirgach ochiladi', async () => {
    await setKey('sk-ant-test-key-0123456789');
    const quiz = await prisma.quiz.create({
      data: {
        titleUz: 'Ekotizim testi',
        isPublished: true,
        groups: { create: { groupId } },
        questions: {
          create: {
            orderIndex: 1,
            type: 'SINGLE_CHOICE',
            textUz: 'Ekotizimdagi birlamchi produtsentlar qaysi organizmlar hisoblanadi?',
            options: [],
          },
        },
      },
    });
    const foreign = await prisma.quiz.create({ data: { titleUz: 'Boshqa', isPublished: true } });

    // Nusxa ko'chirib so'rash — AI chaqirilmaydi.
    const hit = await ask(student.token, {
      content: 'ekotizimdagi birlamchi produtsentlar qaysi organizmlar hisoblanadi? javobini ayting',
    });
    expect(textOf(hit.events)).toBe(ASSISTANT_TEXT.testHit);
    expect(anthropic.calls).toHaveLength(0);

    // Guruhga berilmagan test qulflamaydi.
    await http.post('/api/v1/chatbot/test-lock').set(as(student.token)).send({ quizId: foreign.id }).expect(204);
    expect((await http.get('/api/v1/chatbot/status').set(as(student.token))).body.data.inTest).toBe(false);

    // Sahifa ochildi, boshlanmadi — chiqib ketsa qulf ochiladi.
    await http.post('/api/v1/chatbot/test-lock').set(as(student.token)).send({ quizId: quiz.id }).expect(204);
    expect((await http.get('/api/v1/chatbot/status').set(as(student.token))).body.data.inTest).toBe(true);
    await http.delete('/api/v1/chatbot/test-lock').set(as(student.token)).expect(204);
    expect((await http.get('/api/v1/chatbot/status').set(as(student.token))).body.data.inTest).toBe(false);

    // Boshlandi — chiqib ketsa ham qulf qoladi, AI 403.
    await http.post('/api/v1/chatbot/test-lock').set(as(student.token)).send({ quizId: quiz.id, started: true }).expect(204);
    await http.delete('/api/v1/chatbot/test-lock').set(as(student.token)).expect(204);
    const locked = await ask(student.token, { content: 'Fotosintez nima?' }, 403);
    expect(locked.problem?.title).toBe(ASSISTANT_TEXT.testLock);

    // Topshirdi — qulf ochiladi va savol endi "ochiq test" hisoblanmaydi.
    await prisma.quizSubmission.create({
      data: { quizId: quiz.id, userId: student.id, status: 'SUBMITTED', submittedAt: new Date(Date.now() + 1000) },
    });
    expect((await http.get('/api/v1/chatbot/status').set(as(student.token))).body.data.inTest).toBe(false);
    await ask(student.token, { content: 'Ekotizimdagi birlamchi produtsentlar qaysi organizmlar hisoblanadi?' });
    expect(anthropic.calls).toHaveLength(1);

    // Ustoz uchun qulf yo'q.
    await http.post('/api/v1/chatbot/test-lock').set(as(teacher.token)).send({ quizId: quiz.id, started: true }).expect(204);
    expect((await http.get('/api/v1/chatbot/status').set(as(teacher.token))).body.data.inTest).toBe(false);
  });

  it('provayder xatosi — error hodisasi; rad etish — tayyor matn', async () => {
    await setKey('sk-ant-test-key-0123456789');
    anthropic.reply = async () => {
      throw new AiUnavailableError('AI hozir band. Bir daqiqadan so‘ng qayta urinib ko‘ring.');
    };
    const failed = await ask(student.token, { content: 'Havo ifloslanishi sabablari?' });
    expect(failed.events.map((e) => e.t)).toEqual(['meta', 'error']);
    expect(failed.events[1]!.message).toContain('band');
    const convId = failed.events[0]!.conversationId!;
    expect(await prisma.aiMessage.count({ where: { conversationId: convId, role: 'ASSISTANT' } })).toBe(0);

    anthropic.reply = async () => ({ text: '', tokens: 5, refused: true });
    const refused = await ask(student.token, { content: 'Havo ifloslanishi sabablari?', conversationId: convId });
    expect(textOf(refused.events)).toBe(ASSISTANT_TEXT.refusal);
    // Javobsiz qolgan savol tarixda birlashadi: user/user ketma-ketligi bo'lmaydi.
    expect(anthropic.calls[anthropic.calls.length - 1]!.history).toHaveLength(1);
  });

  it('Gemini kaliti — Gemini provayderi tanlanadi', async () => {
    await setKey('AIzaTestKey0123456789');
    await ask(student.token, { content: 'Daraxt ekishning tabiatga foydasi?' });
    expect(anthropic.calls).toHaveLength(0);
    expect(gemini.calls).toHaveLength(1);
    expect(gemini.calls[0]!.model).toBe('gemini-3.5-flash-lite');
  });
});
