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

describe('RollingTranslator', () => {
  it('on first tick (t=0), schedules a batch covering 0..30s', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const arg = sendBatch.mock.calls[0][0];
    expect(arg.map((x: any) => x.text)).toEqual(['A', 'B', 'C', 'D']); // E is at 40s, outside window
  });

  it('does not re-translate already-translated cues', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    sendBatch.mockClear();
    await rt.tick(1); // window is 1..31, but A,B,C,D already done
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('eventually translates E when window slides past 40s', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    sendBatch.mockClear();
    await rt.tick(15); // window 15..45 — picks up E
    expect(sendBatch).toHaveBeenCalled();
    const arg = sendBatch.mock.calls[0][0];
    expect(arg.map((x: any) => x.text)).toEqual(['E']);
  });

  it('chunks into batches of maxBatch size', async () => {
    const many: Cue[] = Array.from({ length: 25 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 60, maxBatch: 20 });
    await rt.tick(0);
    expect(sendBatch).toHaveBeenCalledTimes(2);
    expect(sendBatch.mock.calls[0][0].length).toBe(20);
    expect(sendBatch.mock.calls[1][0].length).toBe(5);
  });

  it('lookup(t) returns the cue active at time t with translation', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    const cue = rt.lookup(1); // A is active 0..2
    expect(cue?.text).toBe('A');
    expect(cue?.translation).toBe('A-zh');
  });
});
