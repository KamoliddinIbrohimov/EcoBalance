import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { PrismaClient } from '@prisma/client';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/infra/prisma.service';
import { StorageService } from '../src/infra/storage.service';
import { configureApp } from '../src/main';
import { ASSISTANT_TEXT, DRAFT_SUFFIX } from '../src/modules/chatbot/assistant-rules';
import {
  AI_PROVIDERS,
  type AiCompletionRequest,
  type AiProvider,
  type AiSystem,
} from '../src/modules/chatbot/providers/ai-provider';
import { FakeStorage, type Http, createUser, loginAdmin } from './app';

class FakeAi implements AiProvider {
  calls: AiCompletionRequest[] = [];
  async verifyKey() {
    return 'ok' as const;
  }
  async complete(req: AiCompletionRequest) {
    this.calls.push(req);
    return { text: 'Qoralama javob', tokens: 3 };
  }
  async stream(req: AiCompletionRequest, onDelta: (t: string) => void) {
    this.calls.push(req);
    onDelta('Rasmda daraxt.');
    return { text: 'Rasmda daraxt.', tokens: 3 };
  }
}

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
const DOCX = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(64, 2)]);

describe('ustozga savol va biriktirmalar', () => {
  const ai = new FakeAi();
  let app: NestExpressApplication;
  let http: Http;
  let prisma: PrismaClient;
  let admin: string;
  let teacher: Awaited<ReturnType<typeof createUser>>;
  let otherTeacher: Awaited<ReturnType<typeof createUser>>;
  let student: Awaited<ReturnType<typeof createUser>>;
  let loner: Awaited<ReturnType<typeof createUser>>;

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const upload = (token: string, buf: Buffer, filename: string, contentType: string) =>
    http.post('/api/v1/chatbot/files').set(as(token)).attach('file', buf, { filename, contentType });

  beforeAll(async () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(StorageService)
      .useClass(FakeStorage)
      .overrideProvider(AI_PROVIDERS)
      .useValue({ anthropic: ai, gemini: ai })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    prisma = app.get(PrismaService);

    admin = (await loginAdmin(http)).token;
    await http.patch('/api/v1/settings/ai').set(as(admin)).send({ aiApiKey: 'sk-ant-test-key-0123456789' }).expect(200);
    teacher = await createUser(http, admin, 'TEACHER');
    otherTeacher = await createUser(http, admin, 'TEACHER');
    student = await createUser(http, teacher.token, 'STUDENT');
    loner = await createUser(http, teacher.token, 'STUDENT');
    await prisma.group.create({
      data: { nameUz: 'Savol guruhi', teacherId: teacher.id, members: { create: { studentId: student.id } } },
    });
  });
  afterAll(async () => {
    await prisma.platformSetting.deleteMany({ where: { key: { startsWith: 'AI_' } } });
    await app.close();
  });

  it('fayl yuklash: tur va mazmun tekshiriladi, 2 MB chegarasi', async () => {
    const ok = await upload(student.token, PNG, 'rasm.png', 'image/png').expect(201);
    expect(ok.body.data).toMatchObject({ name: 'rasm.png', mime: 'image/png', size: PNG.length });
    expect(ok.body.data.url).toContain(`chat/${student.id}/${ok.body.data.id}`);

    await upload(student.token, Buffer.from('MZ\x90\x00 not a png'), 'virus.png', 'image/png').expect(400);
    await upload(student.token, Buffer.from('#!/bin/sh'), 'x.sh', 'application/x-sh').expect(400);
    await upload(student.token, Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]), 'katta.png', 'image/png').expect(400);
    await http.post('/api/v1/chatbot/files').set(as(student.token)).expect(400);
  });

  it('AI ga rasm: base64 bo‘lib boradi; Word — AI uchun emas; begona fayl — 400', async () => {
    const img = (await upload(student.token, PNG, 'daraxt.png', 'image/png').expect(201)).body.data;
    const doc = (await upload(student.token, DOCX, 'ish.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document').expect(201)).body.data;
    const foreign = (await upload(loner.token, PNG, 'b.png', 'image/png').expect(201)).body.data;

    ai.calls = [];
    const res = await http
      .post('/api/v1/chatbot/stream')
      .set(as(student.token))
      .send({ content: '', fileIds: [img.id] })
      .buffer(true)
      .parse((r, cb) => {
        let d = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (d += c));
        r.on('end', () => cb(null, d));
      })
      .expect(200);
    expect(res.body).toContain('Rasmda daraxt.');
    const last = ai.calls[0]!.history[ai.calls[0]!.history.length - 1]!;
    expect(last.content).toBe(ASSISTANT_TEXT.onlyFiles);
    expect(last.attachments).toEqual([{ mime: 'image/png', data: PNG.toString('base64') }]);

    const dock = await http.get('/api/v1/chatbot/dock').set(as(student.token)).expect(200);
    const mine = dock.body.data.messages.find((m: { role: string }) => m.role === 'USER');
    expect(mine.files[0]).toMatchObject({ id: img.id, name: 'daraxt.png', url: expect.stringContaining(img.id) });

    const word = await http.post('/api/v1/chatbot/stream').set(as(student.token)).send({ content: 'Tekshiring', fileIds: [doc.id] }).expect(400);
    expect(word.body.title).toBe(ASSISTANT_TEXT.aiFileKinds);
    await http.post('/api/v1/chatbot/stream').set(as(student.token)).send({ content: 'Bu?', fileIds: [foreign.id] }).expect(400);
  });

  it('savol → ustoz qutisi (✓✓) → javob → talaba ko‘rdi; AI qoralama', async () => {
    // Guruhsiz talaba savol yubora olmaydi; ustoz /questions ga yoza olmaydi.
    await http.post('/api/v1/questions').set(as(loner.token)).send({ body: 'Salom ustoz' }).expect(400);
    await http.post('/api/v1/questions').set(as(teacher.token)).send({ body: 'Salom' }).expect(403);
    await http.get('/api/v1/questions/inbox').set(as(student.token)).expect(403);
    await http.post('/api/v1/questions').set(as(student.token)).send({ body: 'ab' }).expect(422);

    const t = await http.get('/api/v1/questions/teacher').set(as(student.token)).expect(200);
    expect(t.body.data.teacher).toMatchObject({ id: teacher.id, fullName: 'Test TEACHER' });
    expect(typeof t.body.data.teacher.online).toBe('boolean');
    expect(t.body.data.teacher.avatarUrl).toBeNull();
    // profil rasmi yo'q ustozga bosh sahifadagi o'qituvchi surati beriladi
    await prisma.platformSetting.upsert({
      where: { key: 'landing_teachers' },
      update: { value: JSON.stringify([{ id: '0b9a8f1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', name: 'Boshqa Ustoz', photoKey: 'landing/teachers/aaa-1.webp', role: { uz: '', ru: '', en: '' }, bio: { uz: '', ru: '', en: '' } }]) },
      create: { key: 'landing_teachers', value: JSON.stringify([{ id: '0b9a8f1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b', name: 'Boshqa Ustoz', photoKey: 'landing/teachers/aaa-1.webp', role: { uz: '', ru: '', en: '' }, bio: { uz: '', ru: '', en: '' } }]) },
    });
    const withPhoto = await http.get('/api/v1/questions/teacher').set(as(student.token)).expect(200);
    expect(withPhoto.body.data.teacher.avatarUrl).toContain('landing/teachers/aaa-1.webp');
    await prisma.platformSetting.delete({ where: { key: 'landing_teachers' } });

    const img = (await upload(student.token, PNG, 'skrinshot.png', 'image/png').expect(201)).body.data;
    const asked = await http
      .post('/api/v1/questions')
      .set(as(student.token))
      .send({ body: 'Topshiriq yuklanmayapti', fileIds: [img.id] })
      .expect(201);
    expect(asked.body.data).toMatchObject({ body: 'Topshiriq yuklanmayapti', read: false, reply: null });
    expect(asked.body.data.files[0]).toMatchObject({ id: img.id, url: expect.stringContaining(img.id) });
    const qid = asked.body.data.id as string;

    const before = (await http.get('/api/v1/questions/inbox/count').set(as(teacher.token)).expect(200)).body.data;
    expect(before.open).toBe(1);
    expect(before.unread).toBe(1);
    // Boshqa ustoz ham barcha savollarni ko'radi (hisoblagich o'qilgan deb belgilamaydi).
    const otherCount = (await http.get('/api/v1/questions/inbox/count').set(as(otherTeacher.token)).expect(200)).body.data;
    expect(otherCount).toEqual({ open: 1, unread: 1 });

    const inbox = await http.get('/api/v1/questions/inbox').set(as(teacher.token)).expect(200);
    expect(inbox.body.data.open).toBe(1);
    // Ro'yxat ochildi — endi o'qilgan, lekin hali javob kutmoqda.
    expect((await http.get('/api/v1/questions/inbox/count').set(as(teacher.token))).body.data).toEqual({ open: 1, unread: 0 });
    expect(inbox.body.data.items[0]).toMatchObject({
      id: qid,
      student: { id: student.id, group: 'Savol guruhi' },
      files: [expect.objectContaining({ id: img.id })],
    });
    const mine1 = await http.get('/api/v1/questions/mine').set(as(student.token)).expect(200);
    expect(mine1.body.data).toMatchObject({ unread: 0, items: [expect.objectContaining({ id: qid, read: true })] });

    ai.calls = [];
    const draft = await http.post(`/api/v1/questions/${qid}/draft`).set(as(teacher.token)).expect(201);
    expect(draft.body.data.draft).toBe('Qoralama javob');
    expect((ai.calls[0]!.system as AiSystem).rules.endsWith(DRAFT_SUFFIX)).toBe(true);
    expect(ai.calls[0]!.history[0]!.attachments).toHaveLength(1);

    await http.post(`/api/v1/questions/${qid}/reply`).set(as(teacher.token)).send({ reply: '  ' }).expect(422);
    await http.post(`/api/v1/questions/${qid}/reply`).set(as(teacher.token)).send({ reply: 'Faylni qayta yuklang' }).expect(204);
    expect((await http.get('/api/v1/questions/inbox/count').set(as(teacher.token))).body.data.open).toBe(0);
    const answered = await http.get('/api/v1/questions/inbox?status=answered').set(as(teacher.token)).expect(200);
    expect(answered.body.data.items[0]).toMatchObject({ id: qid, reply: 'Faylni qayta yuklang' });

    const mine2 = await http.get('/api/v1/questions/mine').set(as(student.token)).expect(200);
    expect(mine2.body.data.unread).toBe(1);
    expect(mine2.body.data.items[0]).toMatchObject({ reply: 'Faylni qayta yuklang', repliedAt: expect.any(String) });
    await http.post('/api/v1/questions/mine/seen').set(as(student.token)).expect(204);
    expect((await http.get('/api/v1/questions/mine').set(as(student.token))).body.data.unread).toBe(0);

    // Istalgan ustoz hamma savollarni ko'radi.
    const all = await http.get('/api/v1/questions/inbox?status=all').set(as(otherTeacher.token)).expect(200);
    expect(all.body.data.items.map((i: { id: string }) => i.id)).toContain(qid);
  });

  it('ustoz talabaga o‘zi yozadi: talaba chatida chiqadi, ochiq savollar soniga qo‘shilmaydi', async () => {
    await http.post('/api/v1/questions/message').set(as(student.token)).send({ studentId: loner.id, text: 'x' }).expect(403);
    await http.post('/api/v1/questions/message').set(as(teacher.token)).send({ studentId: loner.id, text: '  ' }).expect(422);
    await http.post('/api/v1/questions/message').set(as(teacher.token)).send({ studentId: otherTeacher.id, text: 'Salom' }).expect(404);

    // Guruhsiz (hali yozishmagan) talaba — suhbat sarlavhasi
    const info = await http.get(`/api/v1/questions/student/${loner.id}`).set(as(teacher.token)).expect(200);
    expect(info.body.data).toMatchObject({ id: loner.id, group: null });
    await http.get(`/api/v1/questions/student/${loner.id}`).set(as(student.token)).expect(403);

    const openBefore = (await http.get('/api/v1/questions/inbox/count').set(as(teacher.token))).body.data.open;
    await http.post('/api/v1/questions/message').set(as(teacher.token)).send({ studentId: loner.id, text: 'Ertaga testni ishlang' }).expect(201);
    expect((await http.get('/api/v1/questions/inbox/count').set(as(teacher.token))).body.data.open).toBe(openBefore);

    const mine = (await http.get('/api/v1/questions/mine').set(as(loner.token)).expect(200)).body.data;
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({ body: '', files: [], reply: 'Ertaga testni ishlang', read: true });

    const inbox = (await http.get('/api/v1/questions/inbox?status=all').set(as(teacher.token)).expect(200)).body.data;
    expect(inbox.items.find((i: { student: { id: string } }) => i.student.id === loner.id)).toMatchObject({ body: '', reply: 'Ertaga testni ishlang' });
  });
});
