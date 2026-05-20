import type { TranslationProvider, TargetLang } from './types';
import { logger } from '../../shared/logger';
import { withTimeout } from '../with-timeout';

export class FreeEngineFallback implements TranslationProvider {
  id: string;
  supports: ('text' | 'image')[] = ['text'];

  constructor(
    private primary: TranslationProvider,
    private secondary: TranslationProvider,
    private tertiary?: TranslationProvider,
    private perProviderTimeoutMs = 30_000,
  ) {
    this.id = `free-fallback(${primary.id},${secondary.id})`;
  }

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    let e1: Error;
    try {
      return await withTimeout(
        this.primary.translateText(batch, targetLang, signal),
        this.perProviderTimeoutMs,
        this.primary.id,
      );
    } catch (err) {
      e1 = err as Error;
      logger.warn('free-fallback', `primary ${this.primary.id} failed, trying ${this.secondary.id}`, e1);
    }

    let e2: Error;
    try {
      return await withTimeout(
        this.secondary.translateText(batch, targetLang, signal),
        this.perProviderTimeoutMs,
        this.secondary.id,
      );
    } catch (err) {
      e2 = err as Error;
      logger.warn('free-fallback', `secondary ${this.secondary.id} failed`, e2);
    }

    if (this.tertiary) {
      try {
        return await withTimeout(
          this.tertiary.translateText(batch, targetLang, signal),
          this.perProviderTimeoutMs,
          this.tertiary.id,
        );
      } catch (err) {
        const e3 = err as Error;
        throw new Error(
          `all providers failed: ${this.primary.id}=${e1.message}; ${this.secondary.id}=${e2!.message}; ${this.tertiary.id}=${e3.message}`,
        );
      }
    }

    throw new Error(
      `both free engines failed: ${this.primary.id}=${e1.message}; ${this.secondary.id}=${e2!.message}`,
    );
  }
}
