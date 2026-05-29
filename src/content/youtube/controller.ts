import { getEnglishCues, type Cue } from './timedtext-fetcher';
import { RollingTranslator, type TranslatedCue } from './rolling-translator';
import { OverlayRenderer } from './overlay-renderer';
import { disableNativeCC } from './native-cc-killer';
import { startPlaybackLoop, stopPlaybackLoop } from './playback-monitor';
import { getCachedCues, persistCues } from './cache-bridge';
import { mergeAsrCues } from './merge-asr-cues';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/settings-schema';
import { logger } from '../../shared/logger';
import type { TranslateRequest, TranslateTextResponse, TranslateErrorResponse } from '../../shared/messages';
import { DomScrapeMode } from './dom-scrape-mode';

type State = 'idle' | 'active';

interface SessionContext {
  videoId: string;
  video: HTMLVideoElement;
  renderer: OverlayRenderer;
  translator: RollingTranslator;
  settings: Settings;
}

let state: State = 'idle';
let session: SessionContext | null = null;
let liveMode: DomScrapeMode | null = null;
let settings: Settings = DEFAULT_SETTINGS;

async function loadSettings(): Promise<void> {
  const r = await chrome.storage.local.get('settings');
  settings = { ...DEFAULT_SETTINGS, ...(r.settings ?? {}) };
}

function videoIdFromUrl(): string | null {
  return new URLSearchParams(location.search).get('v');
}

function videoContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.html5-video-container')?.parentElement
    ?? document.querySelector<HTMLElement>('#movie_player');
}

// Switch YouTube native captions to the English track so DOM-scrape mode reads
// English, not whatever translated language the user previously selected
// (e.g. zh-CN) — otherwise we'd "translate" Chinese back to Chinese.
function forceEnglishCaptionTrack(): void {
  const player = document.querySelector('#movie_player') as unknown as {
    getOption?: (...a: unknown[]) => { languageCode?: string } | undefined;
    setOption?: (...a: unknown[]) => void;
  } | null;
  if (!player?.setOption) return;
  try {
    const cur = player.getOption?.('captions', 'track');
    if (cur?.languageCode === 'en') return;
    player.setOption('captions', 'track', { languageCode: 'en' });
  } catch (e) {
    logger.warn('yt', 'force English track failed', (e as Error).message);
  }
}

function showToast(text: string): void {
  const t = document.createElement('div');
  t.textContent = text;
  t.style.cssText = 'position:fixed;top:24px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.8);color:#fff;padding:8px 16px;border-radius:4px;z-index:9999;font:14px sans-serif';
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}

async function startTranslation(): Promise<void> {
  if (state === 'active') return;
  await loadSettings();

  const videoId = videoIdFromUrl();
  if (!videoId) { logger.warn('yt', 'not a watch page'); return; }

  // 1. Try cache.
  const cached = await getCachedCues(videoId);
  let cues: Cue[] | null = cached?.cues.map((c) => ({ start: c.start, dur: c.dur, text: c.original })) ?? null;
  const seed: TranslatedCue[] | undefined = cached?.cues.map((c, i) => ({
    id: `cue-${i}-${Math.round(c.start * 1000)}`,
    start: c.start,
    dur: c.dur,
    text: c.original,
    translation: c.translation,
  }));

  // 2. Fetch fresh if no cache (Strategy 1 + 2). Note: we used to gate cue
  //    merging on result.isAsr (auto-generated), but many creator-uploaded
  //    English captions are equally fragmented, so we now always merge.
  if (!cues) {
    const result = await getEnglishCues(videoId);
    if (result) {
      cues = result.cues;
    }
  }

  // Coalesce consecutive short fragments into sentence-sized chunks so the
  // translator sees enough context to render coherent Chinese. Many
  // creator-uploaded English captions (not just ASR) arrive as 3-5 word
  // fragments, so we run this unconditionally — mergeAsrCues is a no-op on
  // already-sentence-sized cues.
  if (cues) {
    const before = cues.length;
    cues = mergeAsrCues(cues);
    if (cues.length !== before) {
      logger.info('yt', 'merged short cues', { before, after: cues.length });
    }
  }

  // 3. If still no cues, try Strategy 3 (DOM live-scrape) before giving up.
  if (!cues || cues.length === 0) {
    const container = videoContainer();
    if (!container) { showToast('此视频无英文字幕轨道。'); return; }
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    if (ccBtn?.getAttribute('aria-pressed') !== 'true') ccBtn?.click();
    forceEnglishCaptionTrack();
    liveMode = new DomScrapeMode(settings, videoId);
    liveMode.mount(container);
    state = 'active';
    showToast('正在使用 YouTube 字幕实时翻译（兜底模式）。');
    return;
  }

  const video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
  const container = videoContainer();
  if (!video || !container) { logger.warn('yt', 'video or container missing'); return; }

  disableNativeCC();
  const renderer = new OverlayRenderer(settings.subtitleStyle);
  renderer.mount(container);

  const translator = new RollingTranslator({
    cues, seed,
    lookAheadSec: 60,   // priority horizon (next 60s near playhead)
    maxBatch: 30,       // larger context blocks → better cross-line translation
    concurrency: 3,     // 3 LLM batches in flight; whole video translates in ~10-30s
    sendBatch: async (items) => {
      const req: TranslateRequest = {
        kind: 'translate-text-batch',
        contentType: 'subtitle',
        requestId: `yt-${videoId}-${Date.now()}`,
        items, videoId,
      };
      const resp = (await chrome.runtime.sendMessage(req)) as TranslateTextResponse | TranslateErrorResponse;
      if (!resp.ok) throw new Error(resp.error);
      return resp.results;
    },
  });

  session = { videoId, video, renderer, translator, settings };
  startPlaybackLoop(session);
  state = 'active';
  logger.info('yt', 'translation started', { videoId });
}

async function stopTranslation(): Promise<void> {
  if (state === 'idle') return;
  if (session) {
    await persistCues(session.videoId, session.translator, session.settings.providers.subtitle);
    stopPlaybackLoop();
    session.renderer.unmount();
    session = null;
  }
  liveMode?.unmount();
  liveMode = null;
  state = 'idle';
}

// SPA navigation between videos: reset.
let lastVideoId = videoIdFromUrl();
new MutationObserver(() => {
  const v = videoIdFromUrl();
  if (v !== lastVideoId) { lastVideoId = v; stopTranslation().catch(() => {}); }
}).observe(document.body, { childList: true, subtree: true });

// Bus messages.
// IMPORTANT: do NOT return true here. The webpage content script (src/content/index.ts)
// also listens for 'toggle-translate-page' on YouTube tabs and responds via sendResponse.
// If both listeners return true, Chrome can only deliver one sendResponse to the sender —
// the other side raises "message channel closed before a response was received".
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.kind === 'toggle-translate-page') {
    (state === 'active' ? stopTranslation() : startTranslation())
      .catch((e) => logger.warn('yt', 'toggle failed', e));
  }
});

// Live style update from Options page.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  loadSettings().then(() => {
    session?.renderer.updateStyle(settings.subtitleStyle);
    liveMode?.updateStyle(settings.subtitleStyle);
  });
});

logger.info('yt', 'controller loaded');
