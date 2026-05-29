import { describe, expect, it, vi } from 'vitest';
import { RollingTranslator } from '../../src/content/youtube/rolling-translator';
import type { Cue } from '../../src/content/youtube/timedtext-fetcher';

const cues: Cue[] = [
  { start: 0,  dur: 2, text: 'A' },
  { start: 2,  dur: 2, text: 'B' },
  { start: 4,  dur: 2, text: 'C' },
  { start: 10, dur: 2, text: 'D' },
  { start: 40, dur: 2, text: 'E' },
];

function okSendBatch() {
  return vi.fn(async (items: { id: string; text: string }[]) =>
    items.map((it) => ({ id: it.id, translation: it.text + '-zh' })),
  );
}

describe('RollingTranslator', () => {
  it('on first tick (t=0), enqueues every untranslated cue', async () => {
    const sendBatch = okSendBatch();
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20, concurrency: 3 });
    await rt.tick(0);
    await rt.drain();
    const texts = sendBatch.mock.calls.flatMap((c) => c[0].map((x: { text: string }) => x.text));
    expect(new Set(texts)).toEqual(new Set(['A', 'B', 'C', 'D', 'E']));
  });

  it('does not re-translate already-translated cues', async () => {
    const sendBatch = okSendBatch();
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    await rt.drain();
    sendBatch.mockClear();
    await rt.tick(1);
    await rt.drain();
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('translates the whole video upfront, including cues far past the priority horizon', async () => {
    const sendBatch = okSendBatch();
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    await rt.drain();
    expect(rt.lookup(41)?.translation).toBe('E-zh');
  });

  it('chunks into batches of maxBatch size', async () => {
    const many: Cue[] = Array.from({ length: 25 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    const sendBatch = okSendBatch();
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 60, maxBatch: 20 });
    await rt.tick(0);
    await rt.drain();
    expect(sendBatch).toHaveBeenCalledTimes(2);
    const sizes = sendBatch.mock.calls.map((c) => c[0].length).sort((a, b) => a - b);
    expect(sizes).toEqual([5, 20]);
  });

  it('lookup(t) returns the cue active at time t with translation', async () => {
    const sendBatch = okSendBatch();
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    await rt.drain();
    const cue = rt.lookup(1);
    expect(cue?.text).toBe('A');
    expect(cue?.translation).toBe('A-zh');
  });

  it('runs at most `concurrency` batches in flight at once', async () => {
    const many: Cue[] = Array.from({ length: 100 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    let inflight = 0;
    let peak = 0;
    const sendBatch = vi.fn(async (items: { id: string; text: string }[]) => {
      inflight++;
      peak = Math.max(peak, inflight);
      await new Promise((r) => setTimeout(r, 5));
      inflight--;
      return items.map((it) => ({ id: it.id, translation: it.text + '-zh' }));
    });
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 3 });
    await rt.tick(0);
    await rt.drain();
    expect(peak).toBe(3);
  });

  it('prioritizes the batch overlapping currentTime first', async () => {
    const many: Cue[] = Array.from({ length: 60 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    const order: string[] = [];
    const sendBatch = vi.fn(async (items: { id: string; text: string }[]) => {
      order.push(items[0].text);
      return items.map((it) => ({ id: it.id, translation: it.text + '-zh' }));
    });
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 1 });
    await rt.tick(30);
    await rt.drain();
    expect(order[0]).toBe('t30');
  });

  it('survives a single batch failure and keeps draining the rest', async () => {
    const many: Cue[] = Array.from({ length: 30 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    const sendBatch = vi.fn(async (items: { id: string; text: string }[]) => {
      if (items[0].text === 't10') throw new Error('boom');
      return items.map((it) => ({ id: it.id, translation: it.text + '-zh' }));
    });
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 2 });
    await rt.tick(0);
    await rt.drain();
    expect(rt.lookup(0)?.translation).toBe('t0-zh');
    expect(rt.lookup(20)?.translation).toBe('t20-zh');
  });
});
