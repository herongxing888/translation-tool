import type { CacheManager } from './cache-manager';
import type { SettingsStore } from './settings-store';
import type { ProviderRegistry } from './providers/registry';
import { textCacheKey } from '../shared/hash';
import { logger } from '../shared/logger';
import type { TextBatchItem } from '../shared/messages';
import { FreeEngineFallback } from './providers/free-engine-fallback';

const MAX_IMAGE_CONCURRENCY = 2;

interface TextRequest {
  contentType: 'webpage' | 'subtitle';
  items: TextBatchItem[];
  videoId?: string;
  signal?: AbortSignal;
}

interface TextResponse {
  results: { id: string; translation: string }[];
}

interface ImageRequest {
  dataUrl: string;
  imageBytesHashHint?: string;
  signal?: AbortSignal;
}

interface ImageResponse {
  translation: string;
}

export class TranslationRouter {
  private imageActive = 0;
  private imageQueue: Array<() => void> = [];

  constructor(
    private deps: {
      registry: ProviderRegistry;
      cache: CacheManager;
      settings: SettingsStore;
    },
  ) {}

  private async acquireImageSlot(): Promise<void> {
    if (this.imageActive < MAX_IMAGE_CONCURRENCY) {
      this.imageActive++;
      return;
    }
    await new Promise<void>((resolve) => this.imageQueue.push(resolve));
    this.imageActive++;
  }

  private releaseImageSlot(): void {
    this.imageActive--;
    const next = this.imageQueue.shift();
    if (next) next();
  }

  private async resolveProvider(providerId: string): Promise<import('./providers/types').TranslationProvider> {
    const settings = await this.deps.settings.get();
    const fb = settings.freeEngineFallback;
    if (providerId === fb.primary && this.deps.registry.has(fb.secondary) && providerId !== fb.secondary) {
      const primary = this.deps.registry.get(fb.primary);
      const secondary = this.deps.registry.get(fb.secondary);

      const LLM_FALLBACK_PREFERENCE = ['deepseek', 'kimi'] as const;
      let tertiary: import('./providers/types').TranslationProvider | undefined;
      for (const id of LLM_FALLBACK_PREFERENCE) {
        if (settings.apiKeys[id] && this.deps.registry.has(id)) {
          tertiary = this.deps.registry.get(id);
          break;
        }
      }

      return new FreeEngineFallback(primary, secondary, tertiary);
    }
    return this.deps.registry.get(providerId);
  }

  async translateTextBatch(req: TextRequest): Promise<TextResponse> {
    const settings = await this.deps.settings.get();
    const providerId = settings.providers[req.contentType];
    const provider = await this.resolveProvider(providerId);

    if (!provider.supports.includes('text')) {
      throw new Error(`Provider "${providerId}" does not support text translation`);
    }

    // 1. Check cache per item.
    const keys = await Promise.all(
      req.items.map((it) => textCacheKey(it.text, 'zh-CN', providerId)),
    );
    const cached: (string | undefined)[] = await Promise.all(
      keys.map((k) => this.deps.cache.getText(k).then((e) => e?.translation)),
    );

    // 2. Build batch for cache misses.
    const missIdx: number[] = [];
    const missTexts: string[] = [];
    cached.forEach((c, i) => {
      if (c === undefined) {
        missIdx.push(i);
        missTexts.push(req.items[i].text);
      }
    });

    // 3. Call provider for misses.
    let fresh: string[] = [];
    if (missTexts.length > 0) {
      if (req.signal?.aborted) {
        // eslint-disable-next-line no-console
        console.warn('[TT:router] signal already aborted before provider call', {
          contentType: req.contentType,
          itemCount: missTexts.length,
          reason: req.signal.reason,
        });
      }
      req.signal?.throwIfAborted();
      logger.info('router', `translating ${missTexts.length} items via ${providerId}`);
      fresh = await provider.translateText(missTexts, 'zh-CN', req.signal);
    }

    // 4. Write misses to cache.
    await Promise.all(
      missIdx.map((i, j) =>
        this.deps.cache.putText(keys[i], {
          original: req.items[i].text,
          translation: fresh[j],
          providerId,
        }),
      ),
    );

    // 5. Best-effort eviction sweep (don't block on it).
    this.deps.cache.evictIfNeeded().catch((e) => logger.warn('router', 'eviction failed', e));

    // 6. Assemble final results in input order.
    const results = req.items.map((it, i) => ({
      id: it.id,
      translation: cached[i] ?? fresh[missIdx.indexOf(i)],
    }));
    return { results };
  }

  async translateImage(req: ImageRequest): Promise<ImageResponse> {
    await this.acquireImageSlot();
    try {
      const settings = await this.deps.settings.get();
      const providerId = settings.providers.image;
      const provider = this.deps.registry.get(providerId);
      if (!provider.translateImage) {
        throw new Error(`Provider "${providerId}" does not support image translation`);
      }

      // Cache by hint hash if provided; else just call (caller is responsible for hashing).
      if (req.imageBytesHashHint) {
        const hit = await this.deps.cache.getImage(req.imageBytesHashHint);
        if (hit) return { translation: hit.translation };
      }

      const translation = await provider.translateImage(req.dataUrl, 'zh-CN', req.signal);

      if (req.imageBytesHashHint) {
        await this.deps.cache.putImage(req.imageBytesHashHint, { translation, providerId });
        this.deps.cache.evictIfNeeded().catch((e) => logger.warn('router', 'eviction failed', e));
      }

      return { translation };
    } finally {
      this.releaseImageSlot();
    }
  }
}
