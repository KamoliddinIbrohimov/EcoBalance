import type { AiProviderName } from '../../platform/ai-config.service';

/** AI'ga yuboriladigan fayl (rasm yoki PDF), base64. Faqat joriy savolga biriktiriladi. */
export interface AiAttachment {
  mime: string;
  data: string;
}

export interface AiTurn {
  role: 'user' | 'assistant';
  content: string;
  attachments?: AiAttachment[];
}

/**
 * Tizim prompti uch qismdan: qoidalar, barqaror kontekst (mavzular — prompt
 * keshi uchun) va har so'rovda o'zgaruvchi qo'shimcha (kalit so'z qidiruvi).
 */
export interface AiSystem {
  rules: string;
  context: string;
  extra?: string;
}

export interface AiCompletionRequest {
  apiKey: string;
  model: string;
  maxTokens: number;
  /** Fikrlash chuqurligi (qo'llamaydigan modellarda e'tiborsiz qoldiriladi). */
  effort?: 'low' | 'medium' | 'high';
  system: string | AiSystem;
  /** Birinchi va oxirgi xabar — `user`, rollar navbatma-navbat. */
  history: AiTurn[];
}

export interface AiCompletionResult {
  text: string;
  /** Kirish + chiqish tokenlari (statistika uchun). */
  tokens: number;
  /** Model xavfsizlik sababli rad etdi. */
  refused?: boolean;
}

/**
 * Provayder shartnomasi. Xatolarni `AiUnavailableError` sifatida tashlaydi
 * (aks holda AiService ularni umumiy 503 ga aylantiradi).
 */
export interface AiProvider {
  complete(req: AiCompletionRequest): Promise<AiCompletionResult>;
  /** Javobni bo'laklab beradi; yakunda to'liq natija qaytadi. */
  stream(req: AiCompletionRequest, onDelta: (text: string) => void, signal: AbortSignal): Promise<AiCompletionResult>;
  /** Kalitni saqlashdan oldin tekshirish (bepul so'rov). */
  verifyKey(apiKey: string, model: string): Promise<KeyCheck>;
}

/** ok — ishlaydi; invalid — kalit noto'g'ri; no-model — modelga ruxsat yo'q; unreachable — provayderga ulanib bo'lmadi. */
export type KeyCheck = 'ok' | 'invalid' | 'no-model' | 'unreachable';

export type AiProviderRegistry = Record<AiProviderName, AiProvider>;

/** Testlar shu tokenni soxta provayder bilan almashtiradi. */
export const AI_PROVIDERS = Symbol('AI_PROVIDERS');

export const EMPTY_REPLY = 'Kechirasiz, hozir javob berish qiyin bo‘lmoqda. Iltimos, qayta urinib ko‘ring.';

/** Bitta matn (Gemini va eski chaqiruvlar uchun). */
export function flattenSystem(system: string | AiSystem): string {
  if (typeof system === 'string') return system;
  return [system.rules, system.context, system.extra].filter(Boolean).join('\n\n');
}
