import { logger } from '../shared/logger';
import { sha256Hex } from '../shared/hash';
import type {
  TranslateRequest,
  TranslateImageResponse,
  TranslateErrorResponse,
} from '../shared/messages';

interface BubbleState {
  bubble: HTMLDivElement;
  imageEl: HTMLImageElement;
  cleanup: () => void;
}

const bubbles = new WeakMap<HTMLImageElement, BubbleState>();

export async function translateImage(srcUrl: string): Promise<void> {
  // Locate the image element matching srcUrl. If multiple images share the same
  // URL, prefer the one most visible (largest intersection with viewport).
  const candidates = Array.from(document.querySelectorAll<HTMLImageElement>('img'))
    .filter((img) => img.currentSrc === srcUrl || img.src === srcUrl);
  if (candidates.length === 0) {
    logger.warn('img', 'no matching img element for', srcUrl);
    return;
  }
  const imageEl = pickMostVisible(candidates);

  // Show loading bubble.
  const bubble = showBubble(imageEl, '识别和翻译中…', { loading: true });

  try {
    const dataUrl = await fetchAsDataUrl(srcUrl);
    const bytesHash = await sha256Hex(dataUrl);

    const req: TranslateRequest = {
      kind: 'translate-image',
      contentType: 'image',
      requestId: `img-${Date.now()}`,
      dataUrl,
      imageBytesHashHint: bytesHash,
    };

    const resp = (await chrome.runtime.sendMessage(req)) as TranslateImageResponse | TranslateErrorResponse;
    if (!resp.ok) {
      bubble.setContent(`失败：${resp.error}`, { error: true });
      return;
    }
    bubble.setContent((resp as TranslateImageResponse).translation, { loading: false });
  } catch (e) {
    logger.error('img', 'translateImage failed', e);
    bubble.setContent(`失败：${(e as Error).message}`, { error: true });
  }
}

async function fetchAsDataUrl(srcUrl: string): Promise<string> {
  // First try a direct fetch from the page context (respects page referer).
  try {
    const res = await fetch(srcUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await blobToDataUrl(await res.blob());
  } catch (e) {
    logger.debug('img', 'direct fetch failed, asking background to fetch', e);
  }
  // Background-side fetch (different referer/origin); only useful for cross-origin or referrer-blocked images.
  const resp = await chrome.runtime.sendMessage({ kind: 'fetch-image-bytes', srcUrl }) as
    | { ok: true; dataUrl: string } | { ok: false; error: string };
  if (!resp.ok) throw new Error(resp.error);
  return resp.dataUrl;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function pickMostVisible(els: HTMLImageElement[]): HTMLImageElement {
  let best = els[0];
  let bestArea = -1;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const vw = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
    const vh = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    const area = Math.max(0, vw) * Math.max(0, vh);
    if (area > bestArea) { bestArea = area; best = el; }
  }
  return best;
}

interface BubbleHandle {
  setContent: (text: string, opts: { loading?: boolean; error?: boolean }) => void;
}

function showBubble(
  imageEl: HTMLImageElement,
  initial: string,
  initialOpts: { loading?: boolean; error?: boolean },
): BubbleHandle {
  // Remove any previous bubble on this image.
  bubbles.get(imageEl)?.cleanup();

  const bubble = document.createElement('div');
  bubble.className = 'tt-image-bubble';
  bubble.style.cssText = bubbleBaseStyle();
  bubble.dataset.loading = initialOpts.loading ? '1' : '0';
  bubble.dataset.error = initialOpts.error ? '1' : '0';
  applyVisualState(bubble);

  const body = document.createElement('div');
  body.className = 'tt-image-bubble-body';
  body.textContent = initial;
  body.style.cssText = 'white-space: pre-wrap; line-height: 1.5;';

  const close = document.createElement('button');
  close.textContent = '×';
  close.style.cssText = 'position:absolute;top:4px;right:6px;background:transparent;border:0;color:#fff;font-size:18px;cursor:pointer;line-height:1';
  close.onclick = () => state.cleanup();

  const copy = document.createElement('button');
  copy.textContent = '📋';
  copy.title = '复制译文';
  copy.style.cssText = 'position:absolute;top:4px;right:28px;background:transparent;border:0;color:#fff;font-size:14px;cursor:pointer;line-height:1';
  copy.onclick = () => navigator.clipboard.writeText(body.textContent ?? '').catch(() => {});

  bubble.appendChild(close);
  bubble.appendChild(copy);
  bubble.appendChild(body);
  document.body.appendChild(bubble);
  positionBubble(bubble, imageEl);

  const onScroll = () => positionBubble(bubble, imageEl);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onScroll);

  const state: BubbleState = {
    bubble, imageEl,
    cleanup: () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      bubble.remove();
      bubbles.delete(imageEl);
    },
  };
  bubbles.set(imageEl, state);

  return {
    setContent: (text, opts) => {
      body.textContent = text;
      bubble.dataset.loading = opts.loading ? '1' : '0';
      bubble.dataset.error = opts.error ? '1' : '0';
      applyVisualState(bubble);
    },
  };
}

function positionBubble(bubble: HTMLDivElement, img: HTMLImageElement): void {
  const r = img.getBoundingClientRect();
  const top = Math.max(window.scrollY + r.top + 8, 8);
  const left = Math.min(window.scrollX + r.right - 320 - 8, window.scrollX + window.innerWidth - 320 - 8);
  bubble.style.top = top + 'px';
  bubble.style.left = Math.max(8, left) + 'px';
}

function bubbleBaseStyle(): string {
  return [
    'position:absolute',
    'z-index:2147483647',
    'width:320px',
    'max-height:60vh',
    'overflow:auto',
    'padding:12px 28px 12px 12px',
    'background:rgba(20,20,20,0.92)',
    'color:#fff',
    'border-radius:8px',
    'box-shadow:0 4px 12px rgba(0,0,0,0.4)',
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
    'font-size:13px',
  ].join(';');
}

function applyVisualState(bubble: HTMLDivElement): void {
  if (bubble.dataset.error === '1') {
    bubble.style.background = 'rgba(120,20,20,0.92)';
  } else if (bubble.dataset.loading === '1') {
    bubble.style.background = 'rgba(20,20,20,0.85)';
  } else {
    bubble.style.background = 'rgba(20,20,20,0.92)';
  }
}
