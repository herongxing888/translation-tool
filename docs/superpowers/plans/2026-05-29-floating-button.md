# 网页浮动按钮 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给所有 http(s) 网页注入一个可拖动的浮动按钮 (FAB)，点击弹出小面板，用户点确认即触发当前页面翻译，再点一次还原；位置记忆，可在 Options 中关闭。

**Architecture:** 新增 `src/content/floating-button.ts`（纯原生 DOM + closed shadow root + 内联 CSS）独立处理 UI、拖动、面板和状态显示，不知道翻译怎么发生；`src/content/index.ts` 把翻译状态机的 `toggleTranslate / getPageState / subscribeStateChange` 暴露给它，并在启动时根据 settings 装载/卸载。设置新增 `ui.floatingButton.{enabled, position}` 字段；manifest 把图标加入 `web_accessible_resources`。

**Tech Stack:** TypeScript, Vite (`?inline` CSS import for shadow DOM), Chrome MV3 (`chrome.storage.local`, `chrome.runtime.getURL`, `chrome.runtime.openOptionsPage`), vitest + happy-dom for unit tests.

**Spec:** `docs/superpowers/specs/2026-05-25-floating-button-design.md`

---

## File Structure

**Create:**
- `src/content/floating-button.ts` — mount/unmount, shadow DOM, drag, panel, state display
- `src/content/styles/floating-button.css` — all shadow-DOM-scoped styles
- `tests/unit/floating-button.test.ts` — unit tests (mount, skip, drag, clamp, panel)

**Modify:**
- `src/shared/settings-schema.ts` — add `ui.floatingButton` field + default
- `src/manifest.ts` — add `web_accessible_resources` for icons
- `src/content/index.ts` — lift `state` to module-level; export `toggleTranslate`, `getPageState`, `subscribeStateChange`; boot floating button; listen to settings change
- `src/options/options.html` — new "页面 UI" section with checkbox
- `src/options/options.ts` — read/write the new `ui.floatingButton.enabled` field

---

## Task 1: 扩展 settings schema 加 ui.floatingButton

**Files:**
- Modify: `src/shared/settings-schema.ts`

- [ ] **Step 1: 修改 schema 增加 UI 字段和默认值**

替换 `src/shared/settings-schema.ts` 全文：

```ts
export type TextProviderId = 'bing' | 'google-free' | 'deepseek' | 'kimi';
export type ImageProviderId = 'deepseek-vl' | 'kimi-vision';

export interface FloatingButtonPosition {
  rightOffset: number;
  bottomOffset: number;
}

export interface Settings {
  providers: {
    webpage: TextProviderId;
    subtitle: TextProviderId;
    image: ImageProviderId;
  };
  apiKeys: Partial<Record<TextProviderId | ImageProviderId, string>>;
  freeEngineFallback: {
    primary: 'bing' | 'google-free';
    secondary: 'bing' | 'google-free';
  };
  subtitleStyle: {
    fontSize: 'sm' | 'md' | 'lg';
    position: 'top' | 'bottom';
    showOriginal: boolean;
  };
  cache: {
    maxSizeMB: number;
  };
  ui: {
    floatingButton: {
      enabled: boolean;
      position: FloatingButtonPosition;
    };
  };
}

export const DEFAULT_SETTINGS: Settings = {
  providers: {
    webpage: 'bing',
    subtitle: 'bing',
    image: 'deepseek-vl',
  },
  apiKeys: {},
  freeEngineFallback: {
    primary: 'bing',
    secondary: 'google-free',
  },
  subtitleStyle: {
    fontSize: 'md',
    position: 'bottom',
    showOriginal: true,
  },
  cache: {
    maxSizeMB: 200,
  },
  ui: {
    floatingButton: {
      enabled: true,
      position: { rightOffset: 24, bottomOffset: 24 },
    },
  },
};
```

- [ ] **Step 2: typecheck 通过**

Run: `pnpm typecheck`
Expected: PASS（旧测试 / 调用方都用 mergeDeep，于是不会因为缺字段而 break）

- [ ] **Step 3: 跑 settings-store 测试确认旧测试仍通过**

Run: `pnpm test -- settings-store`
Expected: 4 个 test 全部 PASS（DEFAULT_SETTINGS 扩展不影响合并逻辑）

- [ ] **Step 4: commit**

```bash
git add src/shared/settings-schema.ts
git commit -m "feat(settings): add ui.floatingButton schema + defaults"
```

---

## Task 2: manifest 加 web_accessible_resources

**Files:**
- Modify: `src/manifest.ts`

- [ ] **Step 1: 在 defineManifest 配置里加 web_accessible_resources 字段**

替换 `src/manifest.ts` 全文：

```ts
import { defineManifest } from '@crxjs/vite-plugin';
import pkg from '../package.json';

export default defineManifest({
  manifest_version: 3,
  name: 'Translation Tool',
  version: pkg.version,
  description: 'English → 简体中文 网页/图片/YouTube 字幕翻译',
  permissions: ['storage', 'contextMenus', 'activeTab', 'scripting'],
  host_permissions: ['<all_urls>'],
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['src/content/index.ts'],
      css: ['src/content/styles/webpage-bilingual.css'],
      run_at: 'document_idle',
    },
    {
      matches: ['*://*.youtube.com/*'],
      js: ['src/content/youtube/controller.ts'],
      css: ['src/content/styles/youtube-overlay.css'],
      run_at: 'document_idle',
    },
  ],
  action: {
    default_popup: 'src/popup/popup.html',
    default_icon: {
      '16': 'icons/16.png',
      '48': 'icons/48.png',
      '128': 'icons/128.png',
    },
  },
  options_page: 'src/options/options.html',
  icons: {
    '16': 'icons/16.png',
    '48': 'icons/48.png',
    '128': 'icons/128.png',
  },
  commands: {
    'toggle-translate': {
      suggested_key: { default: 'Alt+A' },
      description: '翻译/还原当前网页',
    },
  },
  web_accessible_resources: [
    {
      resources: ['icons/16.png', 'icons/48.png', 'icons/128.png'],
      matches: ['<all_urls>'],
    },
  ],
});
```

- [ ] **Step 2: build 验证 manifest 合法**

Run: `pnpm build`
Expected: 编译成功；`dist/manifest.json` 含 `web_accessible_resources` 数组

- [ ] **Step 3: commit**

```bash
git add src/manifest.ts
git commit -m "feat(manifest): expose icon files via web_accessible_resources"
```

---

## Task 3: content/index.ts 暴露 toggleTranslate / getPageState / subscribeStateChange

**Files:**
- Modify: `src/content/index.ts`

- [ ] **Step 1: 重构 — 把 state 改成"带订阅的"模块级变量，导出 API**

把 `src/content/index.ts` 顶部到 message listener 之间的部分改写成：

```ts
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
  for (const s of stateSubscribers) {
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
```

把原 `state = 'observing';`、`state = 'idle';` 全部改成 `setState('observing'|'idle')`。具体：

- 第 49 行 `state = 'observing';` → `setState('observing');`
- `stopAndRestore` 函数末尾 `state = 'idle';` → `setState('idle');`

把第 31 行 `function toggleTranslate(): void {` 改为 `export function toggleTranslate(): void {`（如上）。

文件其余部分（onIntersect / scheduleFlush / flush / stopAndRestore / message listener / SPA hook / logger.info）原样保留。

- [ ] **Step 2: typecheck + 现有测试通过**

Run: `pnpm typecheck && pnpm test`
Expected: PASS（没有任何测试直接 import 这个文件 — chrome.runtime listener 用的 sendResponse 还是返回 `{ ok: true, state }`，外部调用方为 popup.ts 一直用的就是这个对象形状）

- [ ] **Step 3: commit**

```bash
git add src/content/index.ts
git commit -m "refactor(content): expose toggleTranslate/getPageState/subscribeStateChange"
```

---

## Task 4: 创建 floating-button.css

**Files:**
- Create: `src/content/styles/floating-button.css`

- [ ] **Step 1: 写 CSS — FAB + 面板 + 暗色模式**

新建 `src/content/styles/floating-button.css`：

```css
:host {
  all: initial;
}

.tt-root {
  position: fixed;
  z-index: 2147483647;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  color: #1f2937;
}

.tt-fab {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  border: none;
  background: #ffffff;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
  cursor: grab;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  touch-action: none;
  user-select: none;
}
.tt-fab:active {
  cursor: grabbing;
}
.tt-fab img {
  width: 36px;
  height: 36px;
  pointer-events: none;
}

.tt-panel {
  position: absolute;
  width: 240px;
  background: #ffffff;
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  padding: 16px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.tt-panel[hidden] {
  display: none;
}

.tt-status {
  font-size: 13px;
  color: #4b5563;
  line-height: 1.5;
}

.tt-confirm {
  height: 36px;
  border: none;
  border-radius: 6px;
  background: #2563eb;
  color: #ffffff;
  font-size: 14px;
  cursor: pointer;
}
.tt-confirm:hover {
  background: #1d4ed8;
}

.tt-settings {
  font-size: 12px;
  color: #6b7280;
  text-decoration: none;
  text-align: center;
}
.tt-settings:hover {
  color: #2563eb;
}

@media (prefers-color-scheme: dark) {
  .tt-root {
    color: #e5e7eb;
  }
  .tt-fab {
    background: #1f2937;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
  }
  .tt-panel {
    background: #1f2937;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
  }
  .tt-status {
    color: #d1d5db;
  }
  .tt-settings {
    color: #9ca3af;
  }
}
```

- [ ] **Step 2: commit**

```bash
git add src/content/styles/floating-button.css
git commit -m "feat(content): floating-button shadow-DOM styles"
```

---

## Task 5: TDD — mount() / unmount() 创建并移除 host

**Files:**
- Create: `tests/unit/floating-button.test.ts`
- Create: `src/content/floating-button.ts`

- [ ] **Step 1: 写第一个失败测试 — mount 创建 host + shadow root，unmount 移除**

新建 `tests/unit/floating-button.test.ts`：

```ts
import { describe, expect, it, beforeEach } from 'vitest';
import { mountFloatingButton } from '../../src/content/floating-button';

function defaultOpts() {
  return {
    initialState: 'idle' as const,
    initialPosition: { rightOffset: 24, bottomOffset: 24 },
    iconUrl: 'icon://48.png',
    onToggle: () => {},
    onPositionChange: () => {},
    onOpenSettings: () => {},
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  const old = document.getElementById('__tt-floating-host');
  if (old) old.remove();
  // Reset window size to a known viewport
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
});

describe('mountFloatingButton', () => {
  it('creates host element with closed shadow root and FAB', () => {
    const api = mountFloatingButton(defaultOpts());
    const host = document.getElementById('__tt-floating-host');
    expect(host).not.toBeNull();
    // We cannot access closed shadow root from outside; verify via api
    expect(api).toBeDefined();
    expect(typeof api.unmount).toBe('function');
    expect(typeof api.notifyStateChanged).toBe('function');
  });

  it('unmount removes host element', () => {
    const api = mountFloatingButton(defaultOpts());
    expect(document.getElementById('__tt-floating-host')).not.toBeNull();
    api.unmount();
    expect(document.getElementById('__tt-floating-host')).toBeNull();
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test -- floating-button`
Expected: FAIL — `Failed to resolve import "../../src/content/floating-button"`

- [ ] **Step 3: 实现最小的 mount / unmount**

新建 `src/content/floating-button.ts`：

```ts
import floatingButtonCss from './styles/floating-button.css?inline';

export type PageState = 'idle' | 'observing';

export interface FloatingButtonPosition {
  rightOffset: number;
  bottomOffset: number;
}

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
```

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test -- floating-button`
Expected: 2 PASS

- [ ] **Step 5: commit**

```bash
git add src/content/floating-button.ts tests/unit/floating-button.test.ts
git commit -m "feat(content): floating-button mount/unmount skeleton"
```

---

## Task 6: TDD — shouldMount() 跳过 iframe / 非 http(s) / YouTube watch

**Files:**
- Modify: `tests/unit/floating-button.test.ts`
- Modify: `src/content/floating-button.ts`

- [ ] **Step 1: 追加测试**

在 `tests/unit/floating-button.test.ts` 末尾追加：

```ts
import { shouldMount } from '../../src/content/floating-button';

describe('shouldMount', () => {
  const origLocation = window.location;
  const origTop = window.top;

  function setLocation(href: string, contentType = 'text/html') {
    const url = new URL(href);
    Object.defineProperty(window, 'location', {
      value: {
        href: url.href,
        protocol: url.protocol,
        hostname: url.hostname,
        pathname: url.pathname,
      },
      configurable: true,
    });
    Object.defineProperty(document, 'contentType', {
      value: contentType,
      configurable: true,
    });
  }

  function setTopFrame(isTop: boolean) {
    Object.defineProperty(window, 'top', {
      value: isTop ? window : { fake: 'parent' },
      configurable: true,
    });
  }

  beforeEach(() => {
    setTopFrame(true);
    setLocation('https://example.com/');
  });

  afterAll(() => {
    Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
    Object.defineProperty(window, 'top', { value: origTop, configurable: true });
  });

  it('returns true on normal http(s) top frame', () => {
    expect(shouldMount()).toBe(true);
  });

  it('returns false inside an iframe', () => {
    setTopFrame(false);
    expect(shouldMount()).toBe(false);
  });

  it('returns false on chrome://', () => {
    setLocation('chrome://extensions/');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on about:blank', () => {
    setLocation('about:blank');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on non-html content type', () => {
    setLocation('https://example.com/file.pdf', 'application/pdf');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on youtube.com/watch', () => {
    setLocation('https://www.youtube.com/watch?v=abc123');
    expect(shouldMount()).toBe(false);
  });

  it('returns true on non-watch youtube pages (e.g. homepage)', () => {
    setLocation('https://www.youtube.com/');
    expect(shouldMount()).toBe(true);
  });
});
```

并在文件顶部 import 中加入 `afterAll`：

```ts
import { describe, expect, it, beforeEach, afterAll } from 'vitest';
```

- [ ] **Step 2: 跑测试确认前 6 个测 fail（旧的 2 个 pass，新加的 6 个失败 — `shouldMount` 永远返回 true）**

Run: `pnpm test -- floating-button`
Expected: 2 pass + 6 fail（about:blank / iframe / chrome:// / pdf / youtube watch 这几条 expect false 不满足）

- [ ] **Step 3: 实现 shouldMount 真实逻辑**

替换 `src/content/floating-button.ts` 中的 `shouldMount`：

```ts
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
```

- [ ] **Step 4: 跑测试确认全部通过**

Run: `pnpm test -- floating-button`
Expected: 9 PASS

- [ ] **Step 5: commit**

```bash
git add tests/unit/floating-button.test.ts src/content/floating-button.ts
git commit -m "feat(content): shouldMount guards for iframe / non-http / youtube watch"
```

---

## Task 7: TDD — 点击 vs 拖动判定 + 位置持久化

**Files:**
- Modify: `tests/unit/floating-button.test.ts`
- Modify: `src/content/floating-button.ts`

- [ ] **Step 1: 追加测试**

在 `tests/unit/floating-button.test.ts` 末尾追加：

```ts
import { vi } from 'vitest';

function pointerEvent(type: string, x: number, y: number) {
  // Fallback when PointerEvent isn't constructible: dispatch a MouseEvent
  // that carries the same fields used by the implementation.
  try {
    return new PointerEvent(type, {
      pointerId: 1,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    });
  } catch {
    return new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true });
  }
}

function getFab(): HTMLElement {
  // The FAB sits inside a closed shadow root which we can't query from outside.
  // The implementation also stores the FAB reference on the host for test access.
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttFab?: HTMLElement;
  };
  return host.__ttFab!;
}

describe('FAB pointer behavior', () => {
  it('treats pointerdown→up with <3px movement as a click (opens panel via onToggle? NO — opens panel)', () => {
    const onToggle = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onToggle });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));

    // Click opens panel (not toggle translate directly)
    // Panel toggle is observed indirectly: a subsequent click closes it.
    // Here we only assert that onToggle is NOT called (panel != translate).
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('treats pointerdown→move>3px→up as a drag (no click, position written)', () => {
    const onPositionChange = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onPositionChange });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 1000, 700));
    document.dispatchEvent(pointerEvent('pointermove', 500, 400));
    document.dispatchEvent(pointerEvent('pointerup', 500, 400));

    expect(onPositionChange).toHaveBeenCalledTimes(1);
    const pos = onPositionChange.mock.calls[0][0];
    expect(pos).toHaveProperty('rightOffset');
    expect(pos).toHaveProperty('bottomOffset');
    expect(pos.rightOffset).toBeGreaterThanOrEqual(0);
    expect(pos.bottomOffset).toBeGreaterThanOrEqual(0);
  });

  it('pointercancel during drag does not write position', () => {
    const onPositionChange = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onPositionChange });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 1000, 700));
    document.dispatchEvent(pointerEvent('pointermove', 500, 400));
    document.dispatchEvent(pointerEvent('pointercancel', 500, 400));

    expect(onPositionChange).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 跑测试确认 3 个新测 fail（FAB 还没绑定 pointer handler 且 host 上没 __ttFab）**

Run: `pnpm test -- floating-button`
Expected: 旧 9 个 PASS + 3 个 FAIL

- [ ] **Step 3: 实现 pointer 行为 + 位置持久化 + 暴露 __ttFab**

完整替换 `src/content/floating-button.ts`：

```ts
import floatingButtonCss from './styles/floating-button.css?inline';

export type PageState = 'idle' | 'observing';

export interface FloatingButtonPosition {
  rightOffset: number;
  bottomOffset: number;
}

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
  let startPos: FloatingButtonPosition = position;

  function onPointerDown(ev: PointerEvent | MouseEvent) {
    phase = 'pending';
    startX = ev.clientX;
    startY = ev.clientY;
    startPos = position;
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

function applyPosition(root: HTMLElement, pos: FloatingButtonPosition) {
  root.style.right = `${pos.rightOffset}px`;
  root.style.bottom = `${pos.bottomOffset}px`;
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
```

- [ ] **Step 4: 跑测试**

Run: `pnpm test -- floating-button`
Expected: 12 PASS

- [ ] **Step 5: commit**

```bash
git add tests/unit/floating-button.test.ts src/content/floating-button.ts
git commit -m "feat(content): FAB drag + click discrimination + position persist"
```

---

## Task 8: TDD — 面板开关 + 状态显示 + 主按钮触发翻译

**Files:**
- Modify: `tests/unit/floating-button.test.ts`
- Modify: `src/content/floating-button.ts`

- [ ] **Step 1: 追加测试**

在 `tests/unit/floating-button.test.ts` 末尾追加：

```ts
function getPanel(): HTMLElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttPanel?: HTMLElement;
  };
  return host.__ttPanel!;
}

function getConfirmButton(): HTMLButtonElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttConfirm?: HTMLButtonElement;
  };
  return host.__ttConfirm!;
}

function getStatusEl(): HTMLElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttStatus?: HTMLElement;
  };
  return host.__ttStatus!;
}

describe('panel state display', () => {
  it('panel is hidden initially', () => {
    mountFloatingButton(defaultOpts());
    const panel = getPanel();
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('clicking FAB toggles panel visibility', () => {
    mountFloatingButton(defaultOpts());
    const fab = getFab();
    const panel = getPanel();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(panel.hasAttribute('hidden')).toBe(false);
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('shows idle copy when state is idle', () => {
    mountFloatingButton({ ...defaultOpts(), initialState: 'idle' });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('准备翻译当前页面');
    expect(getConfirmButton().textContent).toBe('翻译当前页面');
  });

  it('shows observing copy when state is observing', () => {
    mountFloatingButton({ ...defaultOpts(), initialState: 'observing' });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('已翻译，点击还原原文');
    expect(getConfirmButton().textContent).toBe('还原原文');
  });

  it('confirm button calls onToggle and closes panel', () => {
    const onToggle = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onToggle });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    const panel = getPanel();
    const confirm = getConfirmButton();
    confirm.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('notifyStateChanged updates panel copy on next open', () => {
    const api = mountFloatingButton({ ...defaultOpts(), initialState: 'idle' });
    const fab = getFab();
    api.notifyStateChanged('observing');
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('已翻译，点击还原原文');
  });

  it('Escape key closes panel', () => {
    mountFloatingButton(defaultOpts());
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getPanel().hasAttribute('hidden')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(getPanel().hasAttribute('hidden')).toBe(true);
  });

  it('settings link calls onOpenSettings and closes panel', () => {
    const onOpenSettings = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onOpenSettings });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
      __ttSettingsLink?: HTMLAnchorElement;
    };
    host.__ttSettingsLink!.click();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(getPanel().hasAttribute('hidden')).toBe(true);
  });
});
```

- [ ] **Step 2: 跑测试确认 8 个新测 fail**

Run: `pnpm test -- floating-button`
Expected: 旧 12 PASS + 8 FAIL

- [ ] **Step 3: 实现面板 — 增加 panel/status/confirm/settings 元素，状态切换，事件处理**

修改 `src/content/floating-button.ts` 的 `mountFloatingButton` —— 在 `host.__ttFab = fab;` 之后、`let position = clampPosition(opts.initialPosition);` 之前插入：

```ts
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
    const path = (ev as any).composedPath ? (ev as any).composedPath() : [];
    if (path.includes(host)) return;
    closePanel();
  }
  document.addEventListener('pointerdown', onDocPointerDown);

  function onKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'Escape') closePanel();
  }
  document.addEventListener('keydown', onKeyDown);
```

把 host 类型扩展（在文件顶部 `const HOST_ID` 附近 / 在 mountFloatingButton 内部 host 声明那行）：

```ts
  const host = document.createElement('div') as HTMLElement & {
    __ttFab?: HTMLElement;
    __ttPanel?: HTMLElement;
    __ttConfirm?: HTMLButtonElement;
    __ttStatus?: HTMLElement;
    __ttSettingsLink?: HTMLAnchorElement;
  };
```

替换 `togglePanel()` 实现：

```ts
  function togglePanel() {
    if (panel.hasAttribute('hidden')) openPanel();
    else closePanel();
  }
```

替换 `notifyStateChanged` 实现并扩展 `unmount` 卸载额外监听：

```ts
  return {
    unmount() {
      window.removeEventListener('resize', onResize);
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      detachDragListeners();
      host.remove();
    },
    notifyStateChanged(next) {
      currentState = next;
      if (!panel.hasAttribute('hidden')) renderPanelCopy();
    },
  };
```

- [ ] **Step 4: 跑测试**

Run: `pnpm test -- floating-button`
Expected: 20 PASS

- [ ] **Step 5: commit**

```bash
git add tests/unit/floating-button.test.ts src/content/floating-button.ts
git commit -m "feat(content): floating-button panel with state-aware copy + dismiss"
```

---

## Task 9: 在 content/index.ts 接入浮动按钮

**Files:**
- Modify: `src/content/index.ts`

- [ ] **Step 1: 在 index.ts 末尾（logger.info 之前）添加 boot + storage listener**

打开 `src/content/index.ts`，在 `logger.info('content', 'loaded on', location.hostname);` 之前插入：

```ts
// ---------------------------------------------------------------------------
// Floating button boot + lifecycle
// ---------------------------------------------------------------------------

import { mountFloatingButton, shouldMount } from './floating-button';
import { DEFAULT_SETTINGS, type Settings, type FloatingButtonPosition } from '../shared/settings-schema';

const SETTINGS_KEY = 'settings';

let floatingApi: { unmount(): void; notifyStateChanged(s: PageState): void } | null = null;
let unsubFloatingState: (() => void) | null = null;

async function readSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  const merged = deepMergeDefaults(DEFAULT_SETTINGS, r[SETTINGS_KEY] ?? {});
  return merged;
}

function deepMergeDefaults<T>(base: T, patch: any): T {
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
  if (!s.ui.floatingButton.enabled) return;

  floatingApi = mountFloatingButton({
    initialState: getPageState(),
    initialPosition: s.ui.floatingButton.position,
    iconUrl: chrome.runtime.getURL('icons/48.png'),
    onToggle: () => toggleTranslate(),
    onPositionChange: (pos) => { void writeFloatingPosition(pos); },
    onOpenSettings: () => chrome.runtime.openOptionsPage(),
  });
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
```

- [ ] **Step 2: typecheck**

Run: `pnpm typecheck`
Expected: PASS

- [ ] **Step 3: 全测试**

Run: `pnpm test`
Expected: 全部 PASS

- [ ] **Step 4: commit**

```bash
git add src/content/index.ts
git commit -m "feat(content): boot floating button + react to settings.ui changes"
```

---

## Task 10: Options 页 — 加"页面 UI"section + checkbox

**Files:**
- Modify: `src/options/options.html`
- Modify: `src/options/options.ts`

- [ ] **Step 1: 在 options.html "缓存" section 之前插入新 section**

在 `<section>` for 缓存 之前插入：

```html
    <section>
      <h2>页面 UI</h2>
      <div class="row">
        <label for="ui-floating-enabled">显示页面浮动按钮</label>
        <input id="ui-floating-enabled" type="checkbox" />
      </div>
    </section>
```

- [ ] **Step 2: 修改 options.ts 处理新字段**

修改 `src/options/options.ts`：

在 `populate` 函数末尾（`$<HTMLInputElement>('cache-size').value = ...` 之后）追加：

```ts
  $<HTMLInputElement>('ui-floating-enabled').checked = s.ui.floatingButton.enabled;
```

修改 `collect` 函数 — 把整个 return 改成：

```ts
function collect(): Settings {
  return {
    providers: {
      webpage: $<HTMLSelectElement>('webpage-provider').value as TextProviderId,
      subtitle: $<HTMLSelectElement>('subtitle-provider').value as TextProviderId,
      image: $<HTMLSelectElement>('image-provider').value as ImageProviderId,
    },
    apiKeys: {
      deepseek: $<HTMLInputElement>('key-deepseek').value.trim() || undefined,
      kimi: $<HTMLInputElement>('key-kimi').value.trim() || undefined,
      'deepseek-vl': $<HTMLInputElement>('key-deepseek-vl').value.trim() || undefined,
      'kimi-vision': $<HTMLInputElement>('key-kimi-vision').value.trim() || undefined,
    },
    freeEngineFallback: {
      primary: $<HTMLSelectElement>('fallback-primary').value as 'bing' | 'google-free',
      secondary: $<HTMLSelectElement>('fallback-secondary').value as 'bing' | 'google-free',
    },
    subtitleStyle: {
      fontSize: $<HTMLSelectElement>('sub-fontsize').value as 'sm' | 'md' | 'lg',
      position: $<HTMLSelectElement>('sub-position').value as 'top' | 'bottom',
      showOriginal: $<HTMLInputElement>('sub-showoriginal').checked,
    },
    cache: { maxSizeMB: Number($<HTMLInputElement>('cache-size').value) },
    ui: {
      floatingButton: {
        enabled: $<HTMLInputElement>('ui-floating-enabled').checked,
        // Position is owned by content script; preserve the stored value.
        position: (window as any).__ttStoredFloatingPos ?? { rightOffset: 24, bottomOffset: 24 },
      },
    },
  };
}
```

在 `loadSettings` 函数之后增加一个小辅助来保存读到的 position，然后在第一个 IIFE 块里使用它：

把文件末尾的 IIFE 改成：

```ts
(async () => {
  const initial = await loadSettings();
  (window as any).__ttStoredFloatingPos = initial.ui.floatingButton.position;
  populate(initial);

  $<HTMLButtonElement>('save').addEventListener('click', async () => {
    const s = collect();
    await saveSettings(s);
    const status = $('status');
    status.textContent = '已保存';
    setTimeout(() => { status.textContent = ''; }, 1500);
  });

  $<HTMLButtonElement>('clear-cache').addEventListener('click', async () => {
    if (!confirm('确定清空所有翻译缓存？')) return;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
    const status = $('status');
    status.textContent = '缓存已清空';
    setTimeout(() => { status.textContent = ''; }, 1500);
  });
})();
```

- [ ] **Step 3: typecheck**

Run: `pnpm typecheck`
Expected: PASS

- [ ] **Step 4: build**

Run: `pnpm build`
Expected: dist/ 重新生成成功

- [ ] **Step 5: commit**

```bash
git add src/options/options.html src/options/options.ts
git commit -m "feat(options): add toggle for floating translate button"
```

---

## Task 11: lint + 完整测试 + smoke 清单

**Files:** (no source changes — verification only)

- [ ] **Step 1: 跑 lint**

Run: `pnpm lint`
Expected: PASS（如有 warning 就地修复）

- [ ] **Step 2: 跑 typecheck**

Run: `pnpm typecheck`
Expected: PASS

- [ ] **Step 3: 跑全部单元测试**

Run: `pnpm test`
Expected: 全部 PASS（含 floating-button 的 20 项，settings-store 的 4 项，等）

- [ ] **Step 4: build**

Run: `pnpm build`
Expected: dist/ 干净生成

- [ ] **Step 5: 人工 smoke**

打开 Chrome → `chrome://extensions` → "加载已解压的扩展" → 选 `dist/`，然后逐项验证：

| # | 步骤 | 预期 |
|---|---|---|
| 1 | 访问 `https://en.wikipedia.org/wiki/Chrome_extension` | 右下角出现 56×56 圆形浮动按钮 |
| 2 | 点击按钮 | 弹出 240px 宽面板，状态字 "准备翻译当前页面"，按钮 "翻译当前页面" |
| 3 | 点击 "翻译当前页面" | 面板关闭，页面开始翻译（和工具栏 popup 行为一致） |
| 4 | 再点浮动按钮 | 面板状态字变 "已翻译，点击还原原文"，按钮变 "还原原文" |
| 5 | 点 "还原原文" | 译文消失，页面回到原状 |
| 6 | 按住按钮拖到屏幕左上角，松开 | 按钮停在新位置 |
| 7 | 刷新页面 | 按钮仍在左上角附近的位置 |
| 8 | 把窗口宽度拖到比按钮 right 偏移还小 | 按钮 clamp 回当前视口内 |
| 9 | 点 "⚙ 打开设置" | 打开 Options 页 |
| 10 | Options 页关闭 "显示页面浮动按钮"，保存 | 切回 Wikipedia 标签，按钮立刻消失 |
| 11 | Options 页打开 "显示页面浮动按钮"，保存 | 按钮立刻回到上次记忆位置 |
| 12 | 访问 `https://www.youtube.com/watch?v=...` 视频页 | 按钮**不**出现 |
| 13 | 访问 `chrome://extensions` | 按钮**不**出现 |
| 14 | 访问任意 PDF 直链（如 https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf） | 按钮**不**出现 |
| 15 | 嵌一个 iframe（例如有 YouTube 嵌入的页面）| iframe 内**不**重复出现按钮 |
| 16 | DevTools console 没有 floating-button 相关报错 | ✓ |

- [ ] **Step 6: 如有 smoke 失败，开 issue 或回到对应 task 修复，重跑 lint / test / build / smoke**

- [ ] **Step 7: 最终 commit（如修过任何小毛病）**

```bash
git add -A
git commit -m "chore(floating-button): smoke fixes"
```

---

## 自检

**Spec 覆盖**：
- §1.2 目标 1 (FAB) → Task 5-7
- §1.2 目标 2 (面板 + 主按钮) → Task 8
- §1.2 目标 3 (走相同翻译路径) → Task 9 onToggle 直接调 toggleTranslate()
- §1.2 目标 4 (Options 全局开关) → Task 10
- §3.1 / 3.2 文件变更 → Tasks 1, 2, 9, 10 全覆盖
- §4.1 DOM 结构 → Task 5 + 8
- §4.2 manifest → Task 2
- §4.3 位置策略（clamp / resize / storage）→ Task 7
- §4.4 点击 vs 拖动判定 → Task 7
- §4.5 面板交互（状态文案、关面板条件、Esc、外部 pointerdown、settings 链接）→ Task 8
- §4.6 状态同步 (subscribeStateChange + notifyStateChanged) → Task 3 + 9
- §4.7 启用/禁用动态切换 → Task 9 storage.onChanged
- §5 跳过场景 → Task 6 shouldMount
- §6 数据流 → Task 9 wiring
- §7 模块边界 → Task 5-9 floating-button 完全不知道翻译细节
- §8.1 单元测试 6 项 → Task 5 (2) + Task 6 (7) + Task 7 (3) + Task 8 (8) = 20 项覆盖
- §8.2 手动 smoke → Task 11
- §10 验收标准 → Task 11 smoke 1-16 全覆盖

**Placeholder 扫描**：无 TBD/TODO/"as appropriate"。每个 step 含完整代码。

**类型一致性**：
- `PageState` 同一名字在 floating-button.ts 和 index.ts 中都用
- `FloatingButtonPosition` 从 settings-schema 导出，在 index.ts 与 floating-button.ts 通用
- `mountFloatingButton` 签名在 Task 5 定义，Task 7/8 增量修改，Task 9 调用 — 字段名一致
- `subscribeStateChange` 返回 `() => void`（取消订阅），Task 9 用 `unsubFloatingState?.()` 调用，一致

**Scope 检查**：单一聚焦特性，一个 plan 合理覆盖。
