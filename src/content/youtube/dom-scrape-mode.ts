import { OverlayRenderer } from './overlay-renderer';
import type { Settings } from '../../shared/settings-schema';
import { logger } from '../../shared/logger';
import type { TranslateRequest, TranslateTextResponse, TranslateErrorResponse } from '../../shared/messages';

// We must keep the native caption rendered (it's our data source via MutationObserver),
// but visually hide it so our bilingual overlay doesn't get a duplicate English line below.
const HIDE_STYLE_ID = 'tt-hide-native-cc';

function hideNativeCaptionsVisually(): void {
  if (document.getElementById(HIDE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = HIDE_STYLE_ID;
  style.textContent = `.caption-window, .ytp-caption-window-container { opacity: 0 !important; }`;
  document.head.appendChild(style);
}

function restoreNativeCaptionsVisibility(): void {
  document.getElementById(HIDE_STYLE_ID)?.remove();
}

/** Watch YouTube's own caption segments, send each new line to background for translation,
 *  then render via OverlayRenderer. Fallback when timedtext fetch fails entirely.
 */
export class DomScrapeMode {
  private observer: MutationObserver | null = null;
  private renderer: OverlayRenderer;
  private translationCache = new Map<string, string>(); // englishText → translation
  private inFlight = new Set<string>();
  private lastShownText = '';

  constructor(settings: Settings, private videoId: string) {
    this.renderer = new OverlayRenderer(settings.subtitleStyle);
  }

  mount(videoContainer: HTMLElement): void {
    this.renderer.mount(videoContainer);
    hideNativeCaptionsVisually();
    const target = document.querySelector('#movie_player') ?? document.body;
    this.observer = new MutationObserver(() => this.tick());
    this.observer.observe(target, { childList: true, subtree: true, characterData: true });
    this.tick();
  }

  unmount(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.renderer.unmount();
    restoreNativeCaptionsVisibility();
  }

  updateStyle(style: Settings['subtitleStyle']): void {
    this.renderer.updateStyle(style);
  }

  private tick(): void {
    const segs = document.querySelectorAll<HTMLElement>('.ytp-caption-segment');
    const text = Array.from(segs).map((s) => s.textContent ?? '').join(' ').trim();
    if (!text || text === this.lastShownText) return;
    this.lastShownText = text;

    const cached = this.translationCache.get(text);
    if (cached) {
      this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: cached });
      return;
    }

    // Show original immediately + loading placeholder for translation.
    this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: '…' });
    this.requestTranslation(text);
  }

  private async requestTranslation(text: string): Promise<void> {
    if (this.inFlight.has(text)) return;
    this.inFlight.add(text);
    try {
      const req: TranslateRequest = {
        kind: 'translate-text-batch',
        contentType: 'subtitle',
        requestId: `yt-live-${Date.now()}`,
        items: [{ id: 'live', text }],
        videoId: this.videoId,
      };
      const resp = (await chrome.runtime.sendMessage(req)) as TranslateTextResponse | TranslateErrorResponse;
      if (!resp.ok) { logger.warn('yt-live', resp.error); return; }
      const translation = resp.results[0]?.translation ?? '';
      this.translationCache.set(text, translation);
      // Only update if the user hasn't moved on to a new line.
      if (this.lastShownText === text) {
        this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation });
      }
    } finally {
      this.inFlight.delete(text);
    }
  }
}
