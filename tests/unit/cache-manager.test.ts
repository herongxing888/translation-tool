import { describe, expect, it, beforeEach } from 'vitest';
import { CacheManager } from '../../src/background/cache-manager';

describe('CacheManager', () => {
  let cache: CacheManager;

  beforeEach(async () => {
    // fake-indexeddb gives a fresh DB per test process; clean DB by deleting it.
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('TranslationCache');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    cache = new CacheManager({ maxSizeMB: 1 });
  });

  it('returns undefined for unknown text key', async () => {
    expect(await cache.getText('nonexistent')).toBeUndefined();
  });

  it('round-trips a text entry', async () => {
    await cache.putText('abc', { original: 'Hello', translation: '你好', providerId: 'bing' });
    const got = await cache.getText('abc');
    expect(got?.translation).toBe('你好');
    expect(got?.original).toBe('Hello');
  });

  it('updates lastAccess on read', async () => {
    await cache.putText('k1', { original: 'A', translation: 'B', providerId: 'bing' });
    const first = await cache.getText('k1');
    await new Promise((r) => setTimeout(r, 10));
    await cache.getText('k1');
    const second = await cache.getText('k1');
    expect(second!.lastAccess).toBeGreaterThanOrEqual(first!.lastAccess);
  });

  it('stores YouTube video cues by videoId', async () => {
    await cache.putYouTube('vid123', {
      providerId: 'bing',
      cues: [{ start: 0, dur: 2, original: 'Hi', translation: '嗨' }],
    });
    const got = await cache.getYouTube('vid123');
    expect(got?.cues).toHaveLength(1);
    expect(got?.cues[0].translation).toBe('嗨');
    expect(got?.cues[0].dur).toBe(2);
  });

  it('stores and retrieves image cache by hash', async () => {
    await cache.putImage('imghash', { translation: 'translated text', providerId: 'deepseek-vl' });
    const got = await cache.getImage('imghash');
    expect(got?.translation).toBe('translated text');
  });
});

describe('CacheManager.evictIfNeeded', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('TranslationCache');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it('evicts oldest text entries when over budget', async () => {
    // Use tiny budget so even small entries trigger eviction.
    const tinyCache = new CacheManager({ maxSizeMB: 0.0001 }); // ~100 bytes
    await tinyCache.putText('k1', { original: 'a'.repeat(50), translation: 'b'.repeat(50), providerId: 'bing' });
    await new Promise((r) => setTimeout(r, 5));
    await tinyCache.putText('k2', { original: 'c'.repeat(50), translation: 'd'.repeat(50), providerId: 'bing' });
    await new Promise((r) => setTimeout(r, 5));
    await tinyCache.putText('k3', { original: 'e'.repeat(50), translation: 'f'.repeat(50), providerId: 'bing' });

    await tinyCache.evictIfNeeded();

    // k1 (oldest) should be evicted first
    expect(await tinyCache.getText('k1')).toBeUndefined();
    // k3 (newest) should still be there
    expect(await tinyCache.getText('k3')).toBeDefined();
  });
});
