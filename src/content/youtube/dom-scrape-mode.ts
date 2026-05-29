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
 *
 * ASR (auto-generated) tracks update word-by-word and use rollup mode (multiple
 * `.caption-visual-line` shown simultaneously). We only read the LAST line so the
 * original stays short. To translate without overloading Bing:
 *  - At most ONE request in flight at a time
 *  - While in flight, further caption updates only mark `pendingText`
 *  - When response arrives, render it (if still current) and immediately fire a
 *    new request for the latest `pendingText` (if changed during in-flight)
 *  - On cache hit, render synchronously without a network call
 */
export class DomScrapeMode {
  private observer: MutationObserver | null = null;
  private renderer: OverlayRenderer;
  private translationCache = new Map<string, string>();
  private pendingText = '';
  private inFlight = false;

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

  private readCurrentText(): string {
    // Rollup mode: take only the LAST visual line (newest). For non-rollup
    // (single-window) tracks, segments inside one line still join correctly.
    const lines = document.querySelectorAll<HTMLElement>('.caption-visual-line');
    if (lines.length > 0) {
      const last = lines[lines.length - 1];
      return Array.from(last.querySelectorAll<HTMLElement>('.ytp-caption-segment'))
        .map((s) => s.textContent ?? '')
        .join(' ')
        .trim();
    }
    return Array.from(document.querySelectorAll<HTMLElement>('.ytp-caption-segment'))
      .map((s) => s.textContent ?? '')
      .join(' ')
      .trim();
  }

  private tick(): void {
    const text = this.readCurrentText();
    if (!text || text === this.pendingText) return;
    this.pendingText = text;

    // Cache hit — render the new pair immediately.
    const cached = this.translationCache.get(text);
    if (cached !== undefined) {
      this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: cached || '' });
      return;
    }

    // No cached translation. Don't change what's on screen yet — leave the
    // last-translated pair visible so the user keeps reading something coherent
    // (translations are "one step behind", like normal subtitles). Trigger the
    // pump to translate this new text in the background.
    if (!this.inFlight) void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.inFlight) return;
    let text = this.pendingText;
    if (!text || this.translationCache.has(text)) return;
    this.inFlight = true;
    try {
      while (text && !this.translationCache.has(text)) {
        const translation = await this.translateOnce(text);
        // Cache only successful translations; an empty result usually means
        // upstream failure and we want a retry on the next caption tick.
        if (translation) {
          this.translationCache.set(text, translation);
          // Render this pair atomically (english + chinese) regardless of whether
          // pendingText has moved on. The user sees the most recently TRANSLATED
          // sentence, not a stale english with a pending "…".
          this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation });
        }
        // Pick up whatever's newest now and translate that next.
        text = this.pendingText;
      }
    } finally {
      this.inFlight = false;
    }
  }

  private async translateOnce(text: string): Promise<string> {
    const req: TranslateRequest = {
      kind: 'translate-text-batch',
      contentType: 'subtitle',
      requestId: `yt-live-${Date.now()}`,
      items: [{ id: 'live', text }],
      videoId: this.videoId,
    };
    try {
      const resp = (await chrome.runtime.sendMessage(req)) as TranslateTextResponse | TranslateErrorResponse;
      if (!resp.ok) { logger.warn('yt-live', resp.error); return ''; }
      return resp.results[0]?.translation ?? '';
    } catch (e) {
      logger.warn('yt-live', 'request failed', (e as Error).message);
      return '';
    }
  }
}
