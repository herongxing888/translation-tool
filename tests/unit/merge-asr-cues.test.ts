import { describe, expect, it } from 'vitest';
import { mergeAsrCues, DEFAULT_MERGE_OPTS } from '../../src/content/youtube/merge-asr-cues';
import type { Cue } from '../../src/content/youtube/timedtext-fetcher';

function cue(start: number, dur: number, text: string): Cue {
  return { start, dur, text };
}

describe('mergeAsrCues', () => {
  it('returns empty for empty input', () => {
    expect(mergeAsrCues([])).toEqual([]);
  });

  it('returns single cue unchanged', () => {
    const out = mergeAsrCues([cue(0, 2, 'hello world')]);
    expect(out).toHaveLength(1);
    expect(out[0]).toEqual({ start: 0, dur: 2, text: 'hello world' });
  });

  it('merges adjacent fragments without punctuation', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'oh man i'),
      cue(1.0, 1.0, 'love that meatloaf'),
      cue(2.0, 1.0, 'with the gravy'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].start).toBe(0);
    expect(out[0].dur).toBeCloseTo(3.0, 5);
    expect(out[0].text).toBe('oh man i love that meatloaf with the gravy');
  });

  it('flushes when current text ends with sentence punctuation', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'hello world.'),
      cue(1.1, 1.0, 'next sentence here'),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('hello world.');
    expect(out[1].text).toBe('next sentence here');
  });

  it('flushes on big gap between cues', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'phrase one'),
      cue(5.0, 1.0, 'phrase two'),
    ], { ...DEFAULT_MERGE_OPTS, maxGapSec: 1.0 });
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('phrase one');
    expect(out[1].text).toBe('phrase two');
    expect(out[1].start).toBe(5.0);
  });

  it('flushes when adding the next cue would exceed maxDurSec', () => {
    const out = mergeAsrCues([
      cue(0.0, 3.0, 'first chunk'),
      cue(3.0, 3.0, 'second chunk'),
      cue(6.0, 3.0, 'third chunk would push past 8s'),
    ], { ...DEFAULT_MERGE_OPTS, maxDurSec: 8 });
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('first chunk second chunk');
    expect(out[1].text).toBe('third chunk would push past 8s');
  });

  it('flushes when joined word count would exceed maxWords', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'one two three four five six'),
      cue(1.0, 1.0, 'seven eight nine ten eleven twelve'),
    ], { ...DEFAULT_MERGE_OPTS, maxWords: 10 });
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('one two three four five six');
    expect(out[1].text).toBe('seven eight nine ten eleven twelve');
  });

  it('handles CJK sentence punctuation (。！？)', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, '你好。'),
      cue(1.0, 1.0, '世界！'),
      cue(2.0, 1.0, '是吗？'),
      cue(3.0, 1.0, 'next'),
    ]);
    expect(out).toHaveLength(4);
    expect(out.map((c) => c.text)).toEqual(['你好。', '世界！', '是吗？', 'next']);
  });

  it('preserves question and exclamation as flush triggers', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'are you sure?'),
      cue(1.0, 1.0, 'I think so'),
      cue(2.0, 1.0, 'wow!'),
      cue(3.0, 1.0, 'amazing'),
    ]);
    expect(out).toHaveLength(3);
    expect(out[0].text).toBe('are you sure?');
    expect(out[1].text).toBe('I think so wow!');
    expect(out[2].text).toBe('amazing');
  });

  it('trims whitespace from individual cues when joining', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, '  hello  '),
      cue(1.0, 1.0, '  world  '),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe('hello world');
  });

  it('keeps merged dur exact (last end minus first start)', () => {
    const out = mergeAsrCues([
      cue(2.0, 1.5, 'a'),
      cue(3.5, 1.0, 'b'),
      cue(4.5, 0.5, 'c'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].start).toBe(2.0);
    expect(out[0].dur).toBeCloseTo(3.0, 5);
  });

  it('default maxGapSec is 2.5 (tolerate dramatic pauses)', () => {
    expect(DEFAULT_MERGE_OPTS.maxGapSec).toBe(2.5);
  });

  it('keeps conjunction-led cue glued to prior group even past maxGapSec', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'but i got demoted'),
      cue(1.5, 1.0, 'for being too generous'),
      cue(4.3, 0.7, 'with the gravy'), // 1.8s gap, but "with" is a conjunction
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].text).toBe('but i got demoted for being too generous with the gravy');
  });

  it('hard maxDurSec cap still flushes even when next starts with a conjunction', () => {
    const out = mergeAsrCues([
      cue(0.0, 4.0, 'a long first chunk that runs for four seconds'),
      cue(4.0, 4.0, 'another chunk filling the budget right up'),
      cue(8.0, 2.0, 'with another bit'),
    ], { ...DEFAULT_MERGE_OPTS, maxDurSec: 8 });
    expect(out).toHaveLength(2);
    expect(out[1].text).toBe('with another bit');
  });

  it('hard maxWords cap still flushes even when next starts with a conjunction', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'one two three four five six seven eight'),
      cue(1.0, 1.0, 'and nine ten'),
    ], { ...DEFAULT_MERGE_OPTS, maxWords: 10 });
    expect(out).toHaveLength(2);
    expect(out[0].text).toBe('one two three four five six seven eight');
    expect(out[1].text).toBe('and nine ten');
  });

  it('splits on capitalized first word + sufficient group + mid-sized gap', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'we finished the report yesterday'), // 5 words
      cue(2.5, 1.0, 'She agreed to publish it'),         // 1.5s gap (> 2.5/2), Capital
    ]);
    expect(out).toHaveLength(2);
  });

  it('does not split on capitalized first word when group is too short', () => {
    const out = mergeAsrCues([
      cue(0.0, 1.0, 'hello there'),     // only 2 words
      cue(2.5, 1.0, 'She agreed'),       // capital, 1.5s gap
    ]);
    expect(out).toHaveLength(1);
  });
});
