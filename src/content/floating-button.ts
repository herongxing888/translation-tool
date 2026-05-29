import floatingButtonCss from './styles/floating-button.css?inline';
import type { PageState } from './index';
import type { FloatingButtonPosition } from '../shared/settings-schema';

export type { PageState, FloatingButtonPosition };

export interface MountOptions {
  initialState: PageState;
  initialPosition: FloatingButtonPosition;
  iconUrl: string;
  onToggle: () => void;
  onPositionChange: (pos: FloatingButtonPosition) => void;
  onOpenSettings: () => void;
}

export interface FloatingButtonAPI {
  unmount(): void;
  notifyStateChanged(state: PageState): void;
}

const HOST_ID = '__tt-floating-host';
const FAB_SIZE = 56;
const DRAG_THRESHOLD = 3;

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
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div') as HTMLElement & { __ttFab?: HTMLElement };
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
  const img = document.createElement('img');
  img.src = opts.iconUrl;
  img.alt = '';
  fab.appendChild(img);
  root.appendChild(fab);

  host.__ttFab = fab;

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

  // ----- Panel (filled in Task 8) -----
  function togglePanel() {
    // placeholder
  }

  (document.documentElement ?? document.body).appendChild(host);

  return {
    unmount() {
      window.removeEventListener('resize', onResize);
      detachDragListeners();
      host.remove();
    },
    notifyStateChanged(_state) {
      // implemented in Task 8
    },
  };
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
