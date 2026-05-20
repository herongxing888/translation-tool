import { logger } from '../../shared/logger';
import type { RollingTranslator } from './rolling-translator';

export async function getCachedCues(videoId: string): Promise<{
  cues: Array<{ start: number; dur: number; original: string; translation: string }>;
} | null> {
  try {
    const resp = await chrome.runtime.sendMessage({ kind: 'get-youtube-cache', videoId });
    return resp?.entry ?? null;
  } catch (e) { logger.debug('yt-cache', 'get failed', e); return null; }
}

export async function persistCues(videoId: string, translator: RollingTranslator, providerId: string): Promise<void> {
  const cues = translator.exportTranslated().map((c) => ({
    start: c.start, dur: c.dur, original: c.text, translation: c.translation,
  }));
  if (cues.length === 0) return;
  try {
    await chrome.runtime.sendMessage({ kind: 'put-youtube-cache', videoId, providerId, cues });
  } catch (e) { logger.debug('yt-cache', 'persist failed', e); }
}
