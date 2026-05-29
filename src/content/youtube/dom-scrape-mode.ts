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

// Sentence-final punctuation (Latin + CJK).
const SENTENCE_END = /[.!?。！？]\s*$/;

// Wait this long after the latest text change before flushing. ASR streams the
// current sentence word-by-word; the natural sentence pause is ~1-1.5s, so a
// settled text usually means the speaker finished a thought.
const STABLE_MS = 1500;
// Hard cap. If the speaker never pauses long enough to flush, force a flush
// after this duration so the viewer isn't stranded with stale subtitles.
const MAX_WAIT_MS = 5000;
// How often we re-check stability while a buffer is open.
const CHECK_INTERVAL_MS = 400;

/** Watch YouTube's own caption segments, then render via OverlayRenderer.
 * Fallback when timedtext fetch fails entirely.
 *
 * ASR (auto-generated) tracks update word-by-word and use rollup mode (multiple
 * `.caption-visual-line` shown simultaneously). We only read the LAST line so
 * the original stays short. Translating each intermediate growth fragment
 * ("oh man i" alone) gives incoherent output, so we BUFFER the growing text:
 *
 *  - Buffer updates as the DOM text grows; we don't translate yet
 *  - Flush triggers (whichever first):
 *      1. Text ends with sentence-final punctuation (. ! ? 。！？)
 *      2. Text has been unchanged for STABLE_MS (speaker paused)
 *      3. Buffer has been open for MAX_WAIT_MS (speaker never pauses)
 *      4. Visible line changed to something NOT a prefix of buffer (YouTube
 *         rolled forward to a new sentence — flush the old one eagerly)
 *  - Only one request is in flight; cache hits render synchronously
 */
export class DomScrapeMode {
  private observer: MutationObserver | null = null;
  private renderer: OverlayRenderer;
  private translationCache = new Map<string, string>();
  private pendingText = '';
  private lastChangeTime = 0;
  private lastFlushTime = 0;
  private checkTimer: ReturnType<typeof setTimeout> | null = null;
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
    this.lastFlushTime = Date.now();
    this.tick();
  }

  unmount(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.checkTimer) {
      clearTimeout(this.checkTimer);
      this.checkTimer = null;
    }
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

    // If new text is NOT an extension of the current buffer, YouTube rolled
    // forward to a new sentence. The previous buffer was a "complete" sentence
    // — eagerly flush it before adopting the new one, or we lose it forever.
    if (this.pendingText && !text.startsWith(this.pendingText)) {
      void this.flush(this.pendingText);
    }

    this.pendingText = text;
    this.lastChangeTime = Date.now();

    // Cache hit on the current text — render the pair immediately so the
    // viewer sees Chinese matching English even before any further wait.
    const cached = this.translationCache.get(text);
    if (cached !== undefined) {
      this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: cached || '' });
      this.lastFlushTime = Date.now();
      return;
    }

    this.scheduleStabilityCheck();
  }

  private scheduleStabilityCheck(): void {
    if (this.checkTimer) return;
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null;
      this.maybeFlush();
    }, CHECK_INTERVAL_MS);
  }

  private maybeFlush(): void {
    const text = this.pendingText;
    if (!text || this.translationCache.has(text)) return;
    const now = Date.now();
    const elapsedSinceChange = now - this.lastChangeTime;
    const elapsedSinceFlush = now - this.lastFlushTime;
    const ready =
      SENTENCE_END.test(text) ||
      elapsedSinceChange >= STABLE_MS ||
      elapsedSinceFlush >= MAX_WAIT_MS;
    if (ready) {
      void this.flush(text);
    } else {
      this.scheduleStabilityCheck();
    }
  }

  private async flush(text: string): Promise<void> {
    if (this.inFlight) return;
    if (!text || this.translationCache.has(text)) return;
    this.inFlight = true;
    try {
      const translation = await this.translateOnce(text);
      if (translation) {
        this.translationCache.set(text, translation);
        // Render this pair atomically (english + chinese). The user sees the
        // most recently TRANSLATED sentence, not a stale english with a "…".
        this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation });
        this.lastFlushTime = Date.now();
      }
    } finally {
      this.inFlight = false;
      // If pendingText evolved during translation and still has no cache, the
      // next stability window applies to it. Re-arm the check.
      if (this.pendingText && !this.translationCache.has(this.pendingText)) {
        this.scheduleStabilityCheck();
      }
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
