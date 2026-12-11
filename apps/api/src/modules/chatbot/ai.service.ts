import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { type AiConfig, AiConfigService } from '../platform/ai-config.service';
import { AI_MESSAGES, AiUnavailableError } from './ai-unavailable';
import {
  AI_PROVIDERS,
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiProviderRegistry,
  type AiSystem,
  type AiTurn,
} from './providers/ai-provider';

export type ReadyAiConfig = AiConfig & { apiKey: string };

/**
 * Yordamchi javobi uchun minimal token: yangi modellarda fikrlash ham shu
 * chegaraga kiradi — kichik qiymat javobni yarmida uzib qo'yadi.
 */
const MIN_MAX_TOKENS = 2000;

/** Sozlamalardan provayderni tanlaydi va chaqiradi; har qanday nosozlik — 503. */
@Injectable()
export class AiService implements OnModuleInit {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly config: AiConfigService,
    @Inject(AI_PROVIDERS) private readonly providers: AiProviderRegistry,
  ) {}

  onModuleInit() {
    this.config.useVerifier((provider, apiKey, model) => this.providers[provider].verifyKey(apiKey, model));
  }

  /** Joriy sozlama (kalit bo'lmasa ham) — holat ko'rsatish uchun. */
  resolve(): Promise<AiConfig> {
    return this.config.resolve();
  }

  /** Kalit yo'q bo'lsa hech narsa yozilmasidan oldin 503. */
  async ready(message: string = AI_MESSAGES.notConfigured): Promise<ReadyAiConfig> {
    const cfg = await this.config.resolve();
    if (!cfg.apiKey) throw new AiUnavailableError(message);
    return cfg as ReadyAiConfig;
  }

  private request(cfg: ReadyAiConfig, system: string | AiSystem, history: AiTurn[]): AiCompletionRequest {
    return {
      apiKey: cfg.apiKey,
      model: cfg.model,
      maxTokens: Math.max(cfg.maxTokens, MIN_MAX_TOKENS),
      effort: 'low',
      system,
      history,
    };
  }

  async complete(cfg: ReadyAiConfig, system: string | AiSystem, history: AiTurn[]): Promise<AiCompletionResult> {
    try {
      return await this.providers[cfg.provider].complete(this.request(cfg, system, history));
    } catch (err) {
      throw this.wrap(err, cfg);
    }
  }

  async stream(
    cfg: ReadyAiConfig,
    system: AiSystem,
    history: AiTurn[],
    onDelta: (text: string) => void,
    signal: AbortSignal,
  ): Promise<AiCompletionResult> {
    try {
      return await this.providers[cfg.provider].stream(this.request(cfg, system, history), onDelta, signal);
    } catch (err) {
      throw this.wrap(err, cfg);
    }
  }

  private wrap(err: unknown, cfg: AiConfig): AiUnavailableError {
    if (err instanceof AiUnavailableError) return err;
    this.logger.error({ err, provider: cfg.provider }, 'AI provayder xatosi');
    return new AiUnavailableError(AI_MESSAGES.down);
  }
}
