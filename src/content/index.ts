import { extractTranslationUnits, injectTranslations, removeAllTranslations } from './dom-scanner';
import { logger } from '../shared/logger';
import { translateImage } from './image-translator';
import type { TranslationUnit } from './dom-scanner';
import type {
  TranslateRequest,
  TranslateTextResponse,
  TranslateErrorResponse,
} from '../shared/messages';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export type PageState = 'idle' | 'observing';
let state: PageState = 'idle';

let observer: IntersectionObserver | null = null;
let allUnits: Map<string, TranslationUnit> = new Map();
let pendingIds: Set<string> = new Set();
let inflightIds: Set<string> = new Set();
let translatedIds: Set<string> = new Set();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let activeRequestId: string | null = null;
let errorAlertedThisSession = false;

type StateSubscriber = (next: PageState) => void;
const stateSubscribers: StateSubscriber[] = [];

export function getPageState(): PageState {
  return state;
}

export function subscribeStateChange(cb: StateSubscriber): () => void {
  stateSubscribers.push(cb);
  return () => {
    const i = stateSubscribers.indexOf(cb);
    if (i >= 0) stateSubscribers.splice(i, 1);
  };
}

function setState(next: PageState): void {
  if (state === next) return;
  state = next;
  for (const s of [...stateSubscribers]) {
    try { s(next); } catch (e) { logger.warn('content', 'state subscriber threw', e); }
  }
}

// ---------------------------------------------------------------------------
// Core lazy-translation logic
// ---------------------------------------------------------------------------

export function toggleTranslate(): void {
  if (state === 'observing') {
    stopAndRestore();
    return;
  }

  // state === 'idle': start observing
  const units = extractTranslationUnits(document.body);
  if (units.length === 0) {
    logger.info('content', 'no translatable text found');
    return;
  }

  allUnits = new Map(units.map((u) => [u.id, u]));
  pendingIds = new Set();
  inflightIds = new Set();
  translatedIds = new Set();
  errorAlertedThisSession = false;
  setState('observing');

  observer = new IntersectionObserver(onIntersect, { rootMargin: '300px 0px' });
  for (const unit of allUnits.values()) {
    observer.observe(unit.element);
  }
}

function onIntersect(entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const id = (entry.target as HTMLElement).getAttribute('data-tt-id');
    if (!id) continue;
    if (translatedIds.has(id) || inflightIds.has(id) || pendingIds.has(id)) continue;
    if (!allUnits.has(id)) continue; // stale entry
    pendingIds.add(id);
  }
  scheduleFlush();
}

function scheduleFlush(): void {
  if (flushTimer != null) return;
  flushTimer = setTimeout(flush, 200);
}

async function flush(): Promise<void> {
  flushTimer = null;
  if (pendingIds.size === 0) return;

  // Snapshot, move pending → inflight
  const batchIds = [...pendingIds];
  pendingIds.clear();
  for (const id of batchIds) inflightIds.add(id);

  const items = batchIds
    .map((id) => allUnits.get(id))
    .filter((u): u is TranslationUnit => u != null)
    .map((u) => ({ id: u.id, text: u.text }));

  const requestId = `webpage-${Date.now()}`;
  activeRequestId = requestId;

  const req: TranslateRequest = {
    kind: 'translate-text-batch',
    contentType: 'webpage',
    requestId,
    items,
  };

  let resp: TranslateTextResponse | TranslateErrorResponse;
  try {
    resp = await chrome.runtime.sendMessage(req);
  } catch (e) {
    logger.warn('content', 'sendMessage failed', e);
    for (const id of batchIds) inflightIds.delete(id); // let scroll re-queue
    return;
  } finally {
    if (activeRequestId === requestId) activeRequestId = null;
  }

  if (!resp.ok) {
    logger.warn('content', 'translation failed', resp.error);
    if (!errorAlertedThisSession) {
      errorAlertedThisSession = true;
      alert(`翻译失败：${resp.error}`);
    }
    for (const id of batchIds) inflightIds.delete(id);
    return;
  }

  injectTranslations(resp.results);
  for (const r of resp.results) translatedIds.add(r.id);
  for (const id of batchIds) inflightIds.delete(id);
}

function stopAndRestore(): void {
  observer?.disconnect();
  observer = null;
  allUnits.clear();
  pendingIds.clear();
  inflightIds.clear();
  translatedIds.clear();
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeRequestId) {
    chrome.runtime.sendMessage({ kind: 'cancel', requestId: activeRequestId }).catch(() => {});
    activeRequestId = null;
  }
  removeAllTranslations();
  setState('idle');
}

// ---------------------------------------------------------------------------
// Message listener
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.kind === 'toggle-translate-page') {
    toggleTranslate();
    sendResponse({ ok: true, state });
    return true;
  }
  if (msg?.kind === 'context-menu-translate-image') {
    translateImage(msg.srcUrl).then(() => sendResponse({ ok: true }));
    return true;
  }
  return undefined;
});

// ---------------------------------------------------------------------------
// SPA route-change handler
// ---------------------------------------------------------------------------

const origPushState = history.pushState;
const origReplaceState = history.replaceState;
let lastUrl = location.href;

function onRouteChange() {
  if (location.href === lastUrl) return;
  lastUrl = location.href;
  logger.info('content', 'SPA route change detected; clearing translation state');
  if (state === 'observing') {
    stopAndRestore();
  }
}

history.pushState = function (...args: Parameters<typeof history.pushState>) {
  const r = origPushState.apply(this, args);
  onRouteChange();
  return r;
};
history.replaceState = function (...args: Parameters<typeof history.replaceState>) {
  const r = origReplaceState.apply(this, args);
  onRouteChange();
  return r;
};
window.addEventListener('popstate', onRouteChange);

logger.info('content', 'loaded on', location.hostname);
