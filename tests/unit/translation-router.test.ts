import { describe, expect, it, beforeEach, vi } from 'vitest';
import { TranslationRouter } from '../../src/background/translation-router';
import { ProviderRegistry } from '../../src/background/providers/registry';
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
