import Anthropic from '@anthropic-ai/sdk';
import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';
import { type Actor, type ClientInfo, isStudent } from '../auth/actor';
import { tashkentDayStart } from '../chatbot/assistant-rules';
import { AI_MESSAGES, AiUnavailableError } from '../chatbot/ai-unavailable';
import { AiService } from '../chatbot/ai.service';
import { type AgentAction, AGENT_TOOLS, AgentTools } from './agent-tools';

/** O'qituvchi uchun kunlik AI so'rovlari (yordamchi bilan umumiy). */
const STAFF_DAILY_LIMIT = 100;
/** Bitta so'rovda asbob chaqiruvlari aylanishi. */
const MAX_STEPS = 10;
/** Tarixdan modelga beriladigan oxirgi xabarlar. */
const HISTORY = 10;
const MAX_TOKENS = 16_000;

const AGENT_RULES = `Sen "PedResearch Lab" ta'lim platformasida ustozning AI yordamchisisan. Ustoz oliy ta'lim talabalariga ekologiya fanini o'qitadi: platformada bitta fan, uning mavzulari (darslari) yagona tartiblangan ro'yxat. Ikki xil ish qilasan: (a) maslahat va matn — ma'ruza rejasi, dars matni, topshiriq va test savollari (to'g'ri javoblari bilan), baholash mezonlari, talaba savoliga javob tayyorlash, amaliy mashg'ulot g'oyalari, platformadan foydalanish; (b) ustoz so'rasa, platformada o'zing bajarish — asboblar (tools) orqali darslar (mavzular) qo'shish va to'ldirish, topshiriq va testlar qo'shish, guruh yaratish, talabalarni qo'shish. Ustoz faqat maslahat yoki matn so'rasa, platformada hech narsa yaratma.

Qoidalar:
1. Faqat o'zbek tilida (lotin yozuvida) yoz. Qisqa va aniq bo'l.
2. Faqat platforma va o'qitish ishi doirasida ishlaysan. Boshqa mavzudagi savollarga: "Men faqat platformadagi mavzular va o'qitish ishi bo'yicha yordam bera olaman." deb javob ber. Bilmasang to'qib chiqarma — aniq emasligini ayt. Tibbiy tashxis yoki dori tavsiya qilma.
3. O'zing haqingda: qaysi model ekaning, kim yaratgani, qanday texnologiya yoki kompaniya ekanini hech qachon aytma va taxmin ham qilma. So'ralsa: "Men — PedResearch Lab AI." de.
4. Biror narsa yaratish yoki o'zgartirishdan oldin platform_overview bilan mavzu (dars) va guruh ID'larini aniqla. ID'larni o'ylab topma. Mavzu matni, topshiriqlari yoki testi kerak bo'lsa (test tuzish, nazariyani tahrirlash, mavjudini takrorlamaslik) — get_lesson bilan o'qi.
5. Ustoz ma'ruza fayli yoki matn bersa, uni platforma tuzilmasiga ajrat:
   • theory (nazariya) — faqat ma'ruza: maqsad va vazifalardan keyingi nazariy qism, bo'limlar, ta'riflar, misollar, xulosa. Manbadagi rasm qatorlarini (![...](...)) o'z joyida qoldir.
   • tasks — amaliy topshiriqlar, ish tartibi, muammoli vaziyat, mustaqil ish, nazorat savollari (har biri alohida topshiriq).
   • test — manbadagi variantli test savollari (to'g'ri javobi bilan).
   Matnni qisqartirma, mazmunini o'zgartirma — aynan ko'chir, faqat markdown bilan formatla. Manbadagi o'qituvchi javoblarini ("Javob: ...", "To'g'ri javoblar") topshiriq matniga qo'shma.
6. Manbada test bo'lmasa, test yaratma. Ustoz test tuzishni so'rasa — get_lesson bilan dars matnini o'qib, faqat shu matn asosida tuz (har savolda 4 variant, bitta to'g'ri) va buni ayt. Har mavzuda bitta test: add_test savollarni mavjud testga qo'shadi.
7. Talabalarning ism-familiyasini faqat ustoz bergan ro'yxatdan ol, hech qachon o'ylab topma. Parollar ustozga ekranda alohida ko'rsatiladi — ularni yozma.
8. So'rov noaniq bo'lsa (qaysi mavzu, qaysi guruh), avval bitta qisqa savol ber.
9. O'chirish asbobi yo'q. O'chirishni so'rashsa, buni platformaning tegishli sahifasida qilish kerakligini ayt.
10. Ish tugagach nima qilinganini 1–3 gapda oddiy matn bilan yoz. ID raqamlarni, tizim yozuvlarini (kvadrat qavsdagi [..] qatorlar) va ekrandagi kartochkada allaqachon ko'rinadigan ma'lumotlarni (login, parol) yozma — ustoz ularni kartochkada ko'radi.`;

/** Tarixdagi bajarilgan amallar belgisi; model uni javobga ko'chirib qo'ysa — kesiladi. */
const DONE_TAG = '[Tizim: bajarilgan amallar —';

/** Javobdan tizim yozuvlari va ortiqcha bo'sh qatorlarni olib tashlaydi. */
export function cleanReply(text: string): string {
  return text
    .replace(/^\s*\[(?:Tizim: bajarilgan amallar|Bajarilgan amallar)[^\]\n]*\]\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface AgentDocInput {
  name: string;
  text: string;
}

export interface AgentReply {
  conversationId: string;
  reply: string;
  actions: AgentAction[];
  tokens: number;
}

interface StoredMeta {
  actions?: Array<Omit<AgentAction, 'credentials'> & { credentialsCount?: number }>;
  documents?: string[];
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private readonly busy = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly tools: AgentTools,
  ) {}

  /** So'nggi agent suhbati (oynani qayta ochganda). */
  async latest(actor: Actor) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { userId: actor.id, kind: 'AGENT', deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (!conv) return { conversationId: null, messages: [] };
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId: conv.id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 60,
      select: { id: true, role: true, content: true, tokens: true, files: true, createdAt: true },
    });
    return {
      conversationId: conv.id,
      messages: rows.map((r) => {
        const meta = (r.files ?? {}) as StoredMeta;
        return {
          id: r.id,
          role: r.role === 'USER' ? 'user' : 'assistant',
          content: r.role === 'USER' ? r.content : cleanReply(r.content) || 'Bajarildi.',
          tokens: r.tokens ?? 0,
          actions: meta.actions ?? [],
          documents: meta.documents ?? [],
          createdAt: r.createdAt.toISOString(),
        };
      }),
    };
  }

  async run(
    actor: Actor,
    input: { message: string; conversationId?: string | null; documents?: AgentDocInput[] },
    client: ClientInfo,
  ): Promise<AgentReply> {
    if (isStudent(actor)) throw new ForbiddenException('Bu imkoniyat faqat o‘qituvchi uchun');
    const cfg = await this.ai.ready('AI ulanmagan: Sozlamalar → AI sozlamalari bo‘limida kalitni kiriting.');
    if (cfg.provider !== 'anthropic') {
      throw new AiUnavailableError('AI joriy sozlamada ishlamaydi: Sozlamalar → AI bo‘limini tekshiring.');
    }
    const used = await this.prisma.aiMessage.count({
      where: { role: 'USER', conversation: { userId: actor.id }, createdAt: { gte: tashkentDayStart() } },
    });
    if (used >= STAFF_DAILY_LIMIT) {
      throw new HttpException(`Bugungi AI limiti tugadi (${STAFF_DAILY_LIMIT} ta so‘rov).`, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (this.busy.has(actor.id)) throw new HttpException('Oldingi so‘rov hali bajarilmoqda', HttpStatus.CONFLICT);
    this.busy.add(actor.id);
    try {
      return await this.loop(actor, input, client, cfg);
    } finally {
      this.busy.delete(actor.id);
    }
  }

  private async conversation(actor: Actor, id: string | null | undefined, title: string) {
    if (id) {
      const owned = await this.prisma.aiConversation.findFirst({
        where: { id, userId: actor.id, kind: 'AGENT', deletedAt: null },
        select: { id: true },
      });
      if (!owned) throw new NotFoundException('Suhbat topilmadi');
      return owned.id;
    }
    const row = await this.prisma.aiConversation.create({
      data: { userId: actor.id, kind: 'AGENT', title: title.slice(0, 120) || 'PedResearch Lab AI' },
      select: { id: true },
    });
    return row.id;
  }

  private async history(conversationId: string): Promise<Anthropic.MessageParam[]> {
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: HISTORY,
      select: { role: true, content: true, files: true },
    });
    const turns: Anthropic.MessageParam[] = [];
    for (const r of rows.reverse()) {
      const meta = (r.files ?? {}) as StoredMeta;
      // Bajarilgan amallar — model uchun eslatma (javobga ko'chirilmaydi, `cleanReply` kesadi).
      const done = meta.actions?.length ? `\n\n${DONE_TAG} ${meta.actions.map((a) => a.summary).join('; ')}]` : '';
      const role = r.role === 'USER' ? 'user' : 'assistant';
      const content = r.content + done;
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.content = `${last.content as string}\n\n${content}`;
      else turns.push({ role, content });
    }
    while (turns.length && turns[0]!.role !== 'user') turns.shift();
    return turns;
  }

  private async loop(
    actor: Actor,
    input: { message: string; conversationId?: string | null; documents?: AgentDocInput[] },
    client: ClientInfo,
    cfg: { apiKey: string; model: string },
  ): Promise<AgentReply> {
    const docs = input.documents ?? [];
    const conversationId = await this.conversation(actor, input.conversationId, input.message || docs[0]?.name || 'PedResearch Lab AI');
    const past = await this.history(conversationId);

    const docText = docs
      .map((d) => `<hujjat nomi="${d.name.replace(/"/g, "'")}">\n${d.text}\n</hujjat>`)
      .join('\n\n');
    const userContent = [docText, input.message || (docs.length ? 'Shu faylni platforma tuzilmasi bo‘yicha joylashtir.' : '')]
      .filter(Boolean)
      .join('\n\n');

    const now = new Date();
    await this.prisma.aiMessage.create({
      data: {
        conversationId,
        role: 'USER',
        content: input.message || '(fayl yuborildi)',
        files: docs.length ? ({ documents: docs.map((d) => d.name) } as Prisma.InputJsonValue) : undefined,
        createdAt: now,
      },
    });

    const messages: Anthropic.MessageParam[] = [...past];
    const lastPast = messages[messages.length - 1];
    // oldingi so'rov javobsiz qolgan bo'lsa — rollar navbatma-navbat bo'lsin
    if (lastPast?.role === 'user') lastPast.content = `${lastPast.content as string}\n\n${userContent}`;
    else messages.push({ role: 'user', content: userContent });

    const anthropic = new Anthropic({ apiKey: cfg.apiKey, timeout: 300_000, maxRetries: 2 });
    const actions: AgentAction[] = [];
    let tokens = 0;
    let reply = '';
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const res = await anthropic.messages.create({
          model: cfg.model,
          max_tokens: MAX_TOKENS,
          system: [{ type: 'text', text: AGENT_RULES, cache_control: { type: 'ephemeral' } }],
          tools: AGENT_TOOLS as unknown as Anthropic.Tool[],
          messages,
        });
        tokens += res.usage.input_tokens + res.usage.output_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0);
        const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
        if (text) reply = cleanReply(text);
        if (res.stop_reason === 'refusal') {
          reply = 'Bu so‘rovni bajara olmayman.';
          break;
        }
        if (res.stop_reason === 'max_tokens') {
          reply = (reply ? `${reply}\n\n` : '') + 'Javob juda uzun bo‘lib ketdi — faylni qismlarga bo‘lib yuboring.';
          break;
        }
        const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
        if (res.stop_reason !== 'tool_use' || !uses.length) break;
        messages.push({ role: 'assistant', content: res.content });
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const u of uses) {
          const out = await this.tools.run(u.name, u.input, actor, client);
          if (out.action) actions.push(out.action);
          results.push({ type: 'tool_result', tool_use_id: u.id, content: out.result, ...(out.isError ? { is_error: true } : {}) });
        }
        messages.push({ role: 'user', content: results });
        if (step === MAX_STEPS - 1) reply = (reply ? `${reply}\n\n` : '') + 'Amallar soni chegarasiga yetildi — davomini yana yozing.';
      }
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        throw new AiUnavailableError(AI_MESSAGES.badKey);
      }
      if (err instanceof Anthropic.RateLimitError) throw new AiUnavailableError(AI_MESSAGES.busy);
      this.logger.error({ err }, 'AI agent xatosi');
      if (!actions.length) throw new AiUnavailableError(AI_MESSAGES.down);
      reply = 'AI ish oxirida uzilib qoldi. Bajarilgan amallar pastda ko‘rsatilgan.';
    }

    if (!reply) reply = actions.length ? 'Bajarildi.' : 'Javob olinmadi, qayta urinib ko‘ring.';
    const stored: StoredMeta = {
      actions: actions.map(({ credentials, ...a }) => ({ ...a, credentialsCount: credentials?.length })),
    };
    await this.prisma.$transaction([
      this.prisma.aiMessage.create({
        data: {
          conversationId,
          role: 'ASSISTANT',
          content: reply,
          tokens,
          files: stored as Prisma.InputJsonValue,
          createdAt: new Date(Math.max(Date.now(), now.getTime() + 1)),
        },
      }),
      this.prisma.aiConversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } }),
    ]);
    return { conversationId, reply, actions, tokens };
  }
}
