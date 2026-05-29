import { extractTranslationUnits, injectTranslations, removeAllTranslations } from './dom-scanner';
import { logger } from '../shared/logger';
import { translateImage } from './image-translator';
import { mountFloatingButton, shouldMount } from './floating-button';
import {
  DEFAULT_SETTINGS,
  type Settings,
  type FloatingButtonPosition,
} from '../shared/settings-schema';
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
  // Re-evaluate floating-button skip conditions: SPA may have navigated to a
  // URL like youtube.com/watch where we no longer want the FAB.
  if (floatingApi && !shouldMount()) {
    unmountFloatingButton();
  } else if (!floatingApi && shouldMount()) {
    void bootFloatingButton();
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

// ---------------------------------------------------------------------------
// Floating button boot + lifecycle
// ---------------------------------------------------------------------------

const SETTINGS_KEY = 'settings';

let floatingApi: { unmount(): void; notifyStateChanged(s: PageState): void } | null = null;
let unsubFloatingState: (() => void) | null = null;

async function readSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return deepMergeDefaults(DEFAULT_SETTINGS, r[SETTINGS_KEY] ?? {});
}

function deepMergeDefaults<T>(base: T, patch: unknown): T {
  if (patch === undefined || patch === null) return base;
  if (typeof base !== 'object' || base === null) return patch as T;
  if (Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as object) };
  for (const [k, v] of Object.entries(patch as object)) {
    out[k] = deepMergeDefaults((base as Record<string, unknown>)[k], v);
  }
  return out as T;
}

async function writeFloatingPosition(pos: FloatingButtonPosition): Promise<void> {
  const current = await readSettings();
  current.ui.floatingButton.position = pos;
  await chrome.storage.local.set({ [SETTINGS_KEY]: current });
}

async function bootFloatingButton(): Promise<void> {
  if (floatingApi) return;
  if (!shouldMount()) return;
  const s = await readSettings();
  if (floatingApi) return;
  if (!s.ui.floatingButton.enabled) return;

  floatingApi = mountFloatingButton({
    initialState: getPageState(),
    initialPosition: s.ui.floatingButton.position,
    iconUrl: chrome.runtime.getURL('icons/48.png'),
    onToggle: () => toggleTranslate(),
    onPositionChange: (pos) => {
      void writeFloatingPosition(pos);
    },
    onOpenSettings: () => chrome.runtime.openOptionsPage(),
  });
  unsubFloatingState?.();
  unsubFloatingState = subscribeStateChange((next) => floatingApi?.notifyStateChanged(next));
}

function unmountFloatingButton(): void {
  if (!floatingApi) return;
  floatingApi.unmount();
  floatingApi = null;
  unsubFloatingState?.();
  unsubFloatingState = null;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (!changes[SETTINGS_KEY]) return;
  const next = changes[SETTINGS_KEY].newValue as Settings | undefined;
  const enabled = next?.ui?.floatingButton?.enabled ?? DEFAULT_SETTINGS.ui.floatingButton.enabled;
  if (enabled && !floatingApi) void bootFloatingButton();
  if (!enabled && floatingApi) unmountFloatingButton();
});

void bootFloatingButton();

logger.info('content', 'loaded on', location.hostname);
