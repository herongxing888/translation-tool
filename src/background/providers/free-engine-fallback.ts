import type { TranslationProvider, TargetLang } from './types';
import { logger } from '../../shared/logger';
import { withTimeout } from '../with-timeout';

export class FreeEngineFallback implements TranslationProvider {
  id: string;
  supports: ('text' | 'image')[] = ['text'];

  constructor(
    private primary: TranslationProvider,
    private secondary: TranslationProvider,
    private perProviderTimeoutMs = 30_000,
  ) {
    this.id = `free-fallback(${primary.id},${secondary.id})`;
  }

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    try {
      return await withTimeout(
        this.primary.translateText(batch, targetLang, signal),
        this.perProviderTimeoutMs,
        this.primary.id,
      );
    } catch (e1) {
      logger.warn('free-fallback', `primary ${this.primary.id} failed, trying ${this.secondary.id}`, e1);
      try {
        return await withTimeout(
          this.secondary.translateText(batch, targetLang, signal),
          this.perProviderTimeoutMs,
          this.secondary.id,
        );
      } catch (e2) {
        throw new Error(
          `both free engines failed: ${this.primary.id}=${(e1 as Error).message}; ${this.secondary.id}=${(e2 as Error).message}`,
        );
      }
    }
  }
}
