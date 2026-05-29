import { logger } from '../../shared/logger';

export interface Cue {
  start: number; // seconds
  dur: number;   // seconds
  text: string;
}

interface Json3Event {
  tStartMs?: number;
  dDurationMs?: number;
  segs?: Array<{ utf8?: string }>;
}

interface Json3Doc {
  events?: Json3Event[];
}

export function parseJson3(doc: Json3Doc): Cue[] {
  const cues: Cue[] = [];
  for (const ev of doc.events ?? []) {
    if (!ev.segs || ev.segs.length === 0) continue;
    const text = ev.segs.map((s) => s.utf8 ?? '').join('').trim();
    if (!text) continue;
    cues.push({
      start: (ev.tStartMs ?? 0) / 1000,
      dur: (ev.dDurationMs ?? 0) / 1000,
      text,
    });
  }
  return cues;
}

export async function fetchTimedtextDirect(videoId: string, signal?: AbortSignal): Promise<Cue[] | null> {
  const url = `https://www.youtube.com/api/timedtext?lang=en&v=${encodeURIComponent(videoId)}&fmt=json3`;
  const res = await fetch(url, { signal, credentials: 'include' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`timedtext HTTP ${res.status}`);
  const doc = await res.json() as Json3Doc;
  return parseJson3(doc);
}

/** Strategy 1: scrape ytInitialPlayerResponse from page scripts. */
export function extractFromPlayerResponse(): { baseUrl: string; languageCode: string; isAsr: boolean } | null {
  const fromWindow = (window as any).ytInitialPlayerResponse;
  const data = fromWindow ?? extractFromScripts();
  const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks as
    | Array<{ baseUrl: string; languageCode: string; kind?: string }>
    | undefined;
  if (!tracks?.length) return null;
  // Prefer creator-uploaded English over ASR; otherwise take the first English.
  const eng = tracks.filter((t) => t.languageCode?.startsWith('en'));
  if (eng.length === 0) return null;
  const creator = eng.find((t) => t.kind !== 'asr');
  const chosen = creator ?? eng[0];
  return {
    baseUrl: chosen.baseUrl,
    languageCode: chosen.languageCode,
    isAsr: chosen.kind === 'asr',
  };
}

function extractFromScripts(): any | null {
  for (const s of Array.from(document.scripts)) {
    const m = s.textContent?.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]+?\});/);
    if (m) {
      try { return JSON.parse(m[1]); } catch { /* keep looking */ }
    }
  }
  return null;
}

/** Strategy 1 follow-up: fetch json3 via the baseUrl found in playerResponse. */
export async function fetchTimedtextFromBaseUrl(baseUrl: string, signal?: AbortSignal): Promise<Cue[]> {
  const url = baseUrl.includes('fmt=') ? baseUrl : baseUrl + '&fmt=json3';
  const res = await fetch(url, { signal, credentials: 'include' });
  if (!res.ok) throw new Error(`baseUrl fetch HTTP ${res.status}`);
  return parseJson3(await res.json() as Json3Doc);
}

export interface EnglishCuesResult {
  cues: Cue[];
  isAsr: boolean;
}

/** Full multi-strategy attempt. Returns null if both static strategies fail.
 * Caller falls back to DOM live-scrape mode (see Task 5.9) when this returns null.
 */
export async function getEnglishCues(videoId: string, signal?: AbortSignal): Promise<EnglishCuesResult | null> {
  // Strategy 1: playerResponse → baseUrl
  try {
    const info = extractFromPlayerResponse();
    if (info) {
      const cues = await fetchTimedtextFromBaseUrl(info.baseUrl, signal);
      if (cues.length) return { cues, isAsr: info.isAsr };
    }
  } catch (e) { logger.warn('timedtext', 'strategy 1 failed', (e as Error).message); }

  // Strategy 2: direct URL — we can't know ASR vs creator from this endpoint;
  // assume non-ASR (the direct API tends to serve creator captions when both exist).
  try {
    const cues = await fetchTimedtextDirect(videoId, signal);
    if (cues && cues.length) return { cues, isAsr: false };
  } catch (e) { logger.warn('timedtext', 'strategy 2 failed', (e as Error).message); }

  return null;
}
