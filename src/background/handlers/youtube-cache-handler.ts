import type { MessageBus } from '../message-bus';
import type { CacheManager, YouTubeCue } from '../cache-manager';
import { logger } from '../../shared/logger';

export function registerYouTubeCacheHandlers(bus: MessageBus, cache: CacheManager): void {
  bus.register('get-youtube-cache', async (msg: { videoId: string }) => {
    const entry = await cache.getYouTube(msg.videoId);
    return { ok: true, kind: 'youtube-cache', entry };
  });

  bus.register('put-youtube-cache', async (msg: { videoId: string; providerId: string; cues: YouTubeCue[] }) => {
    await cache.putYouTube(msg.videoId, { cues: msg.cues, providerId: msg.providerId });
    cache.evictIfNeeded().catch((e) => logger.warn('yt-cache', 'eviction failed', e));
    return { ok: true, kind: 'youtube-cache-put' };
  });
}
