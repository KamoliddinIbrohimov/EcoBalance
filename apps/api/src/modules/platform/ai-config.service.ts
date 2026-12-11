import { Injectable } from '@nestjs/common';

import { isSealed, open, seal } from '../../common/secret-box';
import { type Env, InjectEnv } from '../../config/env';
import { PlatformSettingsService } from './settings.service';

export type AiProviderName = 'anthropic' | 'gemini';

/** Chatbot moduli ro'yxatdan o'tkazadi (provayderlar o'sha yerda). */
export type AiKeyVerifier = (provider: AiProviderName, apiKey: string, model: string) => Promise<'ok' | 'invalid' | 'no-model' | 'unreachable'>;

/** `platform_settings` kalitlari (eski bazadagi nomlar — o'zgartirilmaydi). */
export const AI_SETTING = {
  apiKey: 'AI_API_KEY',
  provider: 'AI_PROVIDER',
  model: 'AI_MODEL',
  maxTokens: 'AI_MAX_TOKENS',
  systemPrompt: 'AI_SYSTEM_PROMPT',
} as const;

const DEFAULT_MODEL: Record<AiProviderName, string> = {
  anthropic: 'claude-haiku-5-5',
  gemini: 'gemini-3.5-flash-lite',
};

export interface AiConfig {
  provider: AiProviderName;
  apiKey: string | null;
  model: string;
  maxTokens: number;
  /** Administrator kiritgan prompt; bo'lmasa chatbot o'zining standart promptini ishlatadi. */
  systemPrompt: string | null;
  /** Kalit qayerdan: bazadan (SA kiritgan) yoki .env'dan. */
  apiKeySource: 'db' | 'env' | null;
}

/** Kalit prefiksidan provayderni aniqlash: UI'da faqat bitta kalit maydoni bor. */
export function detectProvider(key: string): AiProviderName | null {
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('AIza') || key.startsWith('AQ.')) return 'gemini';
  return null;
}

/**
 * AI sozlamalari: avval DB (SA UI orqali kiritgan), keyin env. Chatbot ham,
 * Sozlamalar sahifasi ham shu yagona manbadan o'qiydi.
 */
@Injectable()
export class AiConfigService {
  private verifier: AiKeyVerifier | null = null;

  constructor(
    private readonly settings: PlatformSettingsService,
    @InjectEnv() private readonly env: Env,
  ) {}

  useVerifier(fn: AiKeyVerifier) {
    this.verifier = fn;
  }

  verify(provider: AiProviderName, apiKey: string, model: string) {
    return this.verifier ? this.verifier(provider, apiKey, model) : Promise.resolve('ok' as const);
  }

  /** Bazaga yoziladigan ko'rinish — AES-GCM bilan shifrlangan. */
  sealKey(apiKey: string): string {
    return seal(apiKey, this.env.JWT_ACCESS_SECRET);
  }

  /** Bazadagi kalit: shifrlangan (yangi) yoki ochiq (eski yozuv) — ikkalasi ham o'qiladi. */
  private dbKey(raw: string | undefined): string | null {
    const v = raw?.trim();
    if (!v) return null;
    return isSealed(v) ? open(v, this.env.JWT_ACCESS_SECRET) : v;
  }

  defaultModel(provider: AiProviderName): string {
    return this.fits(provider, this.env.AI_MODEL) ? this.env.AI_MODEL : DEFAULT_MODEL[provider];
  }

  async resolve(): Promise<AiConfig> {
    const s = await this.settings.getMany(Object.values(AI_SETTING));
    const dbKey = this.dbKey(s[AI_SETTING.apiKey]);
    const explicit = s[AI_SETTING.provider];
    const provider: AiProviderName =
      explicit === 'anthropic' || explicit === 'gemini'
        ? explicit
        : ((dbKey ? detectProvider(dbKey) : null) ?? this.envProvider());

    const model = s[AI_SETTING.model]?.trim() || this.env.AI_MODEL;
    const maxTokens = Number(s[AI_SETTING.maxTokens]);

    const envKey = this.envKey(provider);
    return {
      provider,
      apiKey: dbKey ?? envKey,
      apiKeySource: dbKey ? 'db' : envKey ? 'env' : null,
      // env'dagi standart model boshqa provayderniki bo'lishi mumkin (claude-* + Gemini kaliti).
      model: this.fits(provider, model) ? model : DEFAULT_MODEL[provider],
      maxTokens: Number.isInteger(maxTokens) && maxTokens > 0 ? maxTokens : this.env.AI_MAX_TOKENS,
      systemPrompt: s[AI_SETTING.systemPrompt]?.trim() || this.env.AI_SYSTEM_PROMPT?.trim() || null,
    };
  }

  /** env AI_PROVIDER'ning kaliti bo'lmasa, kaliti bor boshqa provayder tanlanadi. */
  private envProvider(): AiProviderName {
    const preferred = this.env.AI_PROVIDER;
    if (this.envKey(preferred)) return preferred;
    const other: AiProviderName = preferred === 'anthropic' ? 'gemini' : 'anthropic';
    return this.envKey(other) ? other : preferred;
  }

  private envKey(provider: AiProviderName): string | null {
    const key = provider === 'anthropic' ? this.env.ANTHROPIC_API_KEY : this.env.GEMINI_API_KEY;
    return key?.trim() || null;
  }

  fits(provider: AiProviderName, model: string): boolean {
    return provider === 'anthropic' ? !model.startsWith('gemini') : !model.startsWith('claude');
  }
}
