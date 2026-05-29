import type { Cue } from './timedtext-fetcher';

export interface MergeOpts {
  maxDurSec: number;     // hard cap on merged span
  maxWords: number;      // hard cap on word count
  maxGapSec: number;     // adjacent cues farther than this start a new group
}

export const DEFAULT_MERGE_OPTS: MergeOpts = {
  maxDurSec: 8,
  maxWords: 30,
  // 2.5s tolerates dramatic pauses in natural TV/movie speech; ASR fragments
  // separated by mid-sentence breaths or beats should still merge into one
  // sentence-sized chunk before translation.
  maxGapSec: 2.5,
};

// Sentence-final punctuation (Latin + CJK).
const SENTENCE_END = /[.!?。！？]\s*$/;

function wordCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Coalesce ASR cues into sentence-sized chunks.
 *
 * ASR captions arrive as 3-5 word fragments; translating each in isolation gives
 * grammatically valid but disconnected output ("with the gravy" → "配肉汁").
 *
 * Group consecutive cues into one cue until any flush trigger fires:
 * - Current text ends with a sentence-final punctuation
 * - Next cue starts more than `maxGapSec` after current group's end
 * - Group span would exceed `maxDurSec`
 * - Group would exceed `maxWords` words
 *
 * The merged cue's `start` is the first input cue's start, `dur` extends to the
 * last input cue's end, and `text` is the joined text (single space separator).
 */
export function mergeAsrCues(cues: Cue[], opts: MergeOpts = DEFAULT_MERGE_OPTS): Cue[] {
  if (cues.length === 0) return [];

  const out: Cue[] = [];
  let groupStart = cues[0].start;
  let groupEnd = cues[0].start + cues[0].dur;
  let groupText = cues[0].text.trim();

  function flush(): void {
    if (!groupText) return;
    out.push({
      start: groupStart,
      dur: Math.max(0, groupEnd - groupStart),
      text: groupText,
    });
  }

  function shouldFlushBeforeAppending(nextCue: Cue): boolean {
    if (SENTENCE_END.test(groupText)) return true;
    if (nextCue.start - groupEnd > opts.maxGapSec) return true;
    const newEnd = nextCue.start + nextCue.dur;
    if (newEnd - groupStart > opts.maxDurSec) return true;
    const wc = wordCount(groupText) + wordCount(nextCue.text);
    if (wc > opts.maxWords) return true;
    return false;
  }

  for (let i = 1; i < cues.length; i++) {
    const c = cues[i];
    if (shouldFlushBeforeAppending(c)) {
      flush();
      groupStart = c.start;
      groupEnd = c.start + c.dur;
      groupText = c.text.trim();
    } else {
      groupEnd = c.start + c.dur;
      const joined = c.text.trim();
      groupText = groupText ? `${groupText} ${joined}` : joined;
    }
  }
  flush();
  return out;
}
