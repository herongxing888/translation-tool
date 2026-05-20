import { logger } from '../../shared/logger';
import { persistCues } from './cache-bridge';
import type { RollingTranslator } from './rolling-translator';
import type { OverlayRenderer } from './overlay-renderer';
import type { Settings } from '../../shared/settings-schema';

interface Session {
  videoId: string;
  video: HTMLVideoElement;
  renderer: OverlayRenderer;
  translator: RollingTranslator;
  settings: Settings;
}

let tickInterval: number | null = null;
let onTimeUpdate: (() => void) | null = null;
let attachedVideo: HTMLVideoElement | null = null;
let persistCounter = 0;

export function startPlaybackLoop(s: Session): void {
  // Render-on-timeupdate (fires frequently, cheap).
  onTimeUpdate = () => s.renderer.update(s.translator.lookup(s.video.currentTime));
  s.video.addEventListener('timeupdate', onTimeUpdate);
  attachedVideo = s.video;

  // Translation work loop (fixed 1Hz, independent of video frame rate).
  tickInterval = window.setInterval(async () => {
    try { await s.translator.tick(s.video.currentTime); }
    catch (e) { logger.warn('yt-monitor', 'tick failed', e); }

    // Persist every ~10 ticks (10s) to avoid pounding the bus.
    persistCounter++;
    if (persistCounter >= 10) {
      persistCounter = 0;
      persistCues(s.videoId, s.translator, s.settings.providers.subtitle).catch(() => {});
    }
  }, 1000);
}

export function stopPlaybackLoop(): void {
  if (tickInterval) { clearInterval(tickInterval); tickInterval = null; }
  if (attachedVideo && onTimeUpdate) {
    attachedVideo.removeEventListener('timeupdate', onTimeUpdate);
    onTimeUpdate = null;
    attachedVideo = null;
  }
  persistCounter = 0;
}
