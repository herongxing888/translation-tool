import { describe, expect, it, beforeEach, vi } from 'vitest';
import { TranslationRouter } from '../../src/background/translation-router';
import { ProviderRegistry } from '../../src/background/providers/registry';
import { ProviderRegistry as _PR } from '../../src/background/providers/registry';
import { CacheManager } from '../../src/background/cache-manager';
import { SettingsStore } from '../../src/background/settings-store';
import type { TranslationProvider } from '../../src/background/providers/types';

function mockChrome() {
  const state: Record<string, unknown> = {};
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (k: string) => ({ [k]: state[k] })),
        set: vi.fn(async (o: Record<string, unknown>) => { Object.assign(state, o); }),
      },
      onChanged: { addListener: () => {} },
    },
  };
}

describe('TranslationRouter', () => {
  beforeEach(async () => {
    mockChrome();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
  });

  it('routes text-batch to webpage provider and returns results', async () => {
    const registry = new ProviderRegistry();
    const fake: TranslationProvider = {
      id: 'bing',
      supports: ['text'],
      translateText: async (b) => b.map((t) => `ZH:${t}`),
    };
    registry.register(fake);
    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: new SettingsStore(),
    });

    const result = await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }, { id: '2', text: 'world' }],
    });

    expect(result.results).toEqual([
      { id: '1', translation: 'ZH:hello' },
      { id: '2', translation: 'ZH:world' },
    ]);
  });

  it('serves cached results without calling provider', async () => {
    const registry = new ProviderRegistry();
    const spy = vi.fn(async (b: string[]) => b.map((t) => `ZH:${t}`));
    registry.register({ id: 'bing', supports: ['text'], translateText: spy });
    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: new SettingsStore(),
    });

    await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }],
    });
    spy.mockClear();
    const second = await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }],
    });
    expect(spy).not.toHaveBeenCalled();
    expect(second.results[0].translation).toBe('ZH:hello');
  });
});

describe('TranslationRouter LLM tertiary fallback', () => {
  beforeEach(async () => {
    mockChrome();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
  });

  it('uses deepseek as tertiary when both free engines fail and deepseek key is set', async () => {
    const registry = new ProviderRegistry();

    const bingTranslate = vi.fn(async () => { throw new Error('bing down'); });
    const googleTranslate = vi.fn(async () => { throw new Error('google down'); });
    const deepseekTranslate = vi.fn(async (b: string[]) => b.map((t) => `DS:${t}`));

    registry.register({ id: 'bing', supports: ['text'], translateText: bingTranslate });
    registry.register({ id: 'google-free', supports: ['text'], translateText: googleTranslate });
    registry.register({ id: 'deepseek', supports: ['text'], translateText: deepseekTranslate });

    const store = new SettingsStore();
    await store.update({
      providers: { webpage: 'bing', subtitle: 'bing', image: 'deepseek-vl' },
      apiKeys: { deepseek: 'sk-test-key' },
      freeEngineFallback: { primary: 'bing', secondary: 'google-free' },
    } as any);

    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: store,
    });

    const result = await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'tertiary-fallback-test' }],
    });

    expect(deepseekTranslate).toHaveBeenCalled();
    expect(result.results[0].translation).toBe('DS:tertiary-fallback-test');
  });
});

describe('TranslationRouter.translateImage throttle', () => {
  it('limits concurrent VLM calls to 2', async () => {
    mockChrome();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
    });

    let active = 0;
    let peak = 0;
    const registry = new _PR();
    registry.register({
      id: 'deepseek-vl',
      supports: ['image'],
      translateText: async () => { throw new Error('not supported'); },
      translateImage: async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 50));
        active--;
        return 'ok';
      },
    });
    // Override default settings so providers.image is deepseek-vl
    const store = new SettingsStore();
    await store.update({ providers: { webpage: 'bing', subtitle: 'bing', image: 'deepseek-vl' } } as any);

    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: store,
    });

    await Promise.all(Array.from({ length: 5 }, (_, i) =>
      router.translateImage({ dataUrl: `data:img${i}`, imageBytesHashHint: `h${i}` }),
    ));
    expect(peak).toBeLessThanOrEqual(2);
  });
});
