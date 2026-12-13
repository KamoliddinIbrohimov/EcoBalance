import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@prisma/client';

import type { Actor } from '../src/modules/auth/actor';
import { AgentTools, type PendingCall, STUDENT_EMAIL_DOMAIN, type ToolOutcome } from '../src/modules/agent/agent-tools';
import { agentFileKey, htmlToMarkdown } from '../src/modules/agent/agent-documents';
import { CHAT_VISIBLE } from '../src/modules/agent/agent.service';
import { StorageService } from '../src/infra/storage.service';
import { type Http, createApp, createUser, loginAdmin } from './app';

describe('talaba ko‘rinishi va AI agent asboblari', () => {
  let app: NestExpressApplication;
  let http: Http;
  let prisma: PrismaClient;
  let teacher: Awaited<ReturnType<typeof createUser>>;
  let otherTeacher: Awaited<ReturnType<typeof createUser>>;
  let groupId: string;

  /** Asbobni chaqiradi; yozuvchi asbob tasdiq kutsa — ustoz «ha» degandek confirm_pending bilan bajaradi. */
  const call = async (name: string, input: unknown, who: Actor): Promise<ToolOutcome & { pending?: PendingCall[] }> => {
    const tools = app.get(AgentTools);
    const ctx = { pending: [] as PendingCall[], confirmable: [] as PendingCall[] };
    const first = await tools.run(name, input, who, {}, ctx);
    if (!ctx.pending.length) return first;
    const done = await tools.run('confirm_pending', {}, who, {}, { pending: [], confirmable: ctx.pending });
    const action = done.actions?.[0];
    return {
      result: done.result.replace(/^[a-z_]+: /, ''),
      action,
      isError: !action?.ok,
      pending: ctx.pending,
    };
  };

  const as = (token: string) => ({ Authorization: `Bearer ${token}` });
  const preview = (token: string, group: string) => ({ ...as(token), 'X-Student-Preview': group });

  beforeAll(async () => {
    ({ app, http, prisma } = await createApp());
    const admin = (await loginAdmin(http)).token;
    teacher = await createUser(http, admin, 'TEACHER');
    otherTeacher = await createUser(http, admin, 'TEACHER');
    const student = await createUser(http, teacher.token, 'STUDENT');
    const group = await prisma.group.create({
      data: { nameUz: 'Ko‘rish guruhi', teacherId: teacher.id, members: { create: { studentId: student.id } } },
    });
    groupId = group.id;
  });
  afterAll(async () => {
    await app.close();
  });

  it('ustoz o‘z guruhini talaba sifatida ko‘radi — rollar STUDENT', async () => {
    const me = await http.get('/api/v1/auth/me').set(preview(teacher.token, groupId)).expect(200);
    expect(me.body.data.roles).toEqual(['STUDENT']);
    const own = await http.get('/api/v1/auth/me').set(as(teacher.token)).expect(200);
    expect(own.body.data.roles).toContain('TEACHER');
    await http.get('/api/v1/lessons').set(preview(teacher.token, groupId)).expect(200);
  });

  it('ko‘rish rejimida yozib bo‘lmaydi; boshqa ustoz ham ko‘ra oladi; yo‘q guruh — 403', async () => {
    const res = await http
      .post('/api/v1/groups')
      .set(preview(teacher.token, groupId))
      .send({ nameUz: 'Yangi' })
      .expect(403);
    expect(res.body.title).toMatch(/faqat ko/);
    const other = await http.get('/api/v1/auth/me').set(preview(otherTeacher.token, groupId)).expect(200);
    expect(other.body.data.roles).toEqual(['STUDENT']);
    await http.get('/api/v1/auth/me').set(preview(teacher.token, '0190f5c2-0000-7000-8000-000000000000')).expect(403);
    await http.get('/api/v1/auth/me').set(preview(teacher.token, 'not-a-uuid')).expect(403);
  });

  it('agent: guruh va talabalar yaratadi, parol modelga berilmaydi', async () => {
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };

    const g = await call('create_group', { name: 'Agent guruhi' }, actor);
    expect(g.isError).toBeFalsy();
    const newGroupId = JSON.parse(g.result).groupId as string;

    const s = await call('create_students',
      { groupId: newGroupId, students: [{ firstName: 'Aziz', lastName: 'Karimov' }, { firstName: 'Дилноза', lastName: 'Раҳимова' }] },
      actor,
    );
    expect(JSON.parse(s.result)).toEqual({ created: 2, failed: [] });
    expect(s.result).not.toMatch(/password|parol/i);
    const creds = s.action!.credentials!;
    expect(creds).toHaveLength(2);
    expect(creds[0]!.login).toMatch(new RegExp(`^karimov\\.aziz.*@${STUDENT_EMAIL_DOMAIN.replace('.', '\\.')}$`));
    expect(creds[1]!.login).toMatch(/^rahimova\.dilnoza/);
    expect(creds[0]!.password).toMatch(/^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).{10,}$/);
    expect(await prisma.groupMember.count({ where: { groupId: newGroupId } })).toBe(2);

    // boshqa ustoz ham shu guruhga talaba qo'sha oladi; noto'g'ri kirish — xato
    const other: Actor = { id: otherTeacher.id, email: otherTeacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const added = await call('create_students', { groupId: newGroupId, students: [{ firstName: 'Ali', lastName: 'Valiyev' }] }, other);
    expect(added.isError).toBeFalsy();
    expect(JSON.parse(added.result)).toEqual({ created: 1, failed: [] });
    expect(await prisma.groupMember.count({ where: { groupId: newGroupId } })).toBe(3);
    const missing = await call('create_students', { groupId: '0190f5c2-0000-7000-8000-000000000000', students: [{ firstName: 'Ali', lastName: 'Valiyev' }] }, other);
    expect(missing.isError).toBe(true);
    const bad = await call('create_lesson', { titleUz: '' }, actor);
    expect(bad.isError).toBe(true);
    expect((await call('nope', {}, actor)).isError).toBe(true);
  });

  it('agent: bor talabalarni guruhga biriktiradi va ko‘chiradi', async () => {
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const g1 = JSON.parse((await call('create_group', { name: 'Biriktirish A' }, actor)).result).groupId as string;
    const g2 = JSON.parse((await call('create_group', { name: 'Biriktirish B' }, actor)).result).groupId as string;
    const made = await call('create_students', { groupId: g1, students: [{ firstName: 'Bobur', lastName: 'Sobirov' }, { firstName: 'Lola', lastName: 'Tursunova' }] }, actor);
    const [bobur, lola] = made.action!.credentials!;

    const all = JSON.parse((await call('list_students', {}, actor)).result) as Array<{ login: string; group: string | null }>;
    expect(all.find((x) => x.login === bobur!.login)?.group).toBe('Biriktirish A');

    const r = await call('assign_students', { groupId: g2, students: [bobur!.login, 'Tursunova Lola', 'Yo‘q Odam'] }, actor);
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.result);
    expect(out.moved).toEqual(['Sobirov Bobur', 'Tursunova Lola']);
    expect(out.failed).toHaveLength(1);
    expect(r.action!.summary).toContain('2 tasi boshqa guruhdan ko‘chirildi');
    expect(await prisma.groupMember.count({ where: { groupId: g2 } })).toBe(2);
    expect(await prisma.groupMember.count({ where: { groupId: g1 } })).toBe(0);

    const again = JSON.parse((await call('assign_students', { groupId: g2, students: [lola!.login] }, actor)).result);
    expect(again.already).toEqual(['Tursunova Lola']);
  });

  it('agent: mavzuni o‘qiydi; add_test mavzudagi bitta testga savol qo‘shadi', async () => {
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const q = (text: string) => ({
      text,
      options: [
        { key: 'A', text: 'Birinchi', correct: false },
        { key: 'B', text: 'Ikkinchi', correct: true },
      ],
    });

    const made = await call('create_lesson',
      {
        title: 'Agent mavzusi',
        theory: '### Kirish\nEkotizim — tirik organizmlar va muhit birligi.',
        tasks: [{ title: 'Kuzatish', description: 'Hovlidagi o‘simliklarni kuzating.' }],
        test: { questions: [q('Ekotizim nima?')] },
      },
      actor,
    );
    expect(made.isError).toBeFalsy();
    const lessonId = JSON.parse(made.result).lessonId as string;

    const more = await call('add_test', { lessonId, questions: [q('Biotsenoz nima?'), q('Biotop nima?')] }, actor);
    expect(more.isError).toBeFalsy();
    expect(JSON.parse(more.result)).toMatchObject({ appended: true, total: 3 });
    expect(await prisma.quiz.count({ where: { lessonId } })).toBe(1);

    const read = await call('get_lesson', { lessonId }, actor);
    expect(read.isError).toBeFalsy();
    const lesson = JSON.parse(read.result);
    expect(lesson.theory).toContain('Ekotizim');
    expect(lesson.tasks).toEqual([expect.objectContaining({ title: 'Kuzatish', allGroups: true })]);
    expect(lesson.tests).toHaveLength(1);
    expect(lesson.tests[0].questions.map((x: { text: string }) => x.text)).toEqual(['Ekotizim nima?', 'Biotsenoz nima?', 'Biotop nima?']);
    expect(lesson.tests[0].questions[0].options).toContain('B) Ikkinchi ✓');

    const student: Actor = { id: teacher.id, email: teacher.email, role: 'STUDENT', roles: ['STUDENT'] };
    expect((await call('get_lesson', { lessonId }, student)).isError).toBe(true);
  });

  it('agent chati uzun bo‘lsa oxirgi xabarlar ko‘rinadi (eng yangisi pastda)', async () => {
    const t0 = Date.now() - 3_600_000;
    const total = CHAT_VISIBLE + 5;
    await prisma.aiConversation.create({
      data: {
        userId: otherTeacher.id,
        kind: 'AGENT',
        title: 'Uzun suhbat',
        messages: {
          create: Array.from({ length: total }, (_, i) => ({
            role: i % 2 ? 'ASSISTANT' : 'USER',
            content: `xabar ${i}`,
            createdAt: new Date(t0 + i * 1000),
          })),
        },
      },
    });
    const res = await http.get('/api/v1/agent').set(as(otherTeacher.token)).expect(200);
    const msgs = res.body.data.messages as Array<{ content: string }>;
    expect(msgs).toHaveLength(CHAT_VISIBLE);
    expect(msgs[0]!.content).toBe(`xabar ${total - CHAT_VISIBLE}`);
    expect(msgs.at(-1)!.content).toBe(`xabar ${total - 1}`);
  });

  it('agent: hujjatning asl fayli saqlanadi (chatda ochish uchun); statistika asboblari o‘qiydi', async () => {
    const up = await http
      .post('/api/v1/agent/files')
      .set(as(teacher.token))
      .attach('file', Buffer.from('Salom dunyo', 'utf8'), 'izoh.txt')
      .expect(201);
    expect(up.body.data).toMatchObject({ kind: 'document', text: 'Salom dunyo', size: 11, mime: 'text/plain; charset=utf-8' });
    const stored = await app.get(StorageService).get(agentFileKey(teacher.id, up.body.data.fileId));
    expect(stored.toString('utf8')).toBe('Salom dunyo');

    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const st = await call('student_stats', { groupId }, actor);
    expect(st.isError).toBeFalsy();
    expect(JSON.parse(st.result)).toMatchObject({ group: { students: 1 }, students: [expect.objectContaining({ progress: 0 })] });
    expect(st.action?.href).toBe(`/stats/groups/${groupId}`);
    const all = await call('student_stats', {}, actor);
    expect(JSON.parse(all.result)).toEqual(expect.arrayContaining([expect.objectContaining({ groupId, students: 1 })]));
    const act = await call('recent_activity', { groupId }, actor);
    expect(JSON.parse(act.result)).toMatchObject({ onlineNow: expect.any(Array), events: expect.any(Array) });
  });

  it('agent: yozuvchi asboblar ustoz tasdig‘isiz bajarilmaydi; tasdiq bir marta ishlaydi', async () => {
    const tools = app.get(AgentTools);
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const ctx = { pending: [] as PendingCall[], confirmable: [] as PendingCall[] };
    const before = await prisma.group.count();
    const r = await tools.run('create_group', { name: 'Tasdiq guruhi' }, actor, {}, ctx);
    expect(JSON.parse(r.result).status).toBe('tasdiq kutilmoqda');
    expect(r.action).toBeUndefined();
    expect(ctx.pending).toHaveLength(1);
    expect(ctx.pending[0]!.preview).toContain('Tasdiq guruhi');
    expect(await prisma.group.count()).toBe(before);

    // test savollari kartochkada to'liq ko'rinadi (to'g'ri javob belgisi bilan)
    const lesson = await prisma.lesson.findFirstOrThrow({ where: { archivedAt: null }, select: { id: true } });
    await tools.run(
      'add_test',
      { lessonId: lesson.id, questions: [{ text: 'Savol?', options: [{ key: 'A', text: 'Ha', correct: true }, { key: 'B', text: 'Yo‘q', correct: false }] }] },
      actor,
      {},
      ctx,
    );
    expect(ctx.pending[1]!.details![0]).toMatch(/Savol\?\n {3}A\) Ha {2}✓/);

    // rad etilsa (confirm_pending chaqirilmasa) — hech narsa yozilmaydi; tasdiqlansa — bajariladi
    const confirm = { pending: [] as PendingCall[], confirmable: [ctx.pending[0]!] };
    const done = await tools.run('confirm_pending', {}, actor, {}, confirm);
    expect(done.actions?.[0]?.ok).toBe(true);
    expect(await prisma.group.count()).toBe(before + 1);
    const again = await tools.run('confirm_pending', {}, actor, {}, confirm);
    expect(again.actions).toBeUndefined();
    expect(await prisma.group.count()).toBe(before + 1);

    // boshqa foydalanuvchining rasmi (yoki yo'q rasm) darsga qo'yilmaydi
    const img = await call('add_lesson_image', { lessonId: lesson.id, imageId: '0190f5c2-0000-7000-8000-000000000001', position: 'cover' }, actor);
    expect(img.isError).toBe(true);
  });

  it('Word HTML → markdown: sarlavha, ro‘yxat, jadval, rasm', () => {
    const md = htmlToMarkdown(
      '<h2>Kirish</h2><p>Matn <strong>muhim</strong> &amp; oddiy</p><ul><li>bir</li><li>ikki</li></ul>' +
        '<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table><p><img src="http://x/a.jpg" /></p>',
    );
    expect(md).toBe(
      '### Kirish\n\nMatn **muhim** & oddiy\n\n- bir\n- ikki\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Rasm](http://x/a.jpg)',
    );
  });
});
