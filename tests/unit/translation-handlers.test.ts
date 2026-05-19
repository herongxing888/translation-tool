import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { registerTranslationHandlers } from '../../src/background/handlers/translation-handlers';
import { MessageBus } from '../../src/background/message-bus';
import { TranslationRouter } from '../../src/background/translation-router';
import { ProviderRegistry } from '../../src/background/providers/registry';
import { CacheManager } from '../../src/background/cache-manager';
import { SettingsStore } from '../../src/background/settings-store';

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
    runtime: {
      getPlatformInfo: vi.fn(async () => ({ os: 'win' })),
    },
  };
}

let lastCache: CacheManager | null = null;

async function newRouter() {
  mockChrome();
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase('TranslationCache');
    r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
  });
  const registry = new ProviderRegistry();
  const cache = new CacheManager({ maxSizeMB: 10 });
  lastCache = cache;
  return { router: new TranslationRouter({ registry, cache, settings: new SettingsStore() }), registry };
}

describe('registerTranslationHandlers', () => {
  beforeEach(() => mockChrome());
  afterEach(async () => { await lastCache?.close(); lastCache = null; });

  it('handles translate-text-batch via the bus', async () => {
    const { router, registry } = await newRouter();
    registry.register({ id: 'bing', supports: ['text'], translateText: async (b) => b.map((t) => `ZH:${t}`) });
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const resp = await bus.dispatch({
      kind: 'translate-text-batch', contentType: 'webpage', requestId: 'r1', items: [{ id: 'a', text: 'hi' }],
    });
    expect(resp).toMatchObject({ ok: true, kind: 'translate-text-batch-result' });
  });

  it('cancel aborts an in-flight text request', async () => {
    const { router, registry } = await newRouter();
    let aborted = false;
    registry.register({
      id: 'bing',
      supports: ['text'],
      translateText: (_b, _t, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
        }) as Promise<string[]>,
    });
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const respP = bus.dispatch({
      kind: 'translate-text-batch', contentType: 'webpage', requestId: 'r2', items: [{ id: 'a', text: 'hi' }],
    });
    await new Promise((r) => setTimeout(r, 10));
    await bus.dispatch({ kind: 'cancel', requestId: 'r2' });
    const resp = await respP;
    expect(aborted).toBe(true);
    expect((resp as any).ok).toBe(false);
  });

  it('keep-alive ping is registered and returns pong', async () => {
    const { router } = await newRouter();
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const resp = await bus.dispatch({ kind: 'sw-ping' });
    expect(resp).toEqual({ ok: true, kind: 'sw-pong' });
  });
});
