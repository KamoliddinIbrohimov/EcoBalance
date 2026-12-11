import { buildHistory, deriveTitle, plainText, tashkentDayStart, testQuestionHit } from '../src/modules/chatbot/assistant-rules';
import { cleanReply } from '../src/modules/agent/agent.service';

describe('assistant-rules', () => {
  const q = 'Ekotizimdagi birlamchi produtsentlar qaysi organizmlar hisoblanadi?';

  it('testQuestionHit: aynan nusxa va so‘zlarning ko‘pchiligi mos kelsa topadi', () => {
    expect(testQuestionHit(`${q.toLowerCase()} javobi qaysi?`, [q])).toBe(q);
    expect(testQuestionHit('birlamchi produtsentlar ekotizimdagi qaysi organizmlar', [q])).toBe(q);
    expect(testQuestionHit('Fotosintez qanday jarayon?', [q])).toBeNull();
    // Qisqa savol (4 so'zdan kam) faqat aynan nusxada ham ushlanmaydi — tasodifiy moslik bo'lmasin.
    expect(testQuestionHit('Suv nima?', ['Suv nima?'])).toBeNull();
  });

  it('plainText: teglar, rasmlar va ortiqcha bo‘shliqlar olib tashlanadi', () => {
    expect(plainText('<p>Havo <b>toza</b></p><script>x()</script>![r](a.png)<br/>Suv&nbsp;bor')).toBe('Havo toza\n\nSuv bor');
  });

  it('buildHistory: boshi user, ketma-ket rollar birlashadi, oxirgi 12 ta', () => {
    const rows = [
      { role: 'assistant' as const, content: 'a0' },
      { role: 'user' as const, content: 'u1' },
      { role: 'user' as const, content: 'u2' },
      { role: 'assistant' as const, content: 'a3' },
    ];
    expect(buildHistory(rows)).toEqual([
      { role: 'user', content: 'u1\n\nu2' },
      { role: 'assistant', content: 'a3' },
    ]);
    const long = Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: `${i}` }));
    const h = buildHistory(long);
    expect(h).toHaveLength(12);
    expect(h[0]!.role).toBe('user');
  });

  it('tashkentDayStart: UTC+5 yarim tun', () => {
    expect(tashkentDayStart(new Date('2026-12-07T18:59:00Z')).toISOString()).toBe('2026-12-06T19:00:00.000Z');
    expect(tashkentDayStart(new Date('2026-12-07T19:00:00Z')).toISOString()).toBe('2026-12-07T19:00:00.000Z');
  });

  it('deriveTitle', () => {
    expect(deriveTitle('  ')).toBe('Yangi suhbat');
    expect(deriveTitle('a'.repeat(60))).toBe(`${'a'.repeat(50)}…`);
  });
});

describe('agent javobini tozalash', () => {
  it('tizim yozuvlarini (eski va yangi belgi) kesadi, matnni qoldiradi', () => {
    const raw = '«QA» guruhiga talaba qo‘shildi.\n\n[Bajarilgan amallar: «QA»ga 1 ta talaba qo‘shildi]\n[Tizim: bajarilgan amallar — guruh yaratildi]';
    expect(cleanReply(raw)).toBe('«QA» guruhiga talaba qo‘shildi.');
    expect(cleanReply('[Bajarilgan amallar: x]')).toBe('');
    expect(cleanReply('Matn [izoh] bilan')).toBe('Matn [izoh] bilan');
  });
});
