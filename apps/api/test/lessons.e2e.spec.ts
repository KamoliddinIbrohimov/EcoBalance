import { createRequire } from 'node:module';

import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';

import { StorageService } from '../src/infra/storage.service';
import { type FakeStorage, type Http, createApp, createUser, loginAdmin } from './app';

type User = Awaited<ReturnType<typeof createUser>>;

/** mammoth o'qiy oladigan eng kichik .docx (jszip — mammoth'ning o'z bog'liqligi). */
async function makeDocx(text: string): Promise<Buffer> {
  const JSZip = createRequire(require.resolve('mammoth'))('jszip');
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Mavzular (darslar), bo'limlar va materiallar — kurs tushunchasisiz.
 * Test bazasi fayllar orasida umumiy: mavzular global tartibda (orderIndex
 * noyob), shuning uchun tartib odatda ko'rsatilmaydi (avtomatik — oxiriga).
 */
describe('lessons', () => {
  let app: INestApplication;
  let http: Http;
  let prisma: PrismaClient;
  let storage: FakeStorage;
  let admin: string;
  let teacherA: User;
  let teacherB: User;
  /** A guruhida. */
  let student: User;
  /** Boshqa (B) guruhda — mavzular barcha guruhlarga ochiq. */
  let outsider: User;
  /** Guruhsiz. */
  let loner: User;
  let groupId: string;
  let otherGroupId: string;

  const as = (u: string | User) => ({ Authorization: `Bearer ${typeof u === 'string' ? u : u.token}` });
  const ids = (body: { data: Array<{ id: string }> }) => body.data.map((x) => x.id);

  async function createLesson(owner: string | User, body: Record<string, unknown> = {}) {
    const res = await http
      .post('/api/v1/lessons')
      .set(as(owner))
      .send({ titleUz: 'Mavzu', theoryUz: 'Nazariya', ...body })
      .expect(201);
    return res.body.data as { id: string; orderIndex: number; titleUz: string; coverUrl: string | null };
  }

  beforeAll(async () => {
    const created = await createApp();
    ({ app, http } = created);
    prisma = created.prisma;
    storage = app.get(StorageService) as unknown as FakeStorage;
    admin = (await loginAdmin(http)).token;
    teacherA = await createUser(http, admin, 'TEACHER');
    teacherB = await createUser(http, admin, 'TEACHER');
    student = await createUser(http, teacherA.token, 'STUDENT');
    outsider = await createUser(http, teacherB.token, 'STUDENT');
    loner = await createUser(http, teacherA.token, 'STUDENT');

    const group = await prisma.group.create({ data: { nameUz: 'A guruh', teacherId: teacherA.id } });
    groupId = group.id;
    await prisma.groupMember.create({ data: { groupId, studentId: student.id } });
    const other = await prisma.group.create({ data: { nameUz: 'B guruh', teacherId: teacherB.id } });
    otherGroupId = other.id;
    await prisma.groupMember.create({ data: { groupId: otherGroupId, studentId: outsider.id } });
  });
  afterAll(() => app.close());

  describe('kurslar yo‘q', () => {
    it('kurs va ta’lim darajasi endpointlari mavjud emas', async () => {
      await http.get('/api/v1/courses').set(as(admin)).expect(404);
      await http.post('/api/v1/courses').set(as(admin)).send({ slug: 'x', nameUz: 'X' }).expect(404);
      await http.get('/api/v1/education-levels').set(as(admin)).expect(404);
      await http.get(`/api/v1/groups/${groupId}/courses`).set(as(admin)).expect(404);
    });

    it('mavzu DTO’sida kurs maydoni yo‘q; tartib avtomatik — oxiriga', async () => {
      const a = await createLesson(teacherA);
      const b = await createLesson(teacherA);
      expect(b.orderIndex).toBe(a.orderIndex + 1);
      const one = await http.get(`/api/v1/lessons/${a.id}`).set(as(teacherA)).expect(200);
      expect(one.body.data).not.toHaveProperty('courseId');
      expect(one.body.data).not.toHaveProperty('course');
    });
  });

  describe('talaba ko‘rinishi', () => {
    it("guruhdagi har qanday talaba nashr etilgan mavzularni ko'radi; guruhsiz yoki nofaol guruh — hech narsa", async () => {
      const lesson = await createLesson(teacherA);

      for (const u of [student, outsider]) {
        const list = await http.get('/api/v1/lessons').set(as(u)).expect(200);
        expect(ids(list.body)).toContain(lesson.id);
        await http.get(`/api/v1/lessons/${lesson.id}`).set(as(u)).expect(200);
      }

      const none = await http.get('/api/v1/lessons').set(as(loner)).expect(200);
      expect(none.body.data).toEqual([]);
      await http.get(`/api/v1/lessons/${lesson.id}`).set(as(loner)).expect(404);

      await prisma.group.update({ where: { id: groupId }, data: { isActive: false } });
      try {
        await http.get(`/api/v1/lessons/${lesson.id}`).set(as(student)).expect(404);
        expect((await http.get('/api/v1/lessons').set(as(student)).expect(200)).body.data).toEqual([]);
      } finally {
        await prisma.group.update({ where: { id: groupId }, data: { isActive: true } });
      }
    });

    it('yashirin/arxiv mavzu — talabaga yopiq; o‘qituvchi hammasini ko‘radi', async () => {
      const visible = await createLesson(teacherA);
      const hidden = await createLesson(teacherA, { isPublished: false });
      const archived = await createLesson(teacherA);
      const del = await http.delete(`/api/v1/lessons/${archived.id}`).set(as(teacherA)).expect(200);
      expect(del.body.data).toEqual({ ok: true, archived: true });

      const studentLessons = ids((await http.get('/api/v1/lessons').set(as(student)).expect(200)).body);
      expect(studentLessons).toContain(visible.id);
      for (const l of [hidden, archived]) expect(studentLessons).not.toContain(l.id);

      const teacherList = await http.get('/api/v1/lessons').set(as(teacherA)).expect(200);
      expect(ids(teacherList.body)).toEqual(expect.arrayContaining([visible.id, hidden.id, archived.id]));
      expect(teacherList.body.data.find((l: { id: string }) => l.id === archived.id).archivedAt).toEqual(expect.any(String));
      // Tartib bo'yicha saralangan.
      const orders = teacherList.body.data.map((l: { orderIndex: number }) => l.orderIndex);
      expect(orders).toEqual([...orders].sort((x: number, y: number) => x - y));

      const one = await http.get(`/api/v1/lessons/${visible.id}`).set(as(student)).expect(200);
      expect(one.body.data).toMatchObject({ id: visible.id, theoryUz: 'Nazariya', procedureUz: [] });
      for (const l of [hidden, archived]) {
        await http.get(`/api/v1/lessons/${l.id}`).set(as(student)).expect(404);
      }
      // Boshqa o'qituvchi ham barcha mavzularni ko'radi.
      await http.get(`/api/v1/lessons/${hidden.id}`).set(as(teacherB)).expect(200);
    });

    it('release: LOCKED mavzu mazmuni kesiladi va ochilmaydi; boshqa guruhga ta’sir qilmaydi', async () => {
      const locked = await createLesson(teacherA, {
        titleUz: 'Yopiq mavzu',
        objectiveUz: 'Maqsad',
        procedureUz: ['1-qadam'],
        theoryUz: 'Matn\n\n![Muqova](/lesson-img/yopiq.png)',
      });
      const scheduled = await createLesson(teacherA);
      await prisma.groupLessonRelease.create({ data: { groupId, lessonId: locked.id, status: 'LOCKED' } });
      await prisma.groupLessonRelease.create({
        data: { groupId, lessonId: scheduled.id, status: 'SCHEDULED', opensAt: new Date(Date.now() - 60_000) },
      });

      const list = await http.get('/api/v1/lessons').set(as(student)).expect(200);
      const byId = new Map(list.body.data.map((l: { id: string }) => [l.id, l]));
      // Mazmun kesiladi, muqova (ochiq rasm) qoladi.
      expect(byId.get(locked.id)).toMatchObject({
        titleUz: 'Yopiq mavzu',
        theoryUz: null,
        objectiveUz: null,
        procedureUz: [],
        coverUrl: '/lesson-img/yopiq.png',
      });
      expect(byId.get(scheduled.id)).toMatchObject({ theoryUz: 'Nazariya' });

      const closed = await http.get(`/api/v1/lessons/${locked.id}`).set(as(student)).expect(404);
      expect(closed.body.title).toBe('Dars hali ochilmagan');
      await http.get(`/api/v1/lessons/${scheduled.id}`).set(as(student)).expect(200);
      // Release faqat A guruhiga tegishli.
      await http.get(`/api/v1/lessons/${locked.id}`).set(as(outsider)).expect(200);
      // O'qituvchi uchun release ahamiyatsiz.
      await http.get(`/api/v1/lessons/${locked.id}`).set(as(teacherA)).expect(200);
    });

    it("ko'rinadigan mavzu qo'shilsa barcha faol guruh talabalariga bildirishnoma", async () => {
      const lesson = await createLesson(teacherA, { titleUz: 'Suv resurslari' });
      const notified = async (u: User, id: string) =>
        (await prisma.notification.findMany({ where: { userId: u.id, type: 'LESSON_CREATED' } })).some(
          (n) => (n.data as { lessonId?: string }).lessonId === id,
        );
      expect(await notified(student, lesson.id)).toBe(true);
      expect(await notified(outsider, lesson.id)).toBe(true);
      expect(await notified(loner, lesson.id)).toBe(false);
      // Qoralama mavzu — bildirishnomasiz.
      const quiet = await createLesson(teacherA, { isPublished: false });
      expect(await notified(student, quiet.id)).toBe(false);
    });
  });

  describe('mavzular CRUD', () => {
    it('tartib to‘qnashuvi 409, tahrirlash va to‘liq o‘chirish; talaba — 403', async () => {
      const lesson = await createLesson(teacherA);
      const second = await createLesson(teacherA);

      const clash = await http.post('/api/v1/lessons').set(as(teacherA)).send({ orderIndex: lesson.orderIndex, titleUz: 'Takror' }).expect(409);
      expect(clash.body.title).toContain(`#${lesson.orderIndex}`);
      await http.patch(`/api/v1/lessons/${lesson.id}`).set(as(teacherA)).send({ orderIndex: second.orderIndex }).expect(409);

      await http.post('/api/v1/lessons').set(as(student)).send({ titleUz: 'Begona' }).expect(403);
      await http.patch(`/api/v1/lessons/${lesson.id}`).set(as(student)).send({ titleUz: 'Begona' }).expect(403);
      await http.delete(`/api/v1/lessons/${lesson.id}`).set(as(student)).expect(403);
      // Boshqa o'qituvchi ham mavzu qo'sha va tahrirlay oladi.
      await createLesson(teacherB, { titleUz: 'B mavzusi' });
      await http.patch(`/api/v1/lessons/${lesson.id}`).set(as(teacherB)).send({ titleUz: 'B tahriri' }).expect(200);

      const free = (await http.get('/api/v1/lessons').set(as(teacherA)).expect(200)).body.data.at(-1).orderIndex + 5;
      const patched = await http
        .patch(`/api/v1/lessons/${lesson.id}`)
        .set(as(teacherA))
        .send({ titleUz: '  Yangi sarlavha ', procedureUz: ['a', 'b'], estimatedMinutes: 45, objectiveUz: null, orderIndex: free })
        .expect(200);
      expect(patched.body.data).toMatchObject({ titleUz: 'Yangi sarlavha', procedureUz: ['a', 'b'], estimatedMinutes: 45, objectiveUz: null, orderIndex: free });

      const hard = await http.delete(`/api/v1/lessons/${lesson.id}?hard=true`).set(as(teacherA)).expect(200);
      expect(hard.body.data).toEqual({ ok: true });
      await http.get(`/api/v1/lessons/${lesson.id}`).set(as(teacherA)).expect(404);
      await http.get(`/api/v1/lessons/${lesson.id}`).set(as(student)).expect(404);
    });

    it("noto'g'ri UUID — 400; /lessons/:id ko'p segmentli yo'llarni yutmaydi", async () => {
      await http.get('/api/v1/lessons/not-a-uuid').set(as(admin)).expect(400);
      const res = await http.get('/api/v1/lessons/progress/me').set(as(student));
      expect(res.status).not.toBe(400);
    });
  });

  describe('muqova (coverUrl)', () => {
    it("nazariyadagi birinchi xavfsiz rasm; rasm bo'lmasa null", async () => {
      const cover = async (theoryUz: string | null) => (await createLesson(teacherA, { theoryUz })).coverUrl;
      expect(await cover('Kirish\n\n![O‘rmon](/lesson-img/a.webp)\n\n![Ikkinchi](/lesson-img/b.png)')).toBe('/lesson-img/a.webp');
      expect(await cover('![Tashqi](https://cdn.example.com/x.jpg "Sarlavha") matn')).toBe('https://cdn.example.com/x.jpg');
      // Xavfli yoki nisbiy manzillar o'tkazib yuboriladi — keyingi mosi olinadi.
      expect(await cover('![x](javascript:alert(1)) ![y](//evil.example/z.png) ![z](rel/p.png) ![ok](/lesson-img/ok.gif)')).toBe('/lesson-img/ok.gif');
      expect(await cover('Faqat matn, rasm yo‘q')).toBeNull();
      expect(await cover(null)).toBeNull();

      const lesson = await createLesson(teacherA);
      const patched = await http
        .patch(`/api/v1/lessons/${lesson.id}`)
        .set(as(teacherA))
        .send({ theoryUz: '![Yangi](/lesson-img/new.png)' })
        .expect(200);
      expect(patched.body.data.coverUrl).toBe('/lesson-img/new.png');
      const one = await http.get(`/api/v1/lessons/${lesson.id}`).set(as(student)).expect(200);
      expect(one.body.data.coverUrl).toBe('/lesson-img/new.png');
    });

    it("bo'limlar API'si yo'q", async () => {
      await http.get('/api/v1/modules').set(as(teacherA)).expect(404);
      const lesson = await createLesson(teacherA);
      expect(lesson).not.toHaveProperty('moduleId');
    });
  });

  describe('materiallar', () => {
    let lessonId: string;

    beforeAll(async () => {
      lessonId = (await createLesson(teacherA)).id;
    });

    it('yuklash: docx/txt matni indekslanadi, fayl storage’da', async () => {
      const docx = await http
        .post(`/api/v1/lessons/${lessonId}/materials`)
        .set(as(teacherA))
        .attach('file', await makeDocx('Atmosfera ifloslanishi'), { filename: 'Ma‘ruza 1.docx', contentType: DOCX })
        .expect(201);
      expect(docx.body.data).toMatchObject({ lessonId, mimeType: DOCX, uploadedBy: teacherA.id });
      expect(Object.keys(docx.body.data).sort()).toEqual(['createdAt', 'fileName', 'id', 'lessonId', 'mimeType', 'sizeBytes', 'uploadedBy']);
      const row = await prisma.lessonMaterial.findUniqueOrThrow({ where: { id: docx.body.data.id } });
      expect(row.contentText).toContain('Atmosfera ifloslanishi');
      expect(storage.files.get(row.storageKey)?.length).toBe(docx.body.data.sizeBytes);

      const txt = await http
        .post(`/api/v1/lessons/${lessonId}/materials`)
        .set(as(teacherA))
        .attach('file', Buffer.from('Oddiy matn\u0000'), { filename: 'Дарс режа.txt', contentType: 'text/plain' })
        .expect(201);
      expect(txt.body.data).toMatchObject({ lessonId, fileName: 'Дарс_режа.txt' });
      expect((await prisma.lessonMaterial.findUniqueOrThrow({ where: { id: txt.body.data.id } })).contentText).toBe('Oddiy matn');

      const img = await http
        .post(`/api/v1/lessons/${lessonId}/materials`)
        .set(as(teacherA))
        .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47]), { filename: 'rasm.png', contentType: 'image/png' })
        .expect(201);
      expect((await prisma.lessonMaterial.findUniqueOrThrow({ where: { id: img.body.data.id } })).contentText).toBeNull();
    });

    it('mavzu matni rasmi WebP (1600px gacha) bo‘lib saqlanadi, GIF — o‘zgarishsiz', async () => {
      const sharp = (await import('sharp')).default;
      const jpg = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#2d6a4f' } }).jpeg({ quality: 95 }).toBuffer();
      const res = await http.post('/api/v1/lessons/images').set(as(teacherA)).attach('file', jpg, { filename: 'katta.jpg', contentType: 'image/jpeg' }).expect(201);
      expect(res.body.data.url).toMatch(/\/lesson-img\/[0-9a-f-]+\.webp$/);
      const key = res.body.data.url.split('/ecobalance-public/')[1] as string;
      const meta = await sharp(storage.files.get(key)!).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: 1600 });
      const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
      const g = await http.post('/api/v1/lessons/images').set(as(teacherA)).attach('file', gif, { filename: 'a.gif', contentType: 'image/gif' }).expect(201);
      expect(g.body.data.url).toMatch(/\.gif$/);
      await http.post('/api/v1/lessons/images').set(as(student)).attach('file', jpg, { filename: 'a.jpg', contentType: 'image/jpeg' }).expect(403);
    });

    it('yuklash validatsiyasi va huquqlar', async () => {
      const file = { filename: 'a.txt', contentType: 'text/plain' };
      await http.post(`/api/v1/lessons/${lessonId}/materials`).set(as(teacherA)).expect(400);
      await http
        .post(`/api/v1/lessons/${lessonId}/materials`)
        .set(as(teacherA))
        .attach('file', Buffer.from('MZ'), { filename: 'virus.exe', contentType: 'application/x-msdownload' })
        .expect(422);
      await http.post('/api/v1/lessons/nope/materials').set(as(teacherA)).attach('file', Buffer.from('x'), file).expect(400);
      await http
        .post('/api/v1/lessons/00000000-0000-7000-8000-000000000000/materials')
        .set(as(teacherA))
        .attach('file', Buffer.from('x'), file)
        .expect(404);
      await http.post(`/api/v1/lessons/${lessonId}/materials`).set(as(teacherB)).attach('file', Buffer.from('x'), file).expect(201);
      await http.post(`/api/v1/lessons/${lessonId}/materials`).set(as(student)).attach('file', Buffer.from('x'), file).expect(403);
    });

    it("talaba: ro'yxat va yuklab olish ko'rinishga bo'ysunadi", async () => {
      const hiddenLesson = await createLesson(teacherA, { isPublished: false });
      const lockedLesson = await createLesson(teacherA);
      await prisma.groupLessonRelease.create({ data: { groupId, lessonId: lockedLesson.id, status: 'LOCKED' } });
      const upload = async (lesson: string) =>
        (
          await http
            .post(`/api/v1/lessons/${lesson}/materials`)
            .set(as(teacherA))
            .attach('file', Buffer.from('x'), { filename: 'f.txt', contentType: 'text/plain' })
            .expect(201)
        ).body.data.id as string;
      const open = await upload(lessonId);
      const hidden = await upload(hiddenLesson.id);
      const locked = await upload(lockedLesson.id);

      const list = await http.get('/api/v1/materials').set(as(student)).expect(200);
      expect(ids(list.body)).toEqual(expect.arrayContaining([open, locked]));
      expect(ids(list.body)).not.toContain(hidden);
      const teacherList = await http.get('/api/v1/materials').set(as(teacherA)).expect(200);
      expect(ids(teacherList.body)).toContain(hidden);
      const filtered = await http.get(`/api/v1/materials?lessonId=${lessonId}`).set(as(teacherA)).expect(200);
      expect(filtered.body.data.every((m: { lessonId: string }) => m.lessonId === lessonId)).toBe(true);
      expect(ids(filtered.body)).toContain(open);

      const perLesson = await http.get(`/api/v1/lessons/${lessonId}/materials`).set(as(student)).expect(200);
      expect(ids(perLesson.body)).toContain(open);
      await http.get(`/api/v1/lessons/${hiddenLesson.id}/materials`).set(as(student)).expect(404);
      await http.get(`/api/v1/lessons/${hiddenLesson.id}/materials`).set(as(teacherB)).expect(200);

      const dl = await http.get(`/api/v1/materials/${open}/download`).set(as(student)).expect(200);
      expect(dl.body.data).toEqual({ url: expect.stringContaining('signed=1'), fileName: 'f.txt' });
      await http.get(`/api/v1/materials/${hidden}/download`).set(as(student)).expect(404);
      await http.get(`/api/v1/materials/${locked}/download`).set(as(student)).expect(404);
      // Boshqa guruh talabasi — release unga tegishli emas.
      await http.get(`/api/v1/materials/${locked}/download`).set(as(outsider)).expect(200);
      await http.get(`/api/v1/materials/${open}/download`).set(as(loner)).expect(404);
      await http.get(`/api/v1/materials/${hidden}/download`).set(as(teacherB)).expect(200);
      expect((await http.get('/api/v1/materials').set(as(loner)).expect(200)).body.data).toEqual([]);
      await http.get(`/api/v1/lessons/${lessonId}/materials`).set(as(loner)).expect(404);
    });

    it("o'chirish: istalgan o'qituvchi, talaba — yo'q; fayl storage'dan ham o'chadi; mavzu to'liq o'chsa fayllari ham", async () => {
      const id = (
        await http
          .post(`/api/v1/lessons/${lessonId}/materials`)
          .set(as(teacherA))
          .attach('file', Buffer.from('y'), { filename: 'del.txt', contentType: 'text/plain' })
          .expect(201)
      ).body.data.id;
      const { storageKey } = await prisma.lessonMaterial.findUniqueOrThrow({ where: { id } });
      await http.delete(`/api/v1/materials/${id}`).set(as(student)).expect(403);
      await http.delete(`/api/v1/materials/${id}`).set(as(teacherB)).expect(200);
      expect(storage.files.has(storageKey)).toBe(false);
      await http.get(`/api/v1/materials/${id}/download`).set(as(admin)).expect(404);

      const doomed = await createLesson(teacherA);
      const up = await http
        .post(`/api/v1/lessons/${doomed.id}/materials`)
        .set(as(teacherA))
        .attach('file', Buffer.from('z'), { filename: 'z.txt', contentType: 'text/plain' })
        .expect(201);
      const key = (await prisma.lessonMaterial.findUniqueOrThrow({ where: { id: up.body.data.id } })).storageKey;
      await http.delete(`/api/v1/lessons/${doomed.id}?hard=true`).set(as(teacherA)).expect(200);
      expect(storage.files.has(key)).toBe(false);
    });
  });
});
