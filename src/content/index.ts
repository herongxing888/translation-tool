import { extractTranslationUnits, injectTranslations, removeAllTranslations } from './dom-scanner';
import { logger } from '../shared/logger';
import { translateImage } from './image-translator';
import type {
  TranslateRequest,
  TranslateTextResponse,
  TranslateErrorResponse,
} from '../shared/messages';

type State = 'idle' | 'translating' | 'translated';
let state: State = 'idle';
let activeRequestId: string | null = null;

async function translatePage(): Promise<void> {
  if (state === 'translating') {
    // Cancel in-flight, revert to previous state.
    if (activeRequestId) {
      try {
        await chrome.runtime.sendMessage({ kind: 'cancel', requestId: activeRequestId });
      } catch (e) { logger.warn('content', 'cancel failed', e); }
    }
    state = 'idle';
    return;
  }
  if (state === 'translated') {
    removeAllTranslations();
    state = 'idle';
    return;
  }

  state = 'translating';
  const units = extractTranslationUnits(document.body);
  if (units.length === 0) {
    state = 'idle';
    logger.info('content', 'no translatable text found');
    return;
  }

  const requestId = `webpage-${Date.now()}`;
  activeRequestId = requestId;
  const req: TranslateRequest = {
    kind: 'translate-text-batch',
    contentType: 'webpage',
    requestId,
    items: units.map((u) => ({ id: u.id, text: u.text })),
  };

  let resp: TranslateTextResponse | TranslateErrorResponse;
  try {
    resp = await chrome.runtime.sendMessage(req);
  } catch (e) {
    logger.error('content', 'sendMessage failed', e);
    state = 'idle';
    activeRequestId = null;
    return;
  }
  activeRequestId = null;

  if (!resp.ok) {
    logger.warn('content', 'translation failed', resp.error);
    state = 'idle';
    alert(`翻译失败：${resp.error}`);
    return;
  }

  injectTranslations(resp.results);
  state = 'translated';
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.kind === 'toggle-translate-page') {
    translatePage().then(() => sendResponse({ ok: true, state }));
    return true;
  }
  if (msg?.kind === 'context-menu-translate-image') {
    translateImage(msg.srcUrl).then(() => sendResponse({ ok: true }));
    return true;
  }
  return undefined;
});

// SPA route changes: when URL changes without a full page load, reset state
// so the user can re-trigger translation cleanly on the new view.
const origPushState = history.pushState;
const origReplaceState = history.replaceState;
let lastUrl = location.href;

function onRouteChange() {
  if (location.href === lastUrl) return;
  lastUrl = location.href;
  logger.info('content', 'SPA route change detected; clearing translation state');
  if (state === 'translated') {
    removeAllTranslations();
    state = 'idle';
  }
  if (activeRequestId) {
    chrome.runtime.sendMessage({ kind: 'cancel', requestId: activeRequestId }).catch(() => {});
    activeRequestId = null;
    state = 'idle';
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
