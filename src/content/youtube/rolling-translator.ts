import type { Cue } from './timedtext-fetcher';
import { logger } from '../../shared/logger';

export interface TranslatedCue extends Cue {
  id: string;
  translation: string;
}

export interface RollingOpts {
  cues: Cue[];
  sendBatch: (items: { id: string; text: string }[]) => Promise<{ id: string; translation: string }[]>;
  lookAheadSec: number;
  maxBatch: number;
  /** Optional: seed already-translated cues (from cache). */
  seed?: TranslatedCue[];
}

export class RollingTranslator {
  private translated = new Map<string, TranslatedCue>(); // id → translated cue
  private pending = new Set<string>();

  constructor(private opts: RollingOpts) {
    if (opts.seed) {
      for (const c of opts.seed) this.translated.set(c.id, c);
    }
  }

  /** Called periodically by the controller with the video's current time. */
  async tick(currentTime: number): Promise<void> {
    const windowEnd = currentTime + this.opts.lookAheadSec;
    const candidates = this.opts.cues
      .map((c, idx) => ({ ...c, id: cueId(idx, c) }))
      .filter((c) => c.start + c.dur >= currentTime && c.start <= windowEnd)
      .filter((c) => !this.translated.has(c.id) && !this.pending.has(c.id));

    if (candidates.length === 0) return;

    for (const c of candidates) this.pending.add(c.id);

    for (let i = 0; i < candidates.length; i += this.opts.maxBatch) {
      const slice = candidates.slice(i, i + this.opts.maxBatch);
      try {
        const result = await this.opts.sendBatch(slice.map((s) => ({ id: s.id, text: s.text })));
        const byId = new Map(result.map((r) => [r.id, r.translation]));
        for (const c of slice) {
          const t = byId.get(c.id);
          if (t !== undefined) {
            this.translated.set(c.id, { ...c, translation: t });
          }
          this.pending.delete(c.id);
        }
      } catch (e) {
        logger.warn('rolling', 'batch failed', (e as Error).message);
        for (const c of slice) this.pending.delete(c.id);
      }
    }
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

  /** Dump all translated cues — used to persist YouTube cache after watching. */
  exportTranslated(): TranslatedCue[] {
    return [...this.translated.values()].sort((a, b) => a.start - b.start);
  }
}

function cueId(idx: number, c: Cue): string {
  return `cue-${idx}-${Math.round(c.start * 1000)}`;
}
