import { type Content, GoogleGenerativeAI, type Part } from '@google/generative-ai';
import { Injectable, Logger } from '@nestjs/common';

import { AI_MESSAGES, AiUnavailableError } from '../ai-unavailable';
import {
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiProvider,
  type AiTurn,
  EMPTY_REPLY,
  flattenSystem,
  type KeyCheck,
} from './ai-provider';

/** Gemini free tier'da 503/429 tez-tez — qisqa eksponensial kutish bilan qayta urinamiz. */
const BACKOFF_MS = [0, 1000, 2000, 4000];

const parts = (t: AiTurn): Part[] => [
  ...(t.attachments ?? []).map((a) => ({ inlineData: { mimeType: a.mime, data: a.data } })),
  { text: t.content },
];

@Injectable()
export class GeminiProvider implements AiProvider {
  private readonly logger = new Logger(GeminiProvider.name);

  private chat(req: AiCompletionRequest) {
    const model = new GoogleGenerativeAI(req.apiKey).getGenerativeModel({
      model: req.model,
      systemInstruction: flattenSystem(req.system),
      generationConfig: { maxOutputTokens: req.maxTokens },
    });
    const history: Content[] = req.history.slice(0, -1).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: parts(m),
    }));
    return { chat: model.startChat({ history }), last: parts(req.history[req.history.length - 1]!) };
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResult> {
    const { chat, last } = this.chat(req);
    let lastErr: unknown;
    for (const delay of BACKOFF_MS) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      try {
        const res = await chat.sendMessage(last);
        const text = res.response.text().trim();
        const usage = res.response.usageMetadata;
        const tokens = (usage?.promptTokenCount ?? 0) + (usage?.candidatesTokenCount ?? 0);
        if (!text) this.logger.warn({ model: req.model }, 'Gemini bo‘sh javob qaytardi');
        return { text: text || EMPTY_REPLY, tokens };
      } catch (err) {
        lastErr = err;
        const status = statusOf(err);
        if (status !== 503 && status !== 429) break;
      }
    }
    throw this.fail(lastErr, req.model);
  }

  async stream(
    req: AiCompletionRequest,
    onDelta: (text: string) => void,
    signal: AbortSignal,
  ): Promise<AiCompletionResult> {
    const { chat, last } = this.chat(req);
    let text = '';
    let lastErr: unknown;
    for (const delay of BACKOFF_MS) {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (signal.aborted) return { text, tokens: 0 };
      try {
        const res = await chat.sendMessageStream(last, { signal });
        for await (const chunk of res.stream) {
          const piece = chunk.text();
          if (piece) {
            text += piece;
            onDelta(piece);
          }
        }
        const usage = (await res.response).usageMetadata;
        return { text, tokens: (usage?.promptTokenCount ?? 0) + (usage?.candidatesTokenCount ?? 0) };
      } catch (err) {
        if (signal.aborted) return { text, tokens: 0 };
        lastErr = err;
        // Matn chiqa boshlagan bo'lsa qayta urinib bo'lmaydi (takrorlanadi).
        const status = statusOf(err);
        if (text || (status !== 503 && status !== 429)) break;
      }
    }
    throw this.fail(lastErr, req.model);
  }

  /** Gemini'da alohida tekshiruv yo'q — kalit birinchi savolda tekshiriladi. */
  async verifyKey(): Promise<KeyCheck> {
    return 'ok';
  }

  private fail(err: unknown, model: string) {
    const status = statusOf(err);
    this.logger.error({ err, status, model }, 'Gemini so‘rovi muvaffaqiyatsiz');
    // 401/403 ni 401 qilib qaytarmaymiz: web klient uni sessiya tugadi deb tushunadi.
    if (status === 401 || status === 403) return new AiUnavailableError(AI_MESSAGES.badKey);
    if (status === 429) return new AiUnavailableError(AI_MESSAGES.busy);
    return new AiUnavailableError(AI_MESSAGES.down);
  }
}

function statusOf(err: unknown): number | null {
  if (typeof err !== 'object' || !err) return null;
  const s = (err as { status?: unknown }).status ?? (err as { statusCode?: unknown }).statusCode;
  if (typeof s === 'number') return s;
  const m = /\[(\d{3})\s/.exec((err as { message?: string }).message ?? '');
  return m ? Number(m[1]) : null;
}
