import { describe, expect, it, beforeEach, vi } from 'vitest';
import { registerYouTubeCacheHandlers } from '../../src/background/handlers/youtube-cache-handler';
import { MessageBus } from '../../src/background/message-bus';
import { CacheManager } from '../../src/background/cache-manager';

beforeEach(async () => {
  (globalThis as any).chrome = {
    storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) }, onChanged: { addListener: () => {} } },
  };
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase('TranslationCache');
    r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
  });
});

describe('registerYouTubeCacheHandlers', () => {
  it('round-trips put-youtube-cache then get-youtube-cache', async () => {
    const bus = new MessageBus();
    const cache = new CacheManager({ maxSizeMB: 10 });
    registerYouTubeCacheHandlers(bus, cache);

    await bus.dispatch({
      kind: 'put-youtube-cache',
      videoId: 'vid42',
      providerId: 'bing',
      cues: [{ start: 1, dur: 2, original: 'Hi', translation: '嗨' }],
    });
    const resp = await bus.dispatch({ kind: 'get-youtube-cache', videoId: 'vid42' });
    expect((resp as any).entry?.cues?.[0].translation).toBe('嗨');
  });

  it('get-youtube-cache returns null entry when nothing cached', async () => {
    const bus = new MessageBus();
    const cache = new CacheManager({ maxSizeMB: 10 });
    registerYouTubeCacheHandlers(bus, cache);
    const resp = await bus.dispatch({ kind: 'get-youtube-cache', videoId: 'nonexistent' });
    expect((resp as any).entry).toBeUndefined();
  });
});
