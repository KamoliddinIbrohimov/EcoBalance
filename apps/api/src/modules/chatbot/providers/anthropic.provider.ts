import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';

import { AI_MESSAGES, AiUnavailableError } from '../ai-unavailable';
import {
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiProvider,
  type AiTurn,
  EMPTY_REPLY,
  type KeyCheck,
} from './ai-provider';

/** Rasm → image bloki, PDF → document bloki; matn oxirida. */
function toMessage(t: AiTurn): Anthropic.MessageParam {
  if (!t.attachments?.length) return { role: t.role, content: t.content };
  const blocks: Anthropic.ContentBlockParam[] = t.attachments.map((a) =>
    a.mime === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data } }
      : {
          type: 'image',
          source: { type: 'base64', media_type: a.mime as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif', data: a.data },
        },
  );
  return { role: t.role, content: [...blocks, { type: 'text', text: t.content }] };
}

/** Qoidalar + mavzular konteksti keshlanadi (cache_control) — har savolda qayta to'lanmaydi. */
function toSystem(system: AiCompletionRequest['system']): string | Anthropic.TextBlockParam[] {
  if (typeof system === 'string') return system;
  const blocks: Anthropic.TextBlockParam[] = [{ type: 'text', text: system.rules }];
  if (system.context) blocks.push({ type: 'text', text: system.context, cache_control: { type: 'ephemeral' } });
  else blocks[0]!.cache_control = { type: 'ephemeral' };
  if (system.extra) blocks.push({ type: 'text', text: system.extra });
  return blocks;
}

/** effort parametri faqat yangi modellarda bor (Sonnet 4.5 / Haiku 4.5 da 400 beradi). */
const EFFORT_MODELS = /^claude-(opus-4-[5-9]|sonnet-4-6|opus-5|sonnet-5|haiku-5|fable|mythos)/;

function params(req: AiCompletionRequest) {
  return {
    model: req.model,
    max_tokens: req.maxTokens,
    system: toSystem(req.system),
    messages: req.history.map(toMessage),
    ...(req.effort && EFFORT_MODELS.test(req.model) ? { output_config: { effort: req.effort } } : {}),
  };
}

@Injectable()
export class AnthropicProvider implements AiProvider {
  private readonly logger = new Logger(AnthropicProvider.name);

  private client(apiKey: string) {
    // Kalit SA UI'dan istalgan payt o'zgarishi mumkin — klient har so'rovda yaratiladi.
    return new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
  }

  async complete(req: AiCompletionRequest): Promise<AiCompletionResult> {
    try {
      const res = await this.client(req.apiKey).messages.create(params(req));
      const text = res.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('\n')
        .trim();
      const tokens = res.usage.input_tokens + res.usage.output_tokens;
      if (res.stop_reason === 'refusal') return { text, tokens, refused: true };
      if (!text) this.logger.warn({ model: req.model, stop: res.stop_reason }, 'Anthropic bo‘sh javob qaytardi');
      return { text: text || EMPTY_REPLY, tokens };
    } catch (err) {
      throw this.mapError(err, req.model);
    }
  }

  async stream(
    req: AiCompletionRequest,
    onDelta: (text: string) => void,
    signal: AbortSignal,
  ): Promise<AiCompletionResult> {
    let text = '';
    try {
      const stream = this.client(req.apiKey).messages.stream(params(req), { signal });
      for await (const ev of stream) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
          text += ev.delta.text;
          onDelta(ev.delta.text);
        }
      }
      const final = await stream.finalMessage();
      const tokens = final.usage.input_tokens + final.usage.output_tokens;
      return { text, tokens, refused: final.stop_reason === 'refusal' };
    } catch (err) {
      if (signal.aborted) return { text, tokens: 0 };
      throw this.mapError(err, req.model);
    }
  }

  async verifyKey(apiKey: string, model: string): Promise<KeyCheck> {
    try {
      await new Anthropic({ apiKey, timeout: 15_000, maxRetries: 1 }).models.retrieve(model);
      return 'ok';
    } catch (err) {
      // kalitning o'zi emas — faqat turi, uzunligi va provayder javobi logga yoziladi
      this.logger.warn(
        {
          status: (err as { status?: number }).status ?? null,
          reason: err instanceof Error ? err.message.slice(0, 300) : String(err),
          keyKind: /^sk-ant-[a-z]+/.exec(apiKey)?.[0] ?? 'unknown',
          keyLength: apiKey.length,
          nonAscii: /[^\x21-\x7e]/.test(apiKey),
          model,
        },
        'Anthropic kaliti tekshiruvdan o‘tmadi',
      );
      if (err instanceof Anthropic.AuthenticationError) return 'invalid';
      if (err instanceof Anthropic.PermissionDeniedError || err instanceof Anthropic.NotFoundError) return 'no-model';
      return 'unreachable';
    }
  }

  private mapError(err: unknown, model: string): AiUnavailableError {
    if (err instanceof AiUnavailableError) return err;
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      return new AiUnavailableError(AI_MESSAGES.badKey);
    }
    if (err instanceof Anthropic.RateLimitError) return new AiUnavailableError(AI_MESSAGES.busy);
    this.logger.error({ err, model }, 'Anthropic so‘rovi muvaffaqiyatsiz');
    return new AiUnavailableError(AI_MESSAGES.down);
  }
}
