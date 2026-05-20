import { describe, expect, it, vi, beforeEach } from 'vitest';
import { parseJson3, fetchTimedtextDirect, type Cue } from '../../src/content/youtube/timedtext-fetcher';
import fixture from '../fixtures/timedtext-sample.json';

beforeEach(() => { vi.restoreAllMocks(); });

describe('parseJson3', () => {
  it('joins segs and converts ms to seconds', () => {
    const cues: Cue[] = parseJson3(fixture);
    expect(cues).toHaveLength(2);
    expect(cues[0].start).toBeCloseTo(1.0);
    expect(cues[0].dur).toBeCloseTo(2.0);
    expect(cues[0].text).toBe('Hello, world.');
    expect(cues[1].text).toBe('Welcome to the channel.');
  });

  it('skips events with no segs', () => {
    const cues = parseJson3({ events: [{ tStartMs: 0, dDurationMs: 100 }, ...fixture.events] });
    expect(cues).toHaveLength(2);
  });
});

describe('fetchTimedtextDirect', () => {
  it('fetches and parses json3 for a videoId', async () => {
    const fetchMock = vi.fn<[string, RequestInit?], Promise<Response>>(async () => new Response(JSON.stringify(fixture), { status: 200 }));
    (globalThis as any).fetch = fetchMock;
    const cues = await fetchTimedtextDirect('VID123');
    expect(cues).toHaveLength(2);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('v=VID123');
    expect(url).toContain('lang=en');
    expect(url).toContain('fmt=json3');
  });

  it('returns null on 404 (no English captions available)', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchTimedtextDirect('VIDNONE')).toBeNull();
  });
});
