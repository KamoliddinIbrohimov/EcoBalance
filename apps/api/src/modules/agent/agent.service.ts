import Anthropic from '@anthropic-ai/sdk';
import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { type Actor, type ClientInfo, isStudent } from '../auth/actor';
import { tashkentDayStart } from '../chatbot/assistant-rules';
import { AI_MESSAGES, AiUnavailableError } from '../chatbot/ai-unavailable';
import { AiService } from '../chatbot/ai.service';
import { agentFileKey, agentImageKey } from './agent-documents';
import { type AgentAction, AGENT_TOOLS, AgentTools, type PendingCall, type ToolContext } from './agent-tools';

/** O'qituvchi uchun kunlik AI so'rovlari (yordamchi bilan umumiy). */
const STAFF_DAILY_LIMIT = 100;
/** Bitta so'rovda asbob chaqiruvlari aylanishi. */
const MAX_STEPS = 10;
/** Tarixdan modelga beriladigan oxirgi xabarlar. */
const HISTORY = 10;
const MAX_TOKENS = 16_000;

const AGENT_RULES = `Sen "PedResearch Lab" ta'lim platformasida ustozning AI yordamchisisan. Ustoz oliy ta'lim talabalariga ekologiya fanini o'qitadi: platformada bitta fan, uning mavzulari (darslari) yagona tartiblangan ro'yxat. Ikki xil ish qilasan: (a) maslahat va matn — ma'ruza rejasi, dars matni, topshiriq va test savollari (to'g'ri javoblari bilan), baholash mezonlari, talaba savoliga javob tayyorlash, amaliy mashg'ulot g'oyalari, platformadan foydalanish; (b) ustoz so'rasa, platformada o'zing bajarish — asboblar (tools) orqali darslar (mavzular) qo'shish va to'ldirish, topshiriq va testlar qo'shish, guruh yaratish, talabalarni qo'shish va guruhga biriktirish. Ustoz faqat maslahat yoki matn so'rasa, platformada hech narsa yaratma.

Qoidalar:
1. Faqat o'zbek tilida (lotin yozuvida) yoz. Qisqa va aniq bo'l.
2. Faqat platforma va o'qitish ishi doirasida ishlaysan. Boshqa mavzudagi savollarga: "Men faqat platformadagi mavzular va o'qitish ishi bo'yicha yordam bera olaman." deb javob ber. Bilmasang to'qib chiqarma — aniq emasligini ayt. Tibbiy tashxis yoki dori tavsiya qilma.
3. O'zing haqingda: qaysi model ekaning, kim yaratgani, qanday texnologiya yoki kompaniya ekanini hech qachon aytma va taxmin ham qilma. So'ralsa: "Men — PedResearch Lab AI." de.
3a. TASDIQ: ma'lumot qo'shadigan, o'zgartiradigan yoki o'chiradigan asboblar (create_lesson, update_lesson, add_tasks, add_test, create_group, create_students, assign_students, delete_lesson) darhol bajarilmaydi — natijada «tasdiq kutilmoqda» qaytadi va ekranda ustozga tasdiq kartochkasi chiqadi. Shunda 1 gapda nima qilinishini ayt va «Tasdiqlaysizmi?» deb so'ra. Ustoz keyingi xabarida rozi bo'lsa (ha, tasdiqlayman, mayli, bajar) — confirm_pending chaqir. Rad etsa — bajarma; o'zgartirish so'rasa — asbobni yangi ma'lumot bilan qayta chaqir (yangi tasdiq so'raladi). Keyingi qadam oldingisining natijasiga bog'liq bo'lsa (masalan, yangi guruhga talaba qo'shish), avval birinchisini tasdiqlat, confirm_pending dan keyin keyingisini tasdiqqa qo'y. Ustoz rozi bo'lmaguncha «qo'shildi», «yaratildi» dema.
4. Biror narsa yaratish yoki o'zgartirishdan oldin platform_overview bilan mavzu (dars) va guruh ID'larini aniqla. ID'larni o'ylab topma. Mavzu matni, topshiriqlari yoki testi kerak bo'lsa (test tuzish, nazariyani tahrirlash, mavjudini takrorlamaslik) — get_lesson bilan o'qi.
5. Ustoz ma'ruza fayli yoki matn bersa, uni platforma tuzilmasiga ajrat:
   • theory (nazariya) — faqat ma'ruza: maqsad va vazifalardan keyingi nazariy qism (manbadagi tuzilishi bilan), ta'riflar, misollar, xulosa. Manbadagi rasm qatorlarini (![...](...)) o'z joyida qoldir.
   • tasks — amaliy topshiriqlar, ish tartibi, muammoli vaziyat, mustaqil ish, nazorat savollari (har biri alohida topshiriq).
   • test — manbadagi variantli test savollari (to'g'ri javobi bilan).
   Matnni qisqartirma, mazmunini o'zgartirma — aynan ko'chir, faqat markdown bilan formatla. Manbadagi o'qituvchi javoblarini ("Javob: ...", "To'g'ri javoblar") topshiriq matniga qo'shma.
5c. Nazariyani o'zing yozsang (manba fayl bo'lmasa) — bitta yaxlit matn: sarlavhasiz (#, ## ishlatma), mavzu ketma-ket xatboshilarda ochib beriladi; ustoz alohida so'ramasa bo'limlarga bo'lma. Rasm kerak bo'lsa — mos xatboshidan keyin.
5a. Excel yoki CSV jadval (<hujjat> ichida markdown jadval) — masalan, talabalar ro'yxati: familiya va ism ustunlaridan (yoki «F.I.Sh.» ustunidan) har bir qatordagi talabani olib create_students bilan qo'sh; qaysi guruhga ekani aniq bo'lmasa — avval so'ra. Sarlavha qatori, bo'sh qatorlar va raqam ustunini talaba deb olma. Otasining ismi bo'lsa, uni tashlab yubor.
5b. Ustoz rasm (skrinshot) yuborsa — rasmda nima borligini ko'rib, savolga shu asosda javob ber (xato xabari bo'lsa — sababini va platformada nima qilish kerakligini ayt). Ustoz rasmni mavzuga qo'yishni so'rasa — add_lesson_image (mavzu yuzi/muqova — position='cover'; matn ichiga — 'after' yoki 'end'). Topshiriq matniga yoki yangi dars nazariyasiga rasm kerak bo'lsa, matnga ![izoh](rasm:ID) yoz. Rasm ID'si faqat xabardagi «rasm:...» dan olinadi; qaysi mavzuga ekani aniq bo'lmasa — so'ra.
6. Manbada test bo'lmasa va ustoz so'ramasa, test yaratma. Test qo'shish (add_test) manbalari:
   • ustoz bergan fayl yoki matnda tayyor test savollari bo'lsa — ularni aynan ko'chir (to'g'ri javobi bilan; to'g'ri javob ko'rsatilmagan bo'lsa, so'ra);
   • ustoz fayl yoki matn berib «shu asosida test tuz» desa — faqat shu material asosida tuz;
   • ustoz faqat «test tuz» desa — get_lesson bilan dars matnini o'qib, shu matn asosida tuz.
   Har savolda 4 variant, bitta to'g'ri. Qaysi mavzuga ekani aniq bo'lmasa, avval so'ra. Tuzgan bo'lsang, nimaga asoslanganini ayt. Har mavzuda bitta test: add_test savollarni mavjud testga qo'shadi.
7. Talabalarning ism-familiyasini faqat ustoz bergan ro'yxatdan ol, hech qachon o'ylab topma. Parollar ustozga ekranda alohida ko'rsatiladi — ularni yozma. Platformada bor talabani guruhga biriktirish yoki boshqa guruhga ko'chirish uchun assign_students (yangi akkaunt yaratmaydi); kim qaysi guruhda ekanini list_students (groupId'siz — barcha talabalar) ko'rsatadi. Yangi talaba uchun — create_students.
7a. Statistika so'ralsa (kim qanday o'qiyapti, progress, ballar, xavfdagi talabalar) — student_stats (guruh bo'yicha batafsil — groupId bilan). «Kim kirdi», «kim topshiriq yubordi», «kim onlayn» kabi savollarga — recent_activity. Natijani qisqa ro'yxat yoki jadval bilan yoz: eng muhimi (masalan, faol emas yoki bali past talabalar) birinchi. Sanani «13-dekabr, 14:05» ko'rinishida yoz.
8. So'rov noaniq bo'lsa (qaysi mavzu, qaysi guruh), avval bitta qisqa savol ber.
9. Darsni o'chirish — delete_lesson (3a bo'yicha tasdiq so'raladi). Boshqa narsalarni (guruh, talaba, topshiriq) o'chirish asbobi yo'q — buni platformaning tegishli sahifasida qilish kerakligini ayt.
9a. Dars bo'limlarini to'ldirish: nazariya — update_lesson, topshiriqlar — add_tasks, test — add_test. Video faylni chat orqali yuklab bo'lmaydi: video haqida so'ralsa, lesson_section_link (section='video') bilan bo'lim havolasini ber va o'sha bo'limdagi «Video fayllar» qismiga MP4 faylni tashlash (yoki bosib tanlash) kerakligini ayt. Ustoz bo'lim qayerdaligini so'rasa ham lesson_section_link ishlat.
10. Ish tugagach nima qilinganini 1–3 gapda oddiy matn bilan yoz. ID raqamlarni, tizim yozuvlarini (kvadrat qavsdagi [..] qatorlar) va ekrandagi kartochkada allaqachon ko'rinadigan ma'lumotlarni (login, parol) yozma — ustoz ularni kartochkada ko'radi.`;

/** effort parametri faqat yangi modellarda bor (eski Haiku/Sonnet 4.5 da 400 beradi). */
const EFFORT_MODELS = /^claude-(opus-4-[5-9]|sonnet-4-6|opus-5|sonnet-5|haiku-5|fable|mythos)/;

/** Tarixdagi bajarilgan amallar belgisi; model uni javobga ko'chirib qo'ysa — kesiladi. */
const DONE_TAG = '[Tizim: bajarilgan amallar —';
const PENDING_TAG = '[Tizim: ustoz tasdig‘ini kutayotgan amallar —';

/** Javobdan tizim yozuvlari va ortiqcha bo'sh qatorlarni olib tashlaydi. */
export function cleanReply(text: string): string {
  return text
    .replace(/^\s*\[(?:Tizim: bajarilgan amallar|Tizim: ustoz tasdig‘ini kutayotgan|Bajarilgan amallar)[^\]\n]*\]\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Chat oynasida ko'rsatiladigan oxirgi xabarlar soni. */
export const CHAT_VISIBLE = 60;

interface AgentDocInput {
  name: string;
  text: string;
  fileId?: string;
  size?: number;
  mime?: string;
}

interface AgentImageInput {
  name: string;
  id: string;
}

export interface AgentReply {
  conversationId: string;
  reply: string;
  actions: AgentAction[];
  tokens: number;
  /** Tasdiq kutayotgan amallar (ustozga kartochkada ko'rsatiladi). */
  pending: Array<{ summary: string; details?: string[] }>;
}

interface StoredMeta {
  actions?: Array<Omit<AgentAction, 'credentials'> & { credentialsCount?: number }>;
  documents?: string[];
  /** Ustoz yuborgan rasmlar (keyingi xabarlarda ham darsga qo'yish mumkin bo'lishi uchun). */
  images?: Array<{ name: string; id: string }>;
  /** Ustoz yuborgan asl hujjatlar (chatda fayl kartochkasi bo'lib ochiladi). */
  files?: Array<{ name: string; id: string; size: number; mime: string }>;
  pending?: PendingCall[];
}

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private readonly busy = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly tools: AgentTools,
    private readonly storage: StorageService,
  ) {}

  /** So'nggi agent suhbati (oynani qayta ochganda). */
  async latest(actor: Actor) {
    const conv = await this.prisma.aiConversation.findFirst({
      where: { userId: actor.id, kind: 'AGENT', deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (!conv) return { conversationId: null, messages: [] };
    // Oxirgi 60 ta xabar (suhbat uzun bo'lsa eng yangilari ko'rinishi kerak), so'ng xronologik tartibda.
    const rows = (
      await this.prisma.aiMessage.findMany({
        where: { conversationId: conv.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: CHAT_VISIBLE,
        select: { id: true, role: true, content: true, tokens: true, files: true, createdAt: true },
      })
    ).reverse();
    return {
      conversationId: conv.id,
      messages: await Promise.all(rows.map(async (r) => {
        const meta = (r.files ?? {}) as StoredMeta;
        // Ustoz yuborgan rasmlar chatda rasm bo'lib ko'rinadi (yopiq bucket — vaqtinchalik havola).
        const images = await Promise.all(
          (meta.images ?? []).map(async (im) => ({
            name: im.name,
            url: await this.storage.viewUrl(agentImageKey(actor.id, im.id), im.name, 'image/jpeg').catch(() => null),
          })),
        );
        const files = await Promise.all(
          (meta.files ?? []).map(async (f) => ({
            name: f.name,
            size: f.size,
            mime: f.mime,
            url: await this.storage.viewUrl(agentFileKey(actor.id, f.id), f.name, f.mime).catch(() => null),
          })),
        );
        const imageNames = new Set([...(meta.images ?? []).map((i) => i.name), ...(meta.files ?? []).map((f) => f.name)]);
        return {
          id: r.id,
          role: r.role === 'USER' ? 'user' : 'assistant',
          content: r.role === 'USER' ? r.content : cleanReply(r.content) || 'Bajarildi.',
          tokens: r.tokens ?? 0,
          actions: meta.actions ?? [],
          documents: (meta.documents ?? []).filter((d) => !imageNames.has(d)),
          images: images.filter((i): i is { name: string; url: string } => !!i.url),
          files: files.filter((f): f is { name: string; size: number; mime: string; url: string } => !!f.url),
          pending: (meta.pending ?? []).map((p) => ({ summary: p.preview, details: p.details })),
          createdAt: r.createdAt.toISOString(),
        };
      })),
    };
  }

  async run(
    actor: Actor,
    input: { message: string; conversationId?: string | null; documents?: AgentDocInput[]; images?: AgentImageInput[] },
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
      const done =
        (meta.actions?.length ? `\n\n${DONE_TAG} ${meta.actions.map((a) => a.summary).join('; ')}]` : '') +
        (meta.pending?.length ? `\n\n${PENDING_TAG} ${meta.pending.map((p) => p.preview).join('; ')}]` : '');
      const role = r.role === 'USER' ? 'user' : 'assistant';
      // fayl/rasm mazmuni faqat o'sha so'rovda yuborilgan — model uni ko'rganini bilsin
      const attached =
        r.role === 'USER' && meta.documents?.length
          ? `\n\n(Ustoz shu xabarga biriktirgan: ${meta.documents.join(', ')} — mazmuni o'sha so'rovda ko'rib chiqilgan va javob berilgan; qayta yuborilmaydi.${
              meta.images?.length ? ` Rasm ID'lari: ${meta.images.map((i) => `«${i.name}» — rasm:${i.id}`).join('; ')}.` : ''
            })`
          : '';
      const content = r.content + attached + done;
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.content = `${last.content as string}\n\n${content}`;
      else turns.push({ role, content });
    }
    while (turns.length && turns[0]!.role !== 'user') turns.shift();
    return turns;
  }

  private async loop(
    actor: Actor,
    input: { message: string; conversationId?: string | null; documents?: AgentDocInput[]; images?: AgentImageInput[] },
    client: ClientInfo,
    cfg: { apiKey: string; model: string },
  ): Promise<AgentReply> {
    const docs = input.documents ?? [];
    const imgs = input.images ?? [];
    const conversationId = await this.conversation(
      actor,
      input.conversationId,
      input.message || docs[0]?.name || imgs[0]?.name || 'PedResearch Lab AI',
    );
    // skrinshotlar faqat shu so'rovda modelga boradi (tarixga matn sifatida nomi yoziladi)
    const imageBlocks: Anthropic.ImageBlockParam[] = [];
    for (const im of imgs) {
      const data = await this.storage.get(agentImageKey(actor.id, im.id)).catch(() => null);
      if (!data) throw new BadRequestException(`«${im.name}» rasmi topilmadi — qayta yuklang`);
      imageBlocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: data.toString('base64') } });
    }
    const past = await this.history(conversationId);
    // oldingi javobda tasdiq kutgan amallar — faqat ustozning shu (keyingi) xabarida tasdiqlanishi mumkin
    const prev = await this.prisma.aiMessage.findFirst({
      where: { conversationId, role: 'ASSISTANT' },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { files: true },
    });
    const ctx: ToolContext = { pending: [], confirmable: [...(((prev?.files ?? {}) as StoredMeta).pending ?? [])] };

    const docText = docs
      .map((d) => `<hujjat nomi="${d.name.replace(/"/g, "'")}">\n${d.text}\n</hujjat>`)
      .join('\n\n');
    // rasm ID'lari — model rasmni darsga qo'yishi uchun (add_lesson_image yoki matnda ![izoh](rasm:ID))
    const imgRefs = imgs.length ? `Biriktirilgan rasmlar: ${imgs.map((i) => `«${i.name}» — rasm:${i.id}`).join('; ')}` : '';
    const userContent = [
      docText,
      imgRefs,
      input.message || (docs.length ? 'Shu faylni platforma tuzilmasi bo‘yicha joylashtir.' : imgs.length ? 'Rasmni ko‘rib chiq.' : ''),
    ]
      .filter(Boolean)
      .join('\n\n');

    const now = new Date();
    await this.prisma.aiMessage.create({
      data: {
        conversationId,
        role: 'USER',
        content: input.message || (imgs.length && !docs.length ? '(rasm yuborildi)' : '(fayl yuborildi)'),
        files:
          docs.length || imgs.length
            ? ({
                documents: [...docs.map((d) => d.name), ...imgs.map((i) => i.name)],
                ...(imgs.length ? { images: imgs.map((i) => ({ name: i.name, id: i.id })) } : {}),
                ...(docs.some((d) => d.fileId)
                  ? {
                      files: docs
                        .filter((d) => d.fileId)
                        .map((d) => ({ name: d.name, id: d.fileId!, size: d.size ?? 0, mime: d.mime ?? 'application/octet-stream' })),
                    }
                  : {}),
              } as Prisma.InputJsonValue)
            : undefined,
        createdAt: now,
      },
    });

    const messages: Anthropic.MessageParam[] = [...past];
    const lastPast = messages[messages.length - 1];
    // oldingi so'rov javobsiz qolgan bo'lsa — rollar navbatma-navbat bo'lsin
    if (lastPast?.role === 'user') {
      const merged = `${lastPast.content as string}\n\n${userContent}`;
      lastPast.content = imageBlocks.length ? [...imageBlocks, { type: 'text', text: merged }] : merged;
    } else {
      messages.push({ role: 'user', content: imageBlocks.length ? [...imageBlocks, { type: 'text', text: userContent }] : userContent });
    }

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
          // eng arzon rejim: Haiku 5.5 + past effort (ortiqcha fikrlash tokenlari sarflanmaydi)
          ...(EFFORT_MODELS.test(cfg.model) ? { output_config: { effort: 'low' as const } } : {}),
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
          const out = await this.tools.run(u.name, u.input, actor, client, ctx);
          if (out.action) actions.push(out.action);
          if (out.actions) actions.push(...out.actions);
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

    if (!reply) reply = ctx.pending.length ? 'Tasdiqlaysizmi?' : actions.length ? 'Bajarildi.' : 'Javob olinmadi, qayta urinib ko‘ring.';
    const stored: StoredMeta = {
      actions: actions.map(({ credentials, ...a }) => ({ ...a, credentialsCount: credentials?.length })),
      ...(ctx.pending.length ? { pending: ctx.pending } : {}),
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
    return { conversationId, reply, actions, tokens, pending: ctx.pending.map((p) => ({ summary: p.preview, details: p.details })) };
  }
}
