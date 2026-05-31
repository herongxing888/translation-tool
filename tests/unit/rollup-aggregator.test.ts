import { describe, expect, it } from 'vitest';
import { RollupAggregator, type RollupFrame } from '../../src/content/youtube/rollup-aggregator';

// Real ASR rollup frames captured from youtube.com/watch?v=KGR5HP3KSBk
// (Elon Musk on Big Bang Theory) via opencli on 2026-05-31. `lines` is the
// set of .caption-visual-line texts, newest last; `t` is video currentTime.
//
// Ground truth in this slice:
//   "...really want you to adopt me"   [2.4s PAUSE = real sentence boundary]
//   "well you're here on Thanksgiving so you're probably a good person"  (one
//    continuous sentence, but YouTube wraps it across visual lines)
//
// The bug: DomScrapeMode reads only the LAST visual line and treats every
// line rollover as a sentence boundary, so the second sentence is chopped into
// "well you're here on Thanksgiving so" | "you're probably a good person",
// each translated in isolation.
const FRAMES: RollupFrame[] = [
  { t: 89.7, lines: ["gravon sorry it's just you're you I", 'really want you to adopt me'] },
  { t: 92.1, lines: ["gravon sorry it's just you're you I", 'really want you to adopt me', 'well'] },
  { t: 92.3, lines: ["gravon sorry it's just you're you I", 'really want you to adopt me', "well you're here"] },
  { t: 92.4, lines: ['really want you to adopt me', "well you're here"] },
  { t: 92.8, lines: ['really want you to adopt me', "well you're here on Thanksgiving"] },
  { t: 93.4, lines: ["well you're here on Thanksgiving so", "you're"] },
  { t: 93.8, lines: ["well you're here on Thanksgiving so", "you're probably"] },
  { t: 94.3, lines: ["well you're here on Thanksgiving so", "you're probably a good person"] },
];

describe('RollupAggregator', () => {
  it('keeps a sentence that spans rollup line breaks as a single segment', () => {
    const agg = new RollupAggregator({ pauseSec: 1.2 });
    const segments = FRAMES.flatMap((f) => agg.observe(f)).concat(agg.finalize());
    const texts = segments.map((s) => s.text);

    // The cross-line sentence must come out whole, not split at the line break.
    expect(texts).toContain("well you're here on Thanksgiving so you're probably a good person");

    // And it must NOT be emitted as the truncated first-line fragment.
    expect(texts).not.toContain("well you're here on Thanksgiving so");
  });

  it('flushes via polling: a repeated frame with advancing time triggers the pause', () => {
    // Production polls the aggregator on a timer, so during silence the same
    // visible lines are fed again with a later `t`. No new words + elapsed gap
    // must flush the pending sentence from observe(), without finalize().
    const agg = new RollupAggregator({ pauseSec: 1.2 });
    const out: string[] = [];
    out.push(...agg.observe({ t: 10.0, lines: ['hello there'] }).map((s) => s.text));
    out.push(...agg.observe({ t: 10.4, lines: ['hello there world'] }).map((s) => s.text));
    // Silence: same text re-polled as time advances past the pause threshold.
    out.push(...agg.observe({ t: 11.0, lines: ['hello there world'] }).map((s) => s.text));
    out.push(...agg.observe({ t: 11.7, lines: ['hello there world'] }).map((s) => s.text));

    expect(out).toContain('hello there world');
  });

  it('a no-change frame within the pause window does not flush yet', () => {
    const agg = new RollupAggregator({ pauseSec: 1.2 });
    agg.observe({ t: 10.0, lines: ['hello there'] });
    const early = agg.observe({ t: 10.5, lines: ['hello there'] }); // only 0.5s elapsed
    expect(early).toHaveLength(0);
  });

  it('force-flushes long continuous speech so the viewer is never stranded', () => {
    // A monologue with no pause must not buffer forever. With maxSec=4, a 6s
    // continuous run should emit at least one segment before finalize().
    const agg = new RollupAggregator({ pauseSec: 1.2, maxSec: 4 });
    const out: string[] = [];
    let text = '';
    for (let i = 0; i <= 12; i++) {
      text = text ? `${text} w${i}` : `w${i}`;
      out.push(...agg.observe({ t: i * 0.5, lines: [text] }).map((s) => s.text));
    }
    expect(out.length).toBeGreaterThanOrEqual(1);
  });

  it('splits sentences at real pauses, not at line rollovers', () => {
    const agg = new RollupAggregator({ pauseSec: 1.2 });
    const segments = FRAMES.flatMap((f) => agg.observe(f)).concat(agg.finalize());
    const texts = segments.map((s) => s.text);

    // The 2.4s pause after "adopt me" is the only real boundary in this slice,
    // so exactly two segments come out. (The first conflates the two lines that
    // were already on screen at capture start — there is no pause data to split
    // them, which is fine: production starts buffering when CC turns on.)
    expect(texts).toHaveLength(2);
    expect(texts.some((t) => t.endsWith('really want you to adopt me'))).toBe(true);
  });
});
