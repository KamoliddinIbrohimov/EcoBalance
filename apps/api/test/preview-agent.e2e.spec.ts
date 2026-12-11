import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@prisma/client';

import type { Actor } from '../src/modules/auth/actor';
import { AgentTools, STUDENT_EMAIL_DOMAIN } from '../src/modules/agent/agent-tools';
import { htmlToMarkdown } from '../src/modules/agent/agent-documents';
import { type Http, createApp, createUser, loginAdmin } from './app';

describe('talaba ko‘rinishi va AI agent asboblari', () => {
  let app: NestExpressApplication;
  let http: Http;
  let prisma: PrismaClient;
  let teacher: Awaited<ReturnType<typeof createUser>>;
  let otherTeacher: Awaited<ReturnType<typeof createUser>>;
  let groupId: string;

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
    const tools = app.get(AgentTools);
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const client = {};

    const g = await tools.run('create_group', { name: 'Agent guruhi' }, actor, client);
    expect(g.isError).toBeFalsy();
    const newGroupId = JSON.parse(g.result).groupId as string;

    const s = await tools.run(
      'create_students',
      { groupId: newGroupId, students: [{ firstName: 'Aziz', lastName: 'Karimov' }, { firstName: 'Дилноза', lastName: 'Раҳимова' }] },
      actor,
      client,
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
    const added = await tools.run('create_students', { groupId: newGroupId, students: [{ firstName: 'Ali', lastName: 'Valiyev' }] }, other, client);
    expect(added.isError).toBeFalsy();
    expect(JSON.parse(added.result)).toEqual({ created: 1, failed: [] });
    expect(await prisma.groupMember.count({ where: { groupId: newGroupId } })).toBe(3);
    const missing = await tools.run('create_students', { groupId: '0190f5c2-0000-7000-8000-000000000000', students: [{ firstName: 'Ali', lastName: 'Valiyev' }] }, other, client);
    expect(missing.isError).toBe(true);
    const bad = await tools.run('create_lesson', { titleUz: '' }, actor, client);
    expect(bad.isError).toBe(true);
    expect((await tools.run('nope', {}, actor, client)).isError).toBe(true);
  });

  it('agent: mavzuni o‘qiydi; add_test mavzudagi bitta testga savol qo‘shadi', async () => {
    const tools = app.get(AgentTools);
    const actor: Actor = { id: teacher.id, email: teacher.email, role: 'TEACHER', roles: ['TEACHER'] };
    const client = {};
    const q = (text: string) => ({
      text,
      options: [
        { key: 'A', text: 'Birinchi', correct: false },
        { key: 'B', text: 'Ikkinchi', correct: true },
      ],
    });

    const made = await tools.run(
      'create_lesson',
      {
        title: 'Agent mavzusi',
        theory: '### Kirish\nEkotizim — tirik organizmlar va muhit birligi.',
        tasks: [{ title: 'Kuzatish', description: 'Hovlidagi o‘simliklarni kuzating.' }],
        test: { questions: [q('Ekotizim nima?')] },
      },
      actor,
      client,
    );
    expect(made.isError).toBeFalsy();
    const lessonId = JSON.parse(made.result).lessonId as string;

    const more = await tools.run('add_test', { lessonId, questions: [q('Biotsenoz nima?'), q('Biotop nima?')] }, actor, client);
    expect(more.isError).toBeFalsy();
    expect(JSON.parse(more.result)).toMatchObject({ appended: true, total: 3 });
    expect(await prisma.quiz.count({ where: { lessonId } })).toBe(1);

    const read = await tools.run('get_lesson', { lessonId }, actor, client);
    expect(read.isError).toBeFalsy();
    const lesson = JSON.parse(read.result);
    expect(lesson.theory).toContain('Ekotizim');
    expect(lesson.tasks).toEqual([expect.objectContaining({ title: 'Kuzatish', allGroups: true })]);
    expect(lesson.tests).toHaveLength(1);
    expect(lesson.tests[0].questions.map((x: { text: string }) => x.text)).toEqual(['Ekotizim nima?', 'Biotsenoz nima?', 'Biotop nima?']);
    expect(lesson.tests[0].questions[0].options).toContain('B) Ikkinchi ✓');

    const student: Actor = { id: teacher.id, email: teacher.email, role: 'STUDENT', roles: ['STUDENT'] };
    expect((await tools.run('get_lesson', { lessonId }, student, client)).isError).toBe(true);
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
