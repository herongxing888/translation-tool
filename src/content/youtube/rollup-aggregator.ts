export interface RollupFrame {
  /** The .caption-visual-line texts, newest last. */
  lines: string[];
  /** Video currentTime in seconds (used to detect pauses). */
  t: number;
}

export interface CaptionSegment {
  text: string;
  startT: number;
  endT: number;
}

/**
 * Reconstructs a continuous transcript from YouTube's ASR rollup captions and
 * segments it at PAUSES, not at visual-line rollovers.
 *
 * Why: ASR rollup shows 2-3 caption lines that scroll, with the bottom line
 * growing word-by-word. A single spoken sentence routinely wraps across two
 * visual lines (e.g. "well you're here on Thanksgiving so" / "you're probably a
 * good person"). Reading only the last line and treating each rollover as a
 * sentence boundary chops sentences mid-clause and translates the halves in
 * isolation. Instead we:
 *   1. Stitch each new frame onto the running transcript by de-duplicating the
 *      overlap between the previous window's tail and the new window's head.
 *   2. Flush the pending sentence only when speech pauses (no new words for
 *      `pauseSec`), which is the real sentence boundary in punctuation-less ASR.
 */
export class RollupAggregator {
  private full: string[] = [];
  private flushedCount = 0;
  private lastGrowthT: number | null = null;
  private pendingStartT = 0;

  constructor(private opts: { pauseSec: number; maxSec?: number }) {}

  /** Feed one caption frame. Returns any segments completed by this frame. */
  observe(frame: RollupFrame): CaptionSegment[] {
    const segments: CaptionSegment[] = [];

    // A gap since the last new word, with text still pending, means the speaker
    // paused — the pending words form a complete sentence.
    if (
      this.full.length > this.flushedCount &&
      this.lastGrowthT !== null &&
      frame.t - this.lastGrowthT >= this.opts.pauseSec
    ) {
      segments.push(this.flushPending(this.lastGrowthT));
    }

    const visible = frame.lines.join(' ').split(/\s+/).filter(Boolean);
    const k = longestOverlap(this.full, visible);
    const newWords = visible.slice(k);
    if (newWords.length) {
      if (this.full.length === this.flushedCount) this.pendingStartT = frame.t;
      this.full.push(...newWords);
      this.lastGrowthT = frame.t;

      // Safety valve: a monologue that never pauses must still surface, or the
      // viewer is stranded with no subtitles. Force a flush once the pending
      // span grows past maxSec.
      if (this.opts.maxSec !== undefined && frame.t - this.pendingStartT >= this.opts.maxSec) {
        segments.push(this.flushPending(frame.t));
      }
    }

    return segments;
  }

  /** Flush any remaining buffered sentence (call when captions stop / unmount). */
  finalize(): CaptionSegment[] {
    if (this.full.length > this.flushedCount) {
      return [this.flushPending(this.lastGrowthT ?? this.pendingStartT)];
    }
    return [];
  }

  private flushPending(endT: number): CaptionSegment {
    const text = this.full.slice(this.flushedCount).join(' ');
    const seg: CaptionSegment = { text, startT: this.pendingStartT, endT };
    this.flushedCount = this.full.length;
    return seg;
  }
}

/** Largest k such that the last k words of `prev` equal the first k of `next`. */
function longestOverlap(prev: string[], next: string[]): number {
  const max = Math.min(prev.length, next.length);
  for (let k = max; k > 0; k--) {
    let match = true;
    for (let i = 0; i < k; i++) {
      if (prev[prev.length - k + i] !== next[i]) {
        match = false;
        break;
      }
    }
    if (match) return k;
  }
  return 0;
}
