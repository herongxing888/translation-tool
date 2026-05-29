import type { Cue } from './timedtext-fetcher';
import { logger } from '../../shared/logger';

export interface TranslatedCue extends Cue {
  id: string;
  translation: string;
}

export interface RollingOpts {
  cues: Cue[];
  sendBatch: (items: { id: string; text: string }[]) => Promise<{ id: string; translation: string }[]>;
  /** Priority horizon. Batches whose cue range overlaps [currentTime, currentTime + lookAheadSec]
   * jump to the front of the queue so the playhead is never waiting. */
  lookAheadSec: number;
  /** Max cues per LLM request. */
  maxBatch: number;
  /** Max simultaneous in-flight batches. Defaults to 3. */
  concurrency?: number;
  /** Optional: seed already-translated cues (from cache). */
  seed?: TranslatedCue[];
}

interface Batch {
  id: number;
  items: { id: string; text: string; idx: number }[];
  startSec: number;
  endSec: number;
}

const DEFAULT_CONCURRENCY = 3;

/**
 * Pre-translates the entire video upfront with concurrent workers, prioritizing
 * batches near the current playhead. Subsequent `tick()` calls reprioritize the
 * queue on seek. Use `drain()` (tests/cleanup) to await all in-flight work.
 *
 * Why upfront, not rolling: ASR captions need cross-line context to translate
 * coherently. Translating the whole video as overlapping context blocks beats
 * always translating "the next 30 seconds in isolation."
 */
export class RollingTranslator {
  private translated = new Map<string, TranslatedCue>();
  private allBatches: Batch[] = [];
  private queued = new Set<number>();
  private done = new Set<number>();
  private inflight = 0;
  private idleWaiters: Array<() => void> = [];
  private kicked = false;

  constructor(private opts: RollingOpts) {
    if (opts.seed) {
      for (const c of opts.seed) this.translated.set(c.id, c);
    }
  }

  /** Periodic call from the playback monitor. On first call, enqueues every
   *  untranslated cue and starts the worker pool. Subsequent calls
   *  reprioritize the queue against the new playhead (seek handling). */
  async tick(currentTime: number): Promise<void> {
    if (!this.kicked) {
      this.kicked = true;
      this.buildBatches();
      this.queueAll();
    }
    this.prioritize(currentTime);
    this.spawnWorkers();
  }

  /** Resolves when the queue is empty AND no batches are in flight. */
  drain(): Promise<void> {
    if (this.isIdle()) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  /** Find the active cue at current time, with translation if available. */
  lookup(currentTime: number): TranslatedCue | undefined {
    for (let idx = 0; idx < this.opts.cues.length; idx++) {
      const c = this.opts.cues[idx];
      if (c.start <= currentTime && currentTime < c.start + c.dur) {
        const id = cueId(idx, c);
        return this.translated.get(id);
      }
    }
    return undefined;
  }

  exportTranslated(): TranslatedCue[] {
    return [...this.translated.values()].sort((a, b) => a.start - b.start);
  }

  private buildBatches(): void {
    const max = this.opts.maxBatch;
    let batchId = 0;
    for (let i = 0; i < this.opts.cues.length; i += max) {
      const slice = this.opts.cues.slice(i, i + max);
      const items = slice.map((c, j) => {
        const idx = i + j;
        return { id: cueId(idx, c), text: c.text, idx };
      });
      if (items.every((it) => this.translated.has(it.id))) continue;
      const startSec = slice[0].start;
      const last = slice[slice.length - 1];
      const endSec = last.start + last.dur;
      this.allBatches.push({ id: batchId++, items, startSec, endSec });
    }
  }

  private queueAll(): void {
    for (const b of this.allBatches) this.queued.add(b.id);
  }

  /** Reorder allBatches so priority batches come first. We treat allBatches as
   *  the canonical order; workers always pull from the head that's still in
   *  `queued`. */
  private prioritize(currentTime: number): void {
    const horizonEnd = currentTime + this.opts.lookAheadSec;
    this.allBatches.sort((a, b) => {
      const aPri = a.endSec >= currentTime && a.startSec <= horizonEnd;
      const bPri = b.endSec >= currentTime && b.startSec <= horizonEnd;
      if (aPri !== bPri) return aPri ? -1 : 1;
      return a.startSec - b.startSec;
    });
  }

  private spawnWorkers(): void {
    const cap = this.opts.concurrency ?? DEFAULT_CONCURRENCY;
    while (this.inflight < cap && this.hasQueued()) {
      const next = this.takeNext();
      if (!next) break;
      this.inflight++;
      void this.runBatch(next).finally(() => {
        this.inflight--;
        this.done.add(next.id);
        this.spawnWorkers();
        if (this.isIdle()) this.flushIdleWaiters();
      });
    }
    if (this.isIdle()) this.flushIdleWaiters();
  }

  private takeNext(): Batch | null {
    for (const b of this.allBatches) {
      if (this.queued.has(b.id)) {
        this.queued.delete(b.id);
        return b;
      }
    }
    return null;
  }

  private async runBatch(b: Batch): Promise<void> {
    try {
      const result = await this.opts.sendBatch(b.items.map((it) => ({ id: it.id, text: it.text })));
      const byId = new Map(result.map((r) => [r.id, r.translation]));
      for (const it of b.items) {
        const t = byId.get(it.id);
        if (t === undefined) continue;
        const c = this.opts.cues[it.idx];
        this.translated.set(it.id, { ...c, id: it.id, translation: t });
      }
    } catch (e) {
      logger.warn('rolling', 'batch failed', (e as Error).message);
    }
  }

  private hasQueued(): boolean {
    return this.queued.size > 0;
  }

  private isIdle(): boolean {
    return this.queued.size === 0 && this.inflight === 0;
  }

  private flushIdleWaiters(): void {
    const waiters = this.idleWaiters.splice(0);
    for (const w of waiters) w();
  }
}

function cueId(idx: number, c: Cue): string {
  return `cue-${idx}-${Math.round(c.start * 1000)}`;
}
