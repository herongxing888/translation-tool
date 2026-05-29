import floatingButtonCss from './styles/floating-button.css?inline';
import type { PageState } from './index';
import type { FloatingButtonPosition } from '../shared/settings-schema';

export type { PageState, FloatingButtonPosition };

export interface MountOptions {
  initialState: PageState;
  initialPosition: FloatingButtonPosition;
  onToggle: () => void;
  onPositionChange: (pos: FloatingButtonPosition) => void;
  onOpenSettings: () => void;
}

export interface FloatingButtonAPI {
  unmount(): void;
  notifyStateChanged(state: PageState): void;
}

const HOST_ID = '__tt-floating-host';
const FAB_SIZE = 44;
const DRAG_THRESHOLD = 3;

const FAB_ICON_SVG = `<svg viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="tt-fab-bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3b82f6"/>
      <stop offset="1" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#tt-fab-bg)"/>
  <text x="34" y="64" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif" font-size="58" font-weight="700" fill="#ffffff" text-anchor="middle">A</text>
  <text x="92" y="108" font-family="'PingFang SC', 'Microsoft YaHei', 'Hiragino Sans GB', 'Noto Sans CJK SC', sans-serif" font-size="58" font-weight="700" fill="#ffffff" text-anchor="middle">文</text>
</svg>`;

let _currentApi: FloatingButtonAPI | null = null;

function clampPosition(pos: FloatingButtonPosition): FloatingButtonPosition {
  const maxRight = Math.max(0, window.innerWidth - FAB_SIZE);
  const maxBottom = Math.max(0, window.innerHeight - FAB_SIZE);
  return {
    rightOffset: Math.min(Math.max(0, pos.rightOffset), maxRight),
    bottomOffset: Math.min(Math.max(0, pos.bottomOffset), maxBottom),
  };
}

function applyPosition(root: HTMLElement, pos: FloatingButtonPosition) {
  root.style.right = `${pos.rightOffset}px`;
  root.style.bottom = `${pos.bottomOffset}px`;
}

export function mountFloatingButton(opts: MountOptions): FloatingButtonAPI {
  _currentApi?.unmount();

  const host = document.createElement('div') as HTMLElement & {
    __ttFab?: HTMLElement;
    __ttPanel?: HTMLElement;
    __ttConfirm?: HTMLButtonElement;
    __ttStatus?: HTMLElement;
    __ttSettingsLink?: HTMLAnchorElement;
  };
  host.id = HOST_ID;
  host.style.cssText = 'all:initial;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = floatingButtonCss;
  shadow.appendChild(style);

  const root = document.createElement('div');
  root.className = 'tt-root';
  shadow.appendChild(root);

  const fab = document.createElement('button');
  fab.className = 'tt-fab';
  fab.setAttribute('aria-label', '翻译工具');
  fab.innerHTML = FAB_ICON_SVG;
  root.appendChild(fab);

  host.__ttFab = fab;

  // ----- Panel -----
  const panel = document.createElement('div');
  panel.className = 'tt-panel';
  panel.setAttribute('hidden', '');
  const statusEl = document.createElement('div');
  statusEl.className = 'tt-status';
  panel.appendChild(statusEl);
  const confirmBtn = document.createElement('button');
  confirmBtn.className = 'tt-confirm';
  panel.appendChild(confirmBtn);
  const settingsLink = document.createElement('a');
  settingsLink.className = 'tt-settings';
  settingsLink.href = '#';
  settingsLink.textContent = '⚙ 打开设置';
  panel.appendChild(settingsLink);
  root.appendChild(panel);

  host.__ttPanel = panel;
  host.__ttConfirm = confirmBtn;
  host.__ttStatus = statusEl;
  host.__ttSettingsLink = settingsLink;

  let currentState: PageState = opts.initialState;

  function renderPanelCopy() {
    if (currentState === 'observing') {
      statusEl.textContent = '已翻译，点击还原原文';
      confirmBtn.textContent = '还原原文';
    } else {
      statusEl.textContent = '准备翻译当前页面';
      confirmBtn.textContent = '翻译当前页面';
    }
  }
  renderPanelCopy();

  function openPanel() {
    renderPanelCopy();
    panel.removeAttribute('hidden');
  }
  function closePanel() {
    panel.setAttribute('hidden', '');
  }

  confirmBtn.addEventListener('click', () => {
    opts.onToggle();
    closePanel();
  });

  settingsLink.addEventListener('click', (e) => {
    e.preventDefault();
    opts.onOpenSettings();
    closePanel();
  });

  function onDocPointerDown(ev: PointerEvent | MouseEvent) {
    if (panel.hasAttribute('hidden')) return;
    // composedPath includes shadow DOM; if event is inside our host, ignore
    const hasComposedPath = typeof (ev as Event).composedPath === 'function';
    if (!hasComposedPath) return; // fallback: don't close if we can't tell
    const path = (ev as Event).composedPath();
    if (path.includes(host)) return;
    closePanel();
  }
  document.addEventListener('pointerdown', onDocPointerDown);

  function onKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'Escape') closePanel();
  }
  document.addEventListener('keydown', onKeyDown);

  let position = clampPosition(opts.initialPosition);
  applyPosition(root, position);

  // ----- Pointer / drag -----
  type Phase = 'idle' | 'pending' | 'dragging';
  let phase: Phase = 'idle';
  let startX = 0;
  let startY = 0;
  let startPos!: FloatingButtonPosition;

  function onPointerDown(ev: PointerEvent | MouseEvent) {
    if (phase !== 'idle') return;
    phase = 'pending';
    startX = ev.clientX;
    startY = ev.clientY;
    startPos = position;
    if ('pointerId' in ev && typeof fab.setPointerCapture === 'function') {
      try { fab.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
    }
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
  }

  function onPointerMove(ev: PointerEvent | MouseEvent) {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (phase === 'pending' && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      phase = 'dragging';
    }
    if (phase === 'dragging') {
      // dx in client coords; rightOffset shrinks as we move right
      const next = clampPosition({
        rightOffset: startPos.rightOffset - dx,
        bottomOffset: startPos.bottomOffset - dy,
      });
      position = next;
      applyPosition(root, next);
    }
  }

  function detachDragListeners() {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
  }

  function onPointerUp(_ev: PointerEvent | MouseEvent) {
    const wasDragging = phase === 'dragging';
    phase = 'idle';
    detachDragListeners();
    if (wasDragging) {
      opts.onPositionChange(position);
    } else {
      // It was a click — placeholder for panel toggle (Task 8)
      togglePanel();
    }
  }

  function onPointerCancel(_ev: PointerEvent | MouseEvent) {
    phase = 'idle';
    detachDragListeners();
    // Restore pre-drag position
    position = startPos;
    applyPosition(root, position);
  }

  fab.addEventListener('pointerdown', onPointerDown as EventListener);

  // ----- Window resize re-clamp -----
  function onResize() {
    position = clampPosition(position);
    applyPosition(root, position);
  }
  window.addEventListener('resize', onResize);

  function togglePanel() {
    if (panel.hasAttribute('hidden')) openPanel();
    else closePanel();
  }

  (document.documentElement ?? document.body).appendChild(host);

  const api: FloatingButtonAPI = {
    unmount() {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      detachDragListeners();
      host.remove();
      if (_currentApi === api) _currentApi = null;
    },
    notifyStateChanged(next) {
      currentState = next;
      if (!panel.hasAttribute('hidden')) renderPanelCopy();
    },
  };
  _currentApi = api;
  return api;
}

export function shouldMount(): boolean {
  if (window.top !== window) return false;

  const protocol = window.location.protocol;
  if (protocol !== 'http:' && protocol !== 'https:') return false;

  if (document.contentType && document.contentType !== 'text/html') return false;

  const hostname = window.location.hostname;
  const pathname = window.location.pathname;
  if (
    (hostname === 'youtube.com' || hostname.endsWith('.youtube.com')) &&
    pathname.startsWith('/watch')
  ) {
    return false;
  }

  return true;
}
