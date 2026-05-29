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

// Lowercase tokens that, when they LEAD the next cue, strongly signal the cue
// is a syntactic continuation of the prior group. Conjunctions, prepositions,
// articles, relative pronouns — words that almost never start a new sentence.
// Letting these override the gap rule rescues stranded continuations like
// "with the gravy" or "and then he said" from being translated in isolation.
const CONJUNCTION_WORDS = new Set<string>([
  'and', 'but', 'so', 'or', 'with', 'for', 'to', 'the', 'a', 'an',
  'of', 'in', 'on', 'at', 'that', 'which', 'who', 'when', 'because',
  'from', 'by', 'into', 'onto', 'about', 'as', 'if', 'than', 'then',
  'though', 'until', 'while',
]);

function wordCount(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function firstWord(text: string): string {
  return text.trim().split(/\s+/)[0] ?? '';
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
    const firstRaw = firstWord(nextCue.text);
    const first = firstRaw.toLowerCase();
    const isConjunction = CONJUNCTION_WORDS.has(first);
    const newEnd = nextCue.start + nextCue.dur;
    const gap = nextCue.start - groupEnd;
    const wouldExceedDur = newEnd - groupStart > opts.maxDurSec;
    const wouldExceedWords =
      wordCount(groupText) + wordCount(nextCue.text) > opts.maxWords;

    // 1. Conjunction rule: a continuation word (and/but/with/the/...) forces a
    // merge UNLESS a hard cap (dur/words) would be exceeded. This overrides
    // both the gap rule and the sentence-end-of-previous rule, because in
    // practice ASR adds spurious periods mid-sentence and dramatic pauses
    // often precede the rest of the same clause.
    if (isConjunction) {
      if (wouldExceedDur) return true;
      if (wouldExceedWords) return true;
      return false;
    }

    // 2-5. Standard flush triggers.
    if (SENTENCE_END.test(groupText)) return true;
    if (gap > opts.maxGapSec) return true;
    if (wouldExceedDur) return true;
    if (wouldExceedWords) return true;

    // 6. Uppercase soft-boundary signal: a capitalized first word + a group
    // that's already sentence-sized (>=4 words) + a noticeable pause
    // (> maxGap/2) is a likely sentence boundary even without punctuation.
    // ASR often omits the period; this catches the omission.
    if (
      /^[A-Z]/.test(firstRaw) &&
      wordCount(groupText) >= 4 &&
      gap > opts.maxGapSec / 2
    ) {
      return true;
    }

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
