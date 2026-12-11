import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { AuditService } from '../../infra/audit.service';
import { PrismaService } from '../../infra/prisma.service';
import type { Actor, ClientInfo } from '../auth/actor';
import { AI_SETTING, AiConfigService, detectProvider } from './ai-config.service';
import { PlatformSettingsService } from './settings.service';

export const updateAiSettingsSchema = z.object({
  aiApiKey: z.string().max(500).optional(),
  /** Bazadagi kalitni o'chirish (.env'dagi kalit bo'lsa, o'shanga qaytadi). */
  removeApiKey: z.literal(true).optional(),
  aiModel: z.string().trim().min(1).max(120).optional(),
  aiMaxTokens: z.coerce.number().int().positive().max(64_000).optional(),
  /** Bo'sh satr — standart promptga qaytarish. */
  aiSystemPrompt: z.string().max(4000).optional(),
});
export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsSchema>;

/** API kaliti brauzerga hech qachon to'liq qaytmaydi. */
function mask(value: string | null): string | null {
  if (!value) return null;
  if (value.length <= 12) return '••••••••';
  return `${value.slice(0, 6)}${'•'.repeat(20)}${value.slice(-4)}`;
}

@Injectable()
export class AiSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: PlatformSettingsService,
    private readonly aiConfig: AiConfigService,
    private readonly audit: AuditService,
  ) {}

  async view() {
    const config = await this.aiConfig.resolve();
    const [conversations, messagesTotal, tokens, byRole, last] = await Promise.all([
      this.prisma.aiConversation.count(),
      this.prisma.aiMessage.count(),
      this.prisma.aiMessage.aggregate({ _sum: { tokens: true } }),
      this.prisma.aiMessage.groupBy({ by: ['role'], _count: { _all: true }, _sum: { tokens: true } }),
      this.prisma.aiMessage.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);

    return {
      config: {
        apiKey: mask(config.apiKey),
        apiKeySet: !!config.apiKey,
        apiKeySource: config.apiKeySource,
        provider: config.provider,
        model: config.model,
        maxTokens: config.maxTokens,
        systemPrompt: config.systemPrompt,
      },
      usage: {
        conversations,
        messagesTotal,
        tokensTotal: tokens._sum.tokens ?? 0,
        byRole: byRole.map((r) => ({ role: r.role, count: r._count._all, tokens: r._sum.tokens ?? 0 })),
        lastMessageAt: last?.createdAt.toISOString() ?? null,
      },
    };
  }

  /** Kalitni saqlashdan oldin provayderda tekshiradi (AK'dagidek) — noto'g'ri kalit saqlanmaydi. */
  private async check(apiKey: string, model?: string) {
    if (/^sk-ant-(admin|oat)/.test(apiKey)) {
      throw new BadRequestException(
        "Bu boshqaruv kaliti — xabar yubora olmaydi. console.anthropic.com → API keys bo'limida oddiy kalit yarating.",
      );
    }
    const provider = detectProvider(apiKey);
    if (!provider) {
      throw new BadRequestException("Kalit «sk-ant-…» (Anthropic) yoki «AIza…» (Gemini) ko'rinishida bo'lishi kerak.");
    }
    const current = await this.aiConfig.resolve();
    const target =
      model && this.aiConfig.fits(provider, model)
        ? model
        : current.provider === provider
          ? current.model
          : this.aiConfig.defaultModel(provider);
    const result = await this.aiConfig.verify(provider, apiKey, target);
    if (result === 'invalid') throw new BadRequestException("Kalit noto'g'ri yoki bekor qilingan.");
    if (result === 'no-model') throw new BadRequestException(`Bu kalit bilan ${target} modeliga ruxsat yo'q.`);
    if (result === 'unreachable') {
      throw new BadGatewayException("AI serveri bilan bog'lanib bo'lmadi. Birozdan so'ng qayta urinib ko'ring.");
    }
  }

  async update(input: UpdateAiSettingsInput, actor: Actor, client: ClientInfo) {
    const changed: string[] = [];
    const set = async (key: string, value: string) => {
      await this.settings.set(key, value, actor.id);
      changed.push(key);
    };

    const apiKey = cleanKey(input.aiApiKey);
    if (apiKey) {
      await this.check(apiKey, input.aiModel);
      await set(AI_SETTING.apiKey, this.aiConfig.sealKey(apiKey));
    } else if (input.removeApiKey) {
      await this.settings.unset(AI_SETTING.apiKey);
      changed.push(AI_SETTING.apiKey);
    }
    if (input.aiModel) await set(AI_SETTING.model, input.aiModel);
    if (input.aiMaxTokens !== undefined) await set(AI_SETTING.maxTokens, String(input.aiMaxTokens));
    if (input.aiSystemPrompt !== undefined) {
      const prompt = input.aiSystemPrompt.trim();
      if (prompt) await set(AI_SETTING.systemPrompt, prompt);
      else {
        await this.settings.unset(AI_SETTING.systemPrompt);
        changed.push(AI_SETTING.systemPrompt);
      }
    }

    if (changed.length > 0) {
      // Faqat kalit nomlari — qiymatlar (ayniqsa API kaliti) auditga yozilmaydi.
      await this.audit.record({
        userId: actor.id,
        action: 'UPDATE',
        subjectType: 'PlatformSetting',
        changes: { keys: changed },
        ...client,
      });
    }
    return this.view();
  }
}

/**
 * Nusxalashda qo'shilib qoladigan belgilarni olib tashlaydi: bo'shliq va qator ko'chishi
 * (kalit o'rtasida ham), ko'rinmas belgilar (zero-width, BOM, NBSP), atrofidagi qo'shtirnoqlar
 * va «ANTHROPIC_API_KEY=» / «Bearer » prefikslari.
 */
export function cleanKey(raw: string | undefined): string {
  if (!raw) return '';
  let k = raw.replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]+/g, '');
  k = k.replace(/^(?:[A-Z_]*API_KEY=|Bearer)/i, '');
  k = k.replace(/^["'«“‘`]+|["'»”’`]+$/g, '');
  return k;
}
