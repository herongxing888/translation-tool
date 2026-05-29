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

export function mountFloatingButton(opts: MountOptions): FloatingButtonAPI {
  const existing = document.getElementById(HOST_ID);
  if (existing) existing.remove();

  const host = document.createElement('div');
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

  (document.documentElement ?? document.body).appendChild(host);

  return {
    unmount() {
      host.remove();
    },
    notifyStateChanged(_state) {
      // implemented later
    },
  };
}

export function shouldMount(): boolean {
  return true; // refined in Task 6
}
