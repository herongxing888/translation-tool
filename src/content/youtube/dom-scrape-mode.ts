import { OverlayRenderer } from './overlay-renderer';
import { RollupAggregator } from './rollup-aggregator';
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

// How often we re-poll the captions while playing. Polling (not just reacting to
// DOM mutations) is what lets us detect a PAUSE during silence — no mutation
// fires when the speaker stops, but currentTime keeps advancing.
const POLL_MS = 400;
// A pause this long (no new words) ends the current sentence.
const PAUSE_SEC = 1.2;
// Force a flush after this long of unbroken speech so a monologue never strands
// the viewer with no subtitles.
const MAX_SEC = 6;

/** Watch YouTube's own caption segments, then render via OverlayRenderer.
 * Fallback when timedtext fetch fails entirely.
 *
 * ASR (auto-generated) tracks render in rollup mode: 2-3 `.caption-visual-line`
 * elements stacked, the bottom one growing word-by-word, scrolling up as new
 * lines appear. A single spoken sentence routinely wraps across two visual
 * lines. The previous implementation read only the LAST line and treated each
 * line rollover as a sentence boundary, so sentences were chopped mid-clause
 * and each half was translated in isolation ("with the gravy" → "和肉汁").
 *
 * Instead we feed every visible line to {@link RollupAggregator}, which stitches
 * the rollup windows back into a continuous transcript and segments it at
 * PAUSES (the real sentence boundary in punctuation-less ASR), not at line
 * rollovers. Each completed sentence is translated and rendered as one unit.
 */
export class DomScrapeMode {
  private observer: MutationObserver | null = null;
  private renderer: OverlayRenderer;
  private aggregator = new RollupAggregator({ pauseSec: PAUSE_SEC, maxSec: MAX_SEC });
  private translationCache = new Map<string, string>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private video: HTMLVideoElement | null = null;
  // Serialize translation requests so segments render in order; cache hits are
  // synchronous so they don't actually wait.
  private queue: Promise<void> = Promise.resolve();

  constructor(settings: Settings, private videoId: string) {
    this.renderer = new OverlayRenderer(settings.subtitleStyle);
  }

  mount(videoContainer: HTMLElement): void {
    this.renderer.mount(videoContainer);
    hideNativeCaptionsVisually();
    this.video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
    const target = document.querySelector('#movie_player') ?? document.body;
    this.observer = new MutationObserver(() => this.pump());
    this.observer.observe(target, { childList: true, subtree: true, characterData: true });
    this.pollTimer = setInterval(() => this.pump(), POLL_MS);
    this.pump();
  }

  unmount(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    for (const seg of this.aggregator.finalize()) this.enqueueTranslate(seg.text);
    this.renderer.unmount();
    restoreNativeCaptionsVisibility();
  }

  updateStyle(style: Settings['subtitleStyle']): void {
    this.renderer.updateStyle(style);
  }

  /** Read every visible caption line (newest last), not just the last one, so a
   * sentence spanning multiple rollup lines is fully captured. */
  private readAllLines(): string[] {
    const lines = document.querySelectorAll<HTMLElement>('.caption-visual-line');
    if (lines.length > 0) {
      return Array.from(lines)
        .map((l) =>
          Array.from(l.querySelectorAll<HTMLElement>('.ytp-caption-segment'))
            .map((s) => s.textContent ?? '')
            .join(' ')
            .trim(),
        )
        .filter(Boolean);
    }
    const single = Array.from(document.querySelectorAll<HTMLElement>('.ytp-caption-segment'))
      .map((s) => s.textContent ?? '')
      .join(' ')
      .trim();
    return single ? [single] : [];
  }

  private pump(): void {
    const lines = this.readAllLines();
    if (lines.length === 0) return;
    const t = this.video?.currentTime ?? 0;
    for (const seg of this.aggregator.observe({ lines, t })) {
      this.enqueueTranslate(seg.text);
    }
  }

  private enqueueTranslate(text: string): void {
    this.queue = this.queue.then(() => this.translateAndRender(text)).catch(() => {});
  }

  private async translateAndRender(text: string): Promise<void> {
    const cached = this.translationCache.get(text);
    const translation = cached ?? (await this.translateOnce(text));
    if (cached === undefined && translation) this.translationCache.set(text, translation);
    if (translation) {
      this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation });
    }
  }

  private async translateOnce(text: string): Promise<string> {
    const req: TranslateRequest = {
      kind: 'translate-text-batch',
      contentType: 'subtitle',
      requestId: `yt-live-${this.videoId}`,
      items: [{ id: 'live', text }],
      videoId: this.videoId,
    };
    try {
      const resp = (await chrome.runtime.sendMessage(req)) as TranslateTextResponse | TranslateErrorResponse;
      if (!resp.ok) {
        logger.warn('yt-live', resp.error);
        return '';
      }
      return resp.results[0]?.translation ?? '';
    } catch (e) {
      logger.warn('yt-live', 'request failed', (e as Error).message);
      return '';
    }
  }
}
