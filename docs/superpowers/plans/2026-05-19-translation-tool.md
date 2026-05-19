# Translation Tool Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Chrome Manifest V3 extension that translates English → 简体中文 for webpage text (bilingual side-by-side), YouTube subtitles (overlay), and images (right-click menu via VLM).

**Architecture:** Pure Chrome extension. Service Worker hosts all API calls, cache, and key storage. Content scripts handle DOM/YouTube/image interactions. Built-in free engine (Bing/Google) with optional BYOK for DeepSeek/Kimi LLMs and DeepSeek-VL/Kimi-Vision multimodal models. IndexedDB cache with LRU. See `docs/superpowers/specs/2026-05-19-translation-tool-design.md` for full design rationale.

**Tech Stack:** TypeScript 5.x, Vite 5 + @crxjs/vite-plugin, Vitest, pnpm, Manifest V3. No frontend framework.

**Phase structure** — each phase produces a testable, usable slice:
- **Phase 0**: Project scaffolding & tooling
- **Phase 1**: Spikes to validate risky APIs (R1/R2/R4)
- **Phase 2**: Core infrastructure (cache, settings, router, message protocol)
- **Phase 3**: Bing free provider + DOM scanner + popup → webpage translation works end-to-end
- **Phase 4**: LLM providers + batch protocol + Options page → BYOK upgrade path
- **Phase 5**: YouTube subtitle overlay
- **Phase 6**: Image translation + VLM providers
- **Phase 7**: Polish, README, acceptance

**Conventions used in this plan:**
- All paths are absolute from project root (e.g., `src/background/index.ts`)
- All commit messages follow Conventional Commits (`feat:`, `fix:`, `chore:`, `test:`, `refactor:`)
- Each task ends with a commit step — keep commits small and atomic
- Tests use Vitest; run with `pnpm test path/to/file -t "test name"` for single-test runs

**High-cohesion / low-coupling principles enforced by this plan:**
- **Feature modules own their message handlers.** Phase 2 ships a generic `messageBus` registry. Phases 3/5/6 each register their own `kind` handlers; nothing about YouTube or images appears in the core `background/index.ts` switchboard.
- **No cross-feature imports.** YouTube code never imports image code; webpage code never imports YouTube code. They share only `src/shared/` and the bus.
- **File size budget**: single source files should stay under ~150 lines. When a file approaches that, split by responsibility (state machine vs side effects vs I/O).
- **Phase tear-out**: any phase after Phase 3 can be skipped or removed by deleting its folder and not registering its bus handlers. The rest of the extension keeps working.
- **Spike findings are inputs, not folklore.** Tasks that depend on a spike state it explicitly as a "前置依赖" line so subagents Read the FINDINGS file before coding.
- When a step says "Run X, expect Y", verify Y before marking complete

---

## Phase 0: Project Scaffolding

Goal: working Vite + MV3 toolchain that loads in Chrome as an empty extension.

### Task 0.1: Initialize repo and package.json

**Files:**
- Create: `package.json`
- Create: `.gitignore`
- Create: `README.md`

- [ ] **Step 1: Initialize git**

```bash
cd "d:/Project/Translation Tool"
git init
git branch -M main
```

- [ ] **Step 2: Create package.json**

```json
{
  "name": "translation-tool",
  "version": "0.1.0",
  "private": true,
  "description": "English → 简体中文 Chrome translation extension for webpage / image / YouTube subtitles",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint src tests --ext .ts",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@crxjs/vite-plugin": "^2.0.0-beta.25",
    "@types/chrome": "^0.0.260",
    "@typescript-eslint/eslint-plugin": "^7.0.0",
    "@typescript-eslint/parser": "^7.0.0",
    "eslint": "^8.57.0",
    "fake-indexeddb": "^5.0.0",
    "happy-dom": "^14.0.0",
    "prettier": "^3.2.0",
    "typescript": "^5.4.0",
    "vite": "^5.2.0",
    "vitest": "^1.4.0"
  }
}
```

- [ ] **Step 3: Create .gitignore**

```
node_modules/
dist/
.vite/
.DS_Store
*.crx
*.pem
.superpowers/
*.log
.env
.env.local
```

- [ ] **Step 4: Create minimal README.md**

```markdown
# Translation Tool

Chrome extension: English → 简体中文 translation for webpages, images, and YouTube subtitles.

## Development

\`\`\`bash
pnpm install
pnpm dev      # builds to dist/ with HMR
pnpm test     # vitest
pnpm build    # production build
\`\`\`

Load the extension from `dist/` via `chrome://extensions` (Developer mode → Load unpacked).

See `docs/superpowers/specs/` for design and `docs/superpowers/plans/` for implementation plans.
```

- [ ] **Step 5: Install dependencies**

Run: `pnpm install`
Expected: `node_modules` created, lockfile generated.

- [ ] **Step 6: Commit**

```bash
git add package.json .gitignore README.md pnpm-lock.yaml
git commit -m "chore: initial package.json and dependencies"
```

---

### Task 0.2: TypeScript & Vite configuration

**Files:**
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `src/manifest.ts`

- [ ] **Step 1: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable", "WebWorker"],
    "types": ["chrome", "vite/client"],
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    }
  },
  "include": ["src/**/*.ts", "tests/**/*.ts", "vite.config.ts"]
}
```

- [ ] **Step 2: Create src/manifest.ts (typed manifest source)**

```typescript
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
});
```

- [ ] **Step 3: Create vite.config.ts**

```typescript
import { defineConfig } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import { resolve } from 'path';
import manifest from './src/manifest';

export default defineConfig({
  plugins: [crx({ manifest })],
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: 'inline',
  },
  test: {
    environment: 'happy-dom',
    globals: false,
    setupFiles: ['./tests/setup.ts'],
  },
});
```

- [ ] **Step 4: Create tests/setup.ts**

```typescript
import 'fake-indexeddb/auto';

// Stub chrome API surface used by units under test.
// Individual tests override specific methods as needed.
(globalThis as any).chrome = {
  storage: {
    local: {
      get: async () => ({}),
      set: async () => {},
      remove: async () => {},
    },
    onChanged: { addListener: () => {} },
  },
  runtime: {
    sendMessage: async () => ({}),
    onMessage: { addListener: () => {} },
    lastError: undefined,
  },
  contextMenus: {
    create: () => {},
    onClicked: { addListener: () => {} },
  },
  tabs: { sendMessage: async () => ({}) },
};
```

- [ ] **Step 5: Run typecheck to verify config**

Run: `pnpm typecheck`
Expected: PASS (no errors; src/ is empty but valid).

- [ ] **Step 6: Commit**

```bash
git add tsconfig.json vite.config.ts src/manifest.ts tests/setup.ts
git commit -m "chore: typescript and vite config with @crxjs MV3 plugin"
```

---

### Task 0.3: ESLint & Prettier

**Files:**
- Create: `.eslintrc.cjs`
- Create: `.prettierrc.json`
- Create: `.prettierignore`

- [ ] **Step 1: Create .eslintrc.cjs**

```javascript
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  extends: ['eslint:recommended', 'plugin:@typescript-eslint/recommended'],
  env: { browser: true, es2022: true, webextensions: true },
  rules: {
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    '@typescript-eslint/no-explicit-any': 'warn',
  },
  ignorePatterns: ['dist/', 'node_modules/', '*.config.ts', '*.cjs'],
};
```

- [ ] **Step 2: Create .prettierrc.json**

```json
{
  "semi": true,
  "singleQuote": true,
  "trailingComma": "all",
  "printWidth": 100,
  "arrowParens": "always"
}
```

- [ ] **Step 3: Create .prettierignore**

```
dist/
node_modules/
pnpm-lock.yaml
*.md
```

- [ ] **Step 4: Run lint to verify (no source yet, should pass)**

Run: `pnpm lint`
Expected: PASS (no source files to lint yet).

- [ ] **Step 5: Commit**

```bash
git add .eslintrc.cjs .prettierrc.json .prettierignore
git commit -m "chore: eslint and prettier config"
```

---

### Task 0.4: Placeholder icons and empty entry files

**Files:**
- Create: `public/icons/16.png`, `48.png`, `128.png` (placeholders)
- Create: `src/background/index.ts`
- Create: `src/content/index.ts`
- Create: `src/content/youtube/controller.ts`
- Create: `src/popup/popup.html`, `popup.ts`
- Create: `src/options/options.html`, `options.ts`
- Create: `src/content/styles/webpage-bilingual.css`
- Create: `src/content/styles/youtube-overlay.css`

- [ ] **Step 1: Create placeholder icons**

Use any 16×16, 48×48, 128×128 PNG. For MVP, use a solid color square. Generate via ImageMagick or download from a free icon source.

```bash
# Using PowerShell on Windows; alternative: download from https://icons8.com (free, attribution)
mkdir -p public/icons
# Place 16.png, 48.png, 128.png in public/icons/
```

Verify files exist:

```bash
ls public/icons/
```

Expected: `16.png  48.png  128.png`

- [ ] **Step 2: Create empty background entry**

`src/background/index.ts`:

```typescript
// Service Worker entry point. Phase 2 wires up the router; for now just log.
console.log('[Translation Tool] Service Worker started');
```

- [ ] **Step 3: Create empty content entry**

`src/content/index.ts`:

```typescript
// Generic content script entry. Phase 3 wires up DOM scanner.
console.log('[Translation Tool] Content script loaded on', location.hostname);
```

- [ ] **Step 4: Create YouTube content stub**

`src/content/youtube/controller.ts`:

```typescript
// YouTube-specific content script. Phase 5 wires up subtitle controller.
console.log('[Translation Tool] YouTube controller loaded');
```

- [ ] **Step 5: Create popup placeholder**

`src/popup/popup.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>Translation Tool</title>
    <style>
      body { width: 220px; padding: 12px; font-family: system-ui, sans-serif; margin: 0; }
    </style>
  </head>
  <body>
    <p>Translation Tool 已就绪</p>
    <script type="module" src="./popup.ts"></script>
  </body>
</html>
```

`src/popup/popup.ts`:

```typescript
console.log('[Translation Tool] Popup opened');
```

- [ ] **Step 6: Create options placeholder**

`src/options/options.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>Translation Tool · 设置</title>
    <style>
      body { max-width: 720px; margin: 24px auto; padding: 0 16px; font-family: system-ui, sans-serif; }
    </style>
  </head>
  <body>
    <h1>设置</h1>
    <p>Phase 4 实装。</p>
    <script type="module" src="./options.ts"></script>
  </body>
</html>
```

`src/options/options.ts`:

```typescript
console.log('[Translation Tool] Options page opened');
```

- [ ] **Step 7: Create empty CSS files**

`src/content/styles/webpage-bilingual.css`:

```css
/* Bilingual translation injected by DOM scanner (M3). Filled in Phase 3. */
```

`src/content/styles/youtube-overlay.css`:

```css
/* YouTube subtitle overlay (M4). Filled in Phase 5. */
```

- [ ] **Step 8: Run build to verify everything wires up**

Run: `pnpm build`
Expected: `dist/` folder created with `manifest.json`, `background.js`, `content/index.js`, popup, options, and icons.

- [ ] **Step 9: Load extension in Chrome and verify**

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click "Load unpacked" → select `dist/`
4. Verify the extension appears with name "Translation Tool" and version 0.1.0
5. Open any webpage → DevTools console → confirm `[Translation Tool] Content script loaded` is logged
6. Click the toolbar icon → popup says "Translation Tool 已就绪"
7. Right-click extension icon → "Options" → opens settings page

- [ ] **Step 10: Commit**

```bash
git add public/icons src/background src/content src/popup src/options
git commit -m "feat: scaffold MV3 extension with empty entry files"
```

---

### Task 0.5: Spec/plan docs into repo

**Files:**
- Already exist: `docs/superpowers/specs/2026-05-19-translation-tool-design.md`
- Already exist: `docs/superpowers/plans/2026-05-19-translation-tool.md`

- [ ] **Step 1: Commit docs**

```bash
git add docs/
git commit -m "docs: design spec and implementation plan"
```

---

**Phase 0 acceptance:** `pnpm build` succeeds; extension loads in Chrome with empty stubs printing to console.

---

## Phase 1: Spikes

Goal: validate the three risky external APIs before locking architecture. Spikes are throwaway investigations — code lives in `spikes/` and is **not** shipped. Each spike outputs a short note documenting findings, which feeds the real implementation in later phases.

### Task 1.1: Spike 1 — Free translation endpoints (R1)

**Files:**
- Create: `spikes/01-free-endpoints/bing-test.html`
- Create: `spikes/01-free-endpoints/google-test.html`
- Create: `spikes/01-free-endpoints/FINDINGS.md`

- [ ] **Step 1: Create Bing test page**

`spikes/01-free-endpoints/bing-test.html`:

```html
<!doctype html>
<html>
<head><meta charset="utf-8"><title>Bing free endpoint spike</title></head>
<body>
  <h1>Bing translate spike</h1>
  <button id="go">Translate sample</button>
  <pre id="out"></pre>
<script>
async function getAuth() {
  // Bing translator widget loads an auth token from this page.
  const html = await fetch('https://www.bing.com/translator', { credentials: 'include' }).then(r => r.text());
  const igMatch = html.match(/IG:"([^"]+)"/);
  const iidMatch = html.match(/data-iid="([^"]+)"/);
  const paramsMatch = html.match(/params_AbusePreventionHelper\s*=\s*(\[[^\]]+\])/);
  if (!igMatch || !iidMatch || !paramsMatch) throw new Error('Bing auth scrape failed');
  const params = JSON.parse(paramsMatch[1]);
  return { ig: igMatch[1], iid: iidMatch[1], key: params[0], token: params[1] };
}

async function translate(text, auth) {
  const url = `https://www.bing.com/ttranslatev3?isVertical=1&IG=${auth.ig}&IID=${auth.iid}`;
  const body = new URLSearchParams({
    fromLang: 'en',
    text,
    to: 'zh-Hans',
    token: auth.token,
    key: auth.key,
  });
  const res = await fetch(url, { method: 'POST', body, credentials: 'include' });
  return res.json();
}

document.getElementById('go').onclick = async () => {
  const out = document.getElementById('out');
  out.textContent = 'running...';
  try {
    const auth = await getAuth();
    const r1 = await translate('Hello, world.', auth);
    const r2 = await translate('The quick brown fox jumps over the lazy dog.', auth);
    out.textContent = JSON.stringify({ auth, r1, r2 }, null, 2);
  } catch (e) {
    out.textContent = 'ERROR: ' + e.message;
  }
};
</script>
</body>
</html>
```

- [ ] **Step 2: Create Google test page**

`spikes/01-free-endpoints/google-test.html`:

```html
<!doctype html>
<html>
<head><meta charset="utf-8"><title>Google free endpoint spike</title></head>
<body>
  <h1>Google translate (free endpoint) spike</h1>
  <button id="go">Translate sample</button>
  <pre id="out"></pre>
<script>
async function translate(text) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  // data[0] is array of [translatedChunk, originalChunk, ...]
  return data[0].map((seg) => seg[0]).join('');
}

document.getElementById('go').onclick = async () => {
  const out = document.getElementById('out');
  out.textContent = 'running...';
  try {
    const r1 = await translate('Hello, world.');
    const r2 = await translate('The quick brown fox jumps over the lazy dog. This is a longer sentence to verify chunking.');
    out.textContent = JSON.stringify({ r1, r2 }, null, 2);
  } catch (e) {
    out.textContent = 'ERROR: ' + e.message;
  }
};
</script>
</body>
</html>
```

- [ ] **Step 3: Run both spikes locally**

Open each `.html` file directly in Chrome (file:// is fine for these). Click "Translate sample". Record:
- Whether the endpoint returned 200 OK
- The translated text quality
- For Bing: did the auth scrape succeed?
- Time-to-first-result
- Whether the page worked from China without VPN (the user is in China per spec)

- [ ] **Step 4: Write findings note**

`spikes/01-free-endpoints/FINDINGS.md`:

```markdown
# Spike 1 — Free Translation Endpoints

Tested: <date>

## Bing
- Endpoint: https://www.bing.com/ttranslatev3
- Auth scrape working? [yes/no]
- Returned correct translation? [yes/no]
- Latency: [ms]
- Reachable from China without VPN? [yes/no]
- Sample response shape: <paste relevant fields>
- Notes / quirks:

## Google
- Endpoint: https://translate.googleapis.com/translate_a/single
- Returned correct translation? [yes/no]
- Latency: [ms]
- Reachable from China without VPN? [yes/no]
- Sample response shape: <paste relevant fields>
- Notes / quirks:

## Decisions for Phase 3 / 4 implementation
- Default primary engine: [bing | google]
- Default secondary engine: [bing | google]
- Auth strategy for Bing: <copy working code into Phase 3 provider>
- Rate limit observed (if any):
- Known failure modes:
```

- [ ] **Step 5: Commit**

```bash
git add spikes/01-free-endpoints/
git commit -m "spike: validate Bing and Google free translation endpoints"
```

---

### Task 1.2: Spike 2 — YouTube timedtext extraction (R2)

**Files:**
- Create: `spikes/02-youtube-timedtext/extract-test.html`
- Create: `spikes/02-youtube-timedtext/FINDINGS.md`

- [ ] **Step 1: Create extraction test page**

`spikes/02-youtube-timedtext/extract-test.html`:

```html
<!doctype html>
<html>
<head><meta charset="utf-8"><title>YouTube timedtext spike</title></head>
<body>
  <h1>YouTube timedtext spike</h1>
  <p>Run this <strong>as a bookmarklet</strong> on a YouTube /watch page, or paste in DevTools console.</p>
  <textarea id="code" style="width:100%;height:300px"></textarea>
<script>
document.getElementById('code').value = `
(async () => {
  // Strategy 1: read ytInitialPlayerResponse from page scripts
  let tracks = null;
  try {
    const ytData = window.ytInitialPlayerResponse || (() => {
      const scripts = [...document.scripts];
      for (const s of scripts) {
        const m = s.textContent.match(/ytInitialPlayerResponse\\s*=\\s*(\\{.+?\\});/);
        if (m) return JSON.parse(m[1]);
      }
      return null;
    })();
    tracks = ytData?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? null;
    console.log('Strategy 1 (ytInitialPlayerResponse): ', tracks);
  } catch (e) { console.warn('Strategy 1 failed', e); }

  // Strategy 2: direct timedtext URL
  const videoId = new URLSearchParams(location.search).get('v');
  try {
    const url = \`https://www.youtube.com/api/timedtext?lang=en&v=\${videoId}&fmt=json3\`;
    const res = await fetch(url);
    const json = await res.json();
    console.log('Strategy 2 (direct timedtext):', { ok: res.ok, eventCount: json.events?.length, firstEvent: json.events?.[0] });
  } catch (e) { console.warn('Strategy 2 failed', e); }

  // Strategy 3: read DOM segments
  const segs = document.querySelectorAll('.ytp-caption-segment');
  console.log('Strategy 3 (DOM, current cue):', [...segs].map(s => s.textContent));
})();
`;
</script>
</body>
</html>
```

- [ ] **Step 2: Run spike on 3 different videos**

For each: open the video on youtube.com, paste the JS from the textarea into DevTools console, observe which strategies return data.

Test videos (pick yourself; vary to cover edge cases):
1. A video with creator-uploaded English captions (e.g., a major channel's recent upload)
2. A video with auto-generated English captions only
3. A video with NO English captions (to confirm graceful degradation)

Record per video which strategy worked, the response shape, and any auth/cookie quirks.

- [ ] **Step 3: Write findings note**

`spikes/02-youtube-timedtext/FINDINGS.md`:

```markdown
# Spike 2 — YouTube Timedtext Extraction

Tested: <date>

## Video samples
| URL | Strategy 1 (playerResponse) | Strategy 2 (direct URL) | Strategy 3 (DOM) |
|---|---|---|---|
| <video1> | <ok / failed + why> | <ok / failed + why> | <ok / failed + why> |
| <video2> | | | |
| <video3> | | | |

## Field paths verified
- `ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks` → [confirmed / different path: …]
- Each captionTrack has: baseUrl, languageCode, kind ("asr" for auto-generated), name.simpleText
- timedtext json3 events shape: `{ tStartMs, dDurationMs, segs: [{utf8: "..."}] }` (verify)

## Decisions for Phase 5
- Primary strategy: <1 or 2>
- Fallback order: <1 → 2 → 3>
- Auth/cookies needed for Strategy 2? <yes/no>
- Edge case: videos without captions → <how to detect>
```

- [ ] **Step 4: Commit**

```bash
git add spikes/02-youtube-timedtext/
git commit -m "spike: validate YouTube timedtext extraction strategies"
```

---

### Task 1.3: Spike 3 — Service Worker + IndexedDB lifecycle (R4)

**Files:**
- Create: `spikes/03-sw-indexeddb/manifest.json`
- Create: `spikes/03-sw-indexeddb/sw.js`
- Create: `spikes/03-sw-indexeddb/popup.html`
- Create: `spikes/03-sw-indexeddb/popup.js`
- Create: `spikes/03-sw-indexeddb/FINDINGS.md`

- [ ] **Step 1: Create minimal MV3 extension to test SW lifecycle**

`spikes/03-sw-indexeddb/manifest.json`:

```json
{
  "manifest_version": 3,
  "name": "SW Lifecycle Spike",
  "version": "0.0.1",
  "permissions": ["storage"],
  "background": { "service_worker": "sw.js", "type": "module" },
  "action": { "default_popup": "popup.html" }
}
```

`spikes/03-sw-indexeddb/sw.js`:

```javascript
const startedAt = Date.now();
console.log('[SW] started at', startedAt);

let db = null;
async function openDB() {
  if (db) return db;
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('SpikeDB', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv', { keyPath: 'k' });
    req.onsuccess = () => { db = req.result; resolve(db); };
    req.onerror = () => reject(req.error);
  });
}

async function put(k, v) {
  const d = await openDB();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', 'readwrite');
    tx.objectStore('kv').put({ k, v });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function get(k) {
  const d = await openDB();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('kv', 'readonly');
    const r = tx.objectStore('kv').get(k);
    r.onsuccess = () => resolve(r.result?.v);
    r.onerror = () => reject(r.error);
  });
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    if (msg.action === 'put') { await put(msg.k, msg.v); sendResponse({ ok: true, startedAt }); }
    else if (msg.action === 'get') { sendResponse({ ok: true, v: await get(msg.k), startedAt }); }
    else if (msg.action === 'ping') { sendResponse({ ok: true, startedAt }); }
  })();
  return true; // async
});
```

`spikes/03-sw-indexeddb/popup.html`:

```html
<!doctype html>
<html><body style="width:300px;font-family:system-ui;padding:8px">
<button id="put">PUT k="hello", v=<timestamp></button>
<button id="get">GET k="hello"</button>
<button id="ping">PING</button>
<pre id="out"></pre>
<script src="popup.js"></script>
</body></html>
```

`spikes/03-sw-indexeddb/popup.js`:

```javascript
const out = document.getElementById('out');
async function call(action, extra={}) {
  const res = await chrome.runtime.sendMessage({ action, ...extra });
  out.textContent = `[${new Date().toLocaleTimeString()}] ${action} → ${JSON.stringify(res)}\nSW age: ${Date.now() - res.startedAt}ms`;
}
document.getElementById('put').onclick = () => call('put', { k: 'hello', v: Date.now() });
document.getElementById('get').onclick = () => call('get', { k: 'hello' });
document.getElementById('ping').onclick = () => call('ping');
```

- [ ] **Step 2: Load spike extension and exercise SW lifecycle**

1. Load `spikes/03-sw-indexeddb/` as unpacked extension
2. Click toolbar icon → click PUT → note `startedAt`
3. Wait 60 seconds (do nothing — let SW go idle and terminate)
4. Click PING → check if `startedAt` changed (new value means SW restarted)
5. Click GET → confirm value persisted across SW restart
6. Open `chrome://serviceworker-internals` to inspect lifecycle events

- [ ] **Step 3: Write findings**

`spikes/03-sw-indexeddb/FINDINGS.md`:

```markdown
# Spike 3 — Service Worker Lifecycle + IndexedDB

Tested: <date>

## Lifecycle observations
- Idle timeout before SW terminates: ~<seconds> (likely 30s per MV3 spec)
- After PUT → wait → GET: data persisted? [yes/no]
- After SW restart, IndexedDB connection: must re-open from scratch? [yes/no]
- chrome.storage.local survives SW restart? [yes/no — should be yes]

## Implications for Phase 2
- IndexedDB connection: lazy open per request, cached in module-scope `db` variable that may be lost — acceptable, re-opens are fast
- In-flight state (active translation batches): MUST NOT live in SW global vars; either persist to IndexedDB or live in content script
- Long-running tasks (YouTube rolling translation timer): MUST be driven from content script, not SW; SW only handles individual translate requests

## Boilerplate to lift into Phase 2
- The `openDB()` lazy-init pattern above
```

- [ ] **Step 4: Commit**

```bash
git add spikes/03-sw-indexeddb/
git commit -m "spike: SW lifecycle and IndexedDB persistence behavior"
```

---

**Phase 1 acceptance:** All three FINDINGS.md files filled in with empirical data. If any spike reveals a blocker (e.g., Bing endpoint completely dead, YouTube changed all 3 strategies), revisit spec before continuing.

---

## Phase 2: Core Infrastructure

Goal: shared types, settings store, cache, message router. No user-visible behavior yet — but everything tested.

### Task 2.1: Shared message types & settings schema

**Files:**
- Create: `src/shared/messages.ts`
- Create: `src/shared/settings-schema.ts`
- Create: `src/shared/logger.ts`
- Create: `src/shared/hash.ts`
- Create: `tests/unit/hash.test.ts`

- [ ] **Step 1: Write failing test for hash function**

`tests/unit/hash.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../../src/shared/hash';

describe('sha256Hex', () => {
  it('produces a stable 64-char hex digest', async () => {
    const h = await sha256Hex('hello');
    expect(h).toHaveLength(64);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns identical output for identical input', async () => {
    const a = await sha256Hex('the quick brown fox');
    const b = await sha256Hex('the quick brown fox');
    expect(a).toBe(b);
  });

  it('returns different output for different input', async () => {
    const a = await sha256Hex('foo');
    const b = await sha256Hex('bar');
    expect(a).not.toBe(b);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test tests/unit/hash.test.ts`
Expected: FAIL — cannot resolve `'../../src/shared/hash'`.

- [ ] **Step 3: Implement hash**

`src/shared/hash.ts`:

```typescript
/** SHA-256 hex digest. Used for cache keys. */
export async function sha256Hex(input: string | ArrayBuffer): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Convenience: cache key for text translation. */
export function textCacheKey(text: string, targetLang: string, providerId: string): Promise<string> {
  return sha256Hex(`${providerId}|${targetLang}|${text}`);
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/hash.test.ts`
Expected: PASS (3 passing).

- [ ] **Step 5: Create settings schema**

`src/shared/settings-schema.ts`:

```typescript
export type TextProviderId = 'bing' | 'google-free' | 'deepseek' | 'kimi';
export type ImageProviderId = 'deepseek-vl' | 'kimi-vision';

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
};
```

- [ ] **Step 6: Create message types**

`src/shared/messages.ts`:

```typescript
import type { TextProviderId, ImageProviderId } from './settings-schema';

export type ContentType = 'webpage' | 'subtitle' | 'image';

export interface TextBatchItem {
  id: string;
  text: string;
}

export type TranslateRequest =
  | {
      kind: 'translate-text-batch';
      contentType: 'webpage' | 'subtitle';
      requestId: string;
      items: TextBatchItem[];
      videoId?: string; // present for subtitle requests
    }
  | {
      kind: 'translate-image';
      contentType: 'image';
      requestId: string;
      dataUrl: string;
      imageBytesHashHint?: string;
    };

export interface TranslateTextResponse {
  ok: true;
  kind: 'translate-text-batch-result';
  requestId: string;
  results: { id: string; translation: string }[];
}

export interface TranslateImageResponse {
  ok: true;
  kind: 'translate-image-result';
  requestId: string;
  translation: string;
}

export interface TranslateErrorResponse {
  ok: false;
  requestId: string;
  error: string;
  providerId?: TextProviderId | ImageProviderId;
}

export interface CancelRequest {
  kind: 'cancel';
  requestId: string;
}

export interface ContextMenuTriggerImage {
  kind: 'context-menu-translate-image';
  srcUrl: string;
  tabId: number;
}

export type AnyMessage =
  | TranslateRequest
  | TranslateTextResponse
  | TranslateImageResponse
  | TranslateErrorResponse
  | CancelRequest
  | ContextMenuTriggerImage;
```

- [ ] **Step 7: Create logger**

`src/shared/logger.ts`:

```typescript
type Level = 'debug' | 'info' | 'warn' | 'error';

const REDACT_KEYS = /^(apiKey|key|token|password|secret)$/i;

function redact(obj: unknown): unknown {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(redact);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : redact(v);
  }
  return out;
}

function log(level: Level, scope: string, ...args: unknown[]) {
  const cleaned = args.map(redact);
  // eslint-disable-next-line no-console
  console[level](`[TT:${scope}]`, ...cleaned);
}

export const logger = {
  debug: (scope: string, ...args: unknown[]) => log('debug', scope, ...args),
  info: (scope: string, ...args: unknown[]) => log('info', scope, ...args),
  warn: (scope: string, ...args: unknown[]) => log('warn', scope, ...args),
  error: (scope: string, ...args: unknown[]) => log('error', scope, ...args),
};
```

- [ ] **Step 8: Typecheck**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/shared tests/unit/hash.test.ts
git commit -m "feat(shared): message types, settings schema, hash, logger"
```

---

### Task 2.2: Settings Store (M7)

**Files:**
- Create: `src/background/settings-store.ts`
- Create: `tests/unit/settings-store.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/settings-store.test.ts`:

```typescript
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { SettingsStore } from '../../src/background/settings-store';
import { DEFAULT_SETTINGS } from '../../src/shared/settings-schema';

function mockStorage(initial: Record<string, unknown> = {}) {
  const state = { ...initial };
  const listeners: Array<(changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => void> = [];
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (key: string | null) =>
          key === null ? { ...state } : { [key]: state[key] },
        ),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: state[k], newValue: v };
            state[k] = v;
          }
          listeners.forEach((l) => l(changes));
        }),
      },
      onChanged: { addListener: (fn: any) => listeners.push(fn) },
    },
  };
  return state;
}

describe('SettingsStore', () => {
  beforeEach(() => mockStorage());

  it('returns defaults when storage is empty', async () => {
    const store = new SettingsStore();
    const s = await store.get();
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it('persists patch and merges over defaults', async () => {
    const store = new SettingsStore();
    await store.update({ subtitleStyle: { fontSize: 'lg', position: 'top', showOriginal: false } });
    const s = await store.get();
    expect(s.subtitleStyle.fontSize).toBe('lg');
    expect(s.providers.webpage).toBe('bing'); // unchanged default preserved
  });

  it('round-trips apiKeys', async () => {
    const store = new SettingsStore();
    await store.update({ apiKeys: { deepseek: 'sk-test-123' } });
    const s = await store.get();
    expect(s.apiKeys.deepseek).toBe('sk-test-123');
  });

  it('notifies subscribers on change', async () => {
    const store = new SettingsStore();
    const cb = vi.fn();
    store.subscribe(cb);
    await store.update({ cache: { maxSizeMB: 100 } });
    expect(cb).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/settings-store.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement SettingsStore**

`src/background/settings-store.ts`:

```typescript
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings-schema';
import { logger } from '../shared/logger';

const STORAGE_KEY = 'settings';

type Subscriber = (next: Settings, prev: Settings) => void;

export class SettingsStore {
  private cached: Settings | null = null;
  private subscribers: Subscriber[] = [];

  constructor() {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORAGE_KEY]) return;
      const prev = (changes[STORAGE_KEY].oldValue as Settings) ?? DEFAULT_SETTINGS;
      const next = (changes[STORAGE_KEY].newValue as Settings) ?? DEFAULT_SETTINGS;
      this.cached = next;
      this.subscribers.forEach((s) => {
        try { s(next, prev); } catch (e) { logger.error('settings', 'subscriber threw', e); }
      });
    });
  }

  async get(): Promise<Settings> {
    if (this.cached) return this.cached;
    const raw = await chrome.storage.local.get(STORAGE_KEY);
    this.cached = mergeDeep(DEFAULT_SETTINGS, raw[STORAGE_KEY] ?? {});
    return this.cached;
  }

  async update(patch: DeepPartial<Settings>): Promise<void> {
    const current = await this.get();
    const next = mergeDeep(current, patch);
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    this.cached = next;
  }

  subscribe(cb: Subscriber): () => void {
    this.subscribers.push(cb);
    return () => {
      this.subscribers = this.subscribers.filter((s) => s !== cb);
    };
  }
}

type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function mergeDeep<T>(base: T, patch: DeepPartial<T>): T {
  if (patch === undefined || patch === null) return base;
  if (typeof base !== 'object' || base === null) return patch as T;
  if (Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as object) };
  for (const [k, v] of Object.entries(patch as object)) {
    out[k] = mergeDeep((base as Record<string, unknown>)[k], v as never);
  }
  return out as T;
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/settings-store.test.ts`
Expected: PASS (4 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/settings-store.ts tests/unit/settings-store.test.ts
git commit -m "feat(background): SettingsStore with deep-merge and change notifications"
```

---

### Task 2.3: Cache Manager (M6) — schema and basic CRUD

**Files:**
- Create: `src/background/cache-manager.ts`
- Create: `tests/unit/cache-manager.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/cache-manager.test.ts`:

```typescript
import { describe, expect, it, beforeEach } from 'vitest';
import { CacheManager } from '../../src/background/cache-manager';

describe('CacheManager', () => {
  let cache: CacheManager;

  beforeEach(async () => {
    // fake-indexeddb gives a fresh DB per test process; clean DB by deleting it.
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('TranslationCache');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
    cache = new CacheManager({ maxSizeMB: 1 });
  });

  it('returns undefined for unknown text key', async () => {
    expect(await cache.getText('nonexistent')).toBeUndefined();
  });

  it('round-trips a text entry', async () => {
    await cache.putText('abc', { original: 'Hello', translation: '你好', providerId: 'bing' });
    const got = await cache.getText('abc');
    expect(got?.translation).toBe('你好');
    expect(got?.original).toBe('Hello');
  });

  it('updates lastAccess on read', async () => {
    await cache.putText('k1', { original: 'A', translation: 'B', providerId: 'bing' });
    const first = await cache.getText('k1');
    await new Promise((r) => setTimeout(r, 10));
    await cache.getText('k1');
    const second = await cache.getText('k1');
    expect(second!.lastAccess).toBeGreaterThanOrEqual(first!.lastAccess);
  });

  it('stores YouTube video cues by videoId', async () => {
    await cache.putYouTube('vid123', {
      providerId: 'bing',
      cues: [{ start: 0, dur: 2, original: 'Hi', translation: '嗨' }],
    });
    const got = await cache.getYouTube('vid123');
    expect(got?.cues).toHaveLength(1);
    expect(got?.cues[0].translation).toBe('嗨');
    expect(got?.cues[0].dur).toBe(2);
  });

  it('stores and retrieves image cache by hash', async () => {
    await cache.putImage('imghash', { translation: 'translated text', providerId: 'deepseek-vl' });
    const got = await cache.getImage('imghash');
    expect(got?.translation).toBe('translated text');
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/cache-manager.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement CacheManager (CRUD only; LRU in Task 2.4)**

`src/background/cache-manager.ts`:

```typescript
import { logger } from '../shared/logger';

const DB_NAME = 'TranslationCache';
const DB_VERSION = 1;
const STORE_TEXT = 'text_cache';
const STORE_IMAGE = 'image_cache';
const STORE_YT = 'youtube_cache';

export interface TextCacheEntry {
  hash: string;
  original: string;
  translation: string;
  providerId: string;
  lastAccess: number;
  size: number;
}

export interface ImageCacheEntry {
  hash: string;
  translation: string;
  providerId: string;
  lastAccess: number;
  size: number;
}

export interface YouTubeCue {
  start: number;
  dur: number;
  original: string;
  translation: string;
}

export interface YouTubeCacheEntry {
  videoId: string;
  cues: YouTubeCue[];
  providerId: string;
  lastAccess: number;
  size: number;
}

export class CacheManager {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(private opts: { maxSizeMB: number }) {}

  private openDB(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TEXT)) db.createObjectStore(STORE_TEXT, { keyPath: 'hash' });
        if (!db.objectStoreNames.contains(STORE_IMAGE)) db.createObjectStore(STORE_IMAGE, { keyPath: 'hash' });
        if (!db.objectStoreNames.contains(STORE_YT)) db.createObjectStore(STORE_YT, { keyPath: 'videoId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return this.dbPromise;
  }

  async getText(hash: string): Promise<TextCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TEXT, 'readwrite');
      const store = tx.objectStore(STORE_TEXT);
      const req = store.get(hash);
      req.onsuccess = () => {
        const entry = req.result as TextCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putText(
    hash: string,
    data: Omit<TextCacheEntry, 'hash' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: TextCacheEntry = {
      hash,
      ...data,
      lastAccess: Date.now(),
      size: byteSize(data.original) + byteSize(data.translation),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TEXT, 'readwrite');
      tx.objectStore(STORE_TEXT).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getImage(hash: string): Promise<ImageCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGE, 'readwrite');
      const store = tx.objectStore(STORE_IMAGE);
      const req = store.get(hash);
      req.onsuccess = () => {
        const entry = req.result as ImageCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putImage(
    hash: string,
    data: Omit<ImageCacheEntry, 'hash' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: ImageCacheEntry = {
      hash,
      ...data,
      lastAccess: Date.now(),
      size: byteSize(data.translation),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGE, 'readwrite');
      tx.objectStore(STORE_IMAGE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async getYouTube(videoId: string): Promise<YouTubeCacheEntry | undefined> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_YT, 'readwrite');
      const store = tx.objectStore(STORE_YT);
      const req = store.get(videoId);
      req.onsuccess = () => {
        const entry = req.result as YouTubeCacheEntry | undefined;
        if (entry) {
          entry.lastAccess = Date.now();
          store.put(entry);
        }
        resolve(entry);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async putYouTube(
    videoId: string,
    data: Omit<YouTubeCacheEntry, 'videoId' | 'lastAccess' | 'size'>,
  ): Promise<void> {
    const entry: YouTubeCacheEntry = {
      videoId,
      ...data,
      lastAccess: Date.now(),
      size: data.cues.reduce((s, c) => s + byteSize(c.original) + byteSize(c.translation), 0),
    };
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_YT, 'readwrite');
      tx.objectStore(STORE_YT).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async clear(): Promise<void> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readwrite');
      tx.objectStore(STORE_TEXT).clear();
      tx.objectStore(STORE_IMAGE).clear();
      tx.objectStore(STORE_YT).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /** LRU eviction implemented in Task 2.4. */
  async evictIfNeeded(): Promise<void> {
    logger.debug('cache', 'evictIfNeeded called (stub)');
  }
}

function byteSize(s: string): number {
  return new TextEncoder().encode(s).length;
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/cache-manager.test.ts`
Expected: PASS (5 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/cache-manager.ts tests/unit/cache-manager.test.ts
git commit -m "feat(background): IndexedDB cache for text/image/youtube"
```

---

### Task 2.4: Cache LRU eviction

**Files:**
- Modify: `src/background/cache-manager.ts`
- Modify: `tests/unit/cache-manager.test.ts`

- [ ] **Step 1: Add failing test for LRU**

Append to `tests/unit/cache-manager.test.ts`:

```typescript
describe('CacheManager.evictIfNeeded', () => {
  beforeEach(async () => {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('TranslationCache');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  });

  it('evicts oldest text entries when over budget', async () => {
    // Use tiny budget so even small entries trigger eviction.
    const tinyCache = new CacheManager({ maxSizeMB: 0.0001 }); // ~100 bytes
    await tinyCache.putText('k1', { original: 'a'.repeat(50), translation: 'b'.repeat(50), providerId: 'bing' });
    await new Promise((r) => setTimeout(r, 5));
    await tinyCache.putText('k2', { original: 'c'.repeat(50), translation: 'd'.repeat(50), providerId: 'bing' });
    await new Promise((r) => setTimeout(r, 5));
    await tinyCache.putText('k3', { original: 'e'.repeat(50), translation: 'f'.repeat(50), providerId: 'bing' });

    await tinyCache.evictIfNeeded();

    // k1 (oldest) should be evicted first
    expect(await tinyCache.getText('k1')).toBeUndefined();
    // k3 (newest) should still be there
    expect(await tinyCache.getText('k3')).toBeDefined();
  });
});
```

- [ ] **Step 2: Run test, verify it fails (stub doesn't actually evict)**

Run: `pnpm test tests/unit/cache-manager.test.ts -t "evicts oldest"`
Expected: FAIL — `k1` should be undefined but is defined.

- [ ] **Step 3: Implement LRU**

Replace `evictIfNeeded` and add helpers in `src/background/cache-manager.ts`:

```typescript
  async evictIfNeeded(): Promise<void> {
    const budget = this.opts.maxSizeMB * 1024 * 1024;
    const target = budget * 0.75; // evict down to 75% to avoid thrashing
    const all = await this.dumpAll();
    const total = all.reduce((s, e) => s + e.size, 0);
    if (total <= budget) return;
    all.sort((a, b) => a.lastAccess - b.lastAccess); // oldest first
    let remaining = total;
    const toEvict: { store: string; key: IDBValidKey }[] = [];
    for (const e of all) {
      if (remaining <= target) break;
      toEvict.push({ store: e.store, key: e.key });
      remaining -= e.size;
    }
    if (toEvict.length === 0) return;
    const db = await this.openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readwrite');
      for (const e of toEvict) tx.objectStore(e.store).delete(e.key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    logger.info('cache', `evicted ${toEvict.length} entries, freed ~${((total - remaining) / 1024).toFixed(1)} KB`);
  }

  private async dumpAll(): Promise<{ store: string; key: IDBValidKey; size: number; lastAccess: number }[]> {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const result: { store: string; key: IDBValidKey; size: number; lastAccess: number }[] = [];
      const tx = db.transaction([STORE_TEXT, STORE_IMAGE, STORE_YT], 'readonly');
      for (const storeName of [STORE_TEXT, STORE_IMAGE, STORE_YT]) {
        const cursor = tx.objectStore(storeName).openCursor();
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (c) {
            const v = c.value as { size?: number; lastAccess?: number };
            result.push({ store: storeName, key: c.key, size: v.size ?? 0, lastAccess: v.lastAccess ?? 0 });
            c.continue();
          }
        };
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
    });
  }
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/cache-manager.test.ts`
Expected: PASS (6 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/cache-manager.ts tests/unit/cache-manager.test.ts
git commit -m "feat(background): LRU eviction in cache manager"
```

---

### Task 2.5: Provider interface + registry skeleton

**Files:**
- Create: `src/background/providers/types.ts`
- Create: `src/background/providers/registry.ts`
- Create: `tests/unit/provider-registry.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/provider-registry.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../../src/background/providers/registry';
import type { TranslationProvider } from '../../src/background/providers/types';

const fakeBing: TranslationProvider = {
  id: 'bing',
  supports: ['text'],
  translateText: async (batch) => batch.map((t) => `[zh] ${t}`),
};

const fakeDeepSeekVL: TranslationProvider = {
  id: 'deepseek-vl',
  supports: ['image'],
  translateText: async () => { throw new Error('not supported'); },
  translateImage: async () => 'image translation result',
};

describe('ProviderRegistry', () => {
  it('registers and retrieves a provider by id', () => {
    const r = new ProviderRegistry();
    r.register(fakeBing);
    expect(r.get('bing')).toBe(fakeBing);
  });

  it('throws for unknown provider id', () => {
    const r = new ProviderRegistry();
    expect(() => r.get('nonexistent')).toThrow(/not registered/);
  });

  it('lists registered ids', () => {
    const r = new ProviderRegistry();
    r.register(fakeBing);
    r.register(fakeDeepSeekVL);
    expect(r.ids().sort()).toEqual(['bing', 'deepseek-vl']);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/provider-registry.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement types and registry**

`src/background/providers/types.ts`:

```typescript
export type TargetLang = 'zh-CN';

export interface TranslationProvider {
  id: string;
  supports: ('text' | 'image')[];
  /** Translate a batch of texts. Order of output corresponds to order of input. */
  translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]>;
  translateImage?(dataUrl: string, targetLang: TargetLang, signal?: AbortSignal): Promise<string>;
}

export interface ProviderConstructor {
  new (config: ProviderConfig): TranslationProvider;
}

export interface ProviderConfig {
  apiKey?: string;
}
```

`src/background/providers/registry.ts`:

```typescript
import type { TranslationProvider } from './types';

export class ProviderRegistry {
  private map = new Map<string, TranslationProvider>();

  register(p: TranslationProvider): void {
    this.map.set(p.id, p);
  }

  get(id: string): TranslationProvider {
    const p = this.map.get(id);
    if (!p) throw new Error(`Provider "${id}" not registered`);
    return p;
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  ids(): string[] {
    return [...this.map.keys()];
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/provider-registry.test.ts`
Expected: PASS (3 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/providers tests/unit/provider-registry.test.ts
git commit -m "feat(providers): TranslationProvider interface and registry"
```

---

### Task 2.6: Translation Router (M1) skeleton with mock provider

**Files:**
- Create: `src/background/translation-router.ts`
- Create: `tests/unit/translation-router.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/translation-router.test.ts`:

```typescript
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { TranslationRouter } from '../../src/background/translation-router';
import { ProviderRegistry } from '../../src/background/providers/registry';
import { CacheManager } from '../../src/background/cache-manager';
import { SettingsStore } from '../../src/background/settings-store';
import type { TranslationProvider } from '../../src/background/providers/types';

function mockChrome() {
  const state: Record<string, unknown> = {};
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (k: string) => ({ [k]: state[k] })),
        set: vi.fn(async (o: Record<string, unknown>) => { Object.assign(state, o); }),
      },
      onChanged: { addListener: () => {} },
    },
  };
}

describe('TranslationRouter', () => {
  beforeEach(async () => {
    mockChrome();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
  });

  it('routes text-batch to webpage provider and returns results', async () => {
    const registry = new ProviderRegistry();
    const fake: TranslationProvider = {
      id: 'bing',
      supports: ['text'],
      translateText: async (b) => b.map((t) => `ZH:${t}`),
    };
    registry.register(fake);
    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: new SettingsStore(),
    });

    const result = await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }, { id: '2', text: 'world' }],
    });

    expect(result.results).toEqual([
      { id: '1', translation: 'ZH:hello' },
      { id: '2', translation: 'ZH:world' },
    ]);
  });

  it('serves cached results without calling provider', async () => {
    const registry = new ProviderRegistry();
    const spy = vi.fn(async (b: string[]) => b.map((t) => `ZH:${t}`));
    registry.register({ id: 'bing', supports: ['text'], translateText: spy });
    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: new SettingsStore(),
    });

    await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }],
    });
    spy.mockClear();
    const second = await router.translateTextBatch({
      contentType: 'webpage',
      items: [{ id: '1', text: 'hello' }],
    });
    expect(spy).not.toHaveBeenCalled();
    expect(second.results[0].translation).toBe('ZH:hello');
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/translation-router.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement router**

`src/background/translation-router.ts`:

```typescript
import type { CacheManager } from './cache-manager';
import type { SettingsStore } from './settings-store';
import type { ProviderRegistry } from './providers/registry';
import { textCacheKey } from '../shared/hash';
import { logger } from '../shared/logger';
import type { TextBatchItem } from '../shared/messages';

interface TextRequest {
  contentType: 'webpage' | 'subtitle';
  items: TextBatchItem[];
  videoId?: string;
  signal?: AbortSignal;
}

interface TextResponse {
  results: { id: string; translation: string }[];
}

interface ImageRequest {
  dataUrl: string;
  imageBytesHashHint?: string;
  signal?: AbortSignal;
}

interface ImageResponse {
  translation: string;
}

export class TranslationRouter {
  constructor(
    private deps: {
      registry: ProviderRegistry;
      cache: CacheManager;
      settings: SettingsStore;
    },
  ) {}

  async translateTextBatch(req: TextRequest): Promise<TextResponse> {
    const settings = await this.deps.settings.get();
    const providerId = settings.providers[req.contentType];
    const provider = this.deps.registry.get(providerId);

    if (!provider.supports.includes('text')) {
      throw new Error(`Provider "${providerId}" does not support text translation`);
    }

    // 1. Check cache per item.
    const keys = await Promise.all(
      req.items.map((it) => textCacheKey(it.text, 'zh-CN', providerId)),
    );
    const cached: (string | undefined)[] = await Promise.all(
      keys.map((k) => this.deps.cache.getText(k).then((e) => e?.translation)),
    );

    // 2. Build batch for cache misses.
    const missIdx: number[] = [];
    const missTexts: string[] = [];
    cached.forEach((c, i) => {
      if (c === undefined) {
        missIdx.push(i);
        missTexts.push(req.items[i].text);
      }
    });

    // 3. Call provider for misses.
    let fresh: string[] = [];
    if (missTexts.length > 0) {
      logger.debug('router', `translating ${missTexts.length} items via ${providerId}`);
      fresh = await provider.translateText(missTexts, 'zh-CN', req.signal);
    }

    // 4. Write misses to cache.
    await Promise.all(
      missIdx.map((i, j) =>
        this.deps.cache.putText(keys[i], {
          original: req.items[i].text,
          translation: fresh[j],
          providerId,
        }),
      ),
    );

    // 5. Best-effort eviction sweep (don't block on it).
    this.deps.cache.evictIfNeeded().catch((e) => logger.warn('router', 'eviction failed', e));

    // 6. Assemble final results in input order.
    const results = req.items.map((it, i) => ({
      id: it.id,
      translation: cached[i] ?? fresh[missIdx.indexOf(i)],
    }));
    return { results };
  }

  async translateImage(req: ImageRequest): Promise<ImageResponse> {
    const settings = await this.deps.settings.get();
    const providerId = settings.providers.image;
    const provider = this.deps.registry.get(providerId);
    if (!provider.translateImage) {
      throw new Error(`Provider "${providerId}" does not support image translation`);
    }

    // Cache by hint hash if provided; else just call (caller is responsible for hashing).
    if (req.imageBytesHashHint) {
      const hit = await this.deps.cache.getImage(req.imageBytesHashHint);
      if (hit) return { translation: hit.translation };
    }

    const translation = await provider.translateImage(req.dataUrl, 'zh-CN', req.signal);

    if (req.imageBytesHashHint) {
      await this.deps.cache.putImage(req.imageBytesHashHint, { translation, providerId });
      this.deps.cache.evictIfNeeded().catch((e) => logger.warn('router', 'eviction failed', e));
    }

    return { translation };
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/translation-router.test.ts`
Expected: PASS (2 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/translation-router.ts tests/unit/translation-router.test.ts
git commit -m "feat(background): TranslationRouter with per-item cache + provider dispatch"
```

---

### Task 2.7: Pluggable message bus + translation handlers + SW keep-alive

Goal: instead of one growing `message-handler.ts` with `if/else` per message kind (which would force Phases 5 and 6 to edit core code), introduce a small **message bus** registry. Phase 2 only registers the translation kinds; YouTube cache, image fetch fallback, etc. are added later by their own feature modules without touching Phase 2 files.

Also fix MV3 SW long-operation termination risk by keeping the SW alive while a request is in flight.

**Files:**
- Create: `src/background/message-bus.ts`
- Create: `src/background/keep-alive.ts`
- Create: `src/background/handlers/translation-handlers.ts`
- Modify: `src/background/index.ts`
- Create: `tests/unit/message-bus.test.ts`
- Create: `tests/unit/translation-handlers.test.ts`

- [ ] **Step 1: Write failing test for message bus**

`tests/unit/message-bus.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import { MessageBus } from '../../src/background/message-bus';

describe('MessageBus', () => {
  it('routes a message by kind to the registered handler', async () => {
    const bus = new MessageBus();
    const handler = vi.fn(async () => ({ ok: true, value: 42 }));
    bus.register('foo', handler as any);
    const resp = await bus.dispatch({ kind: 'foo', x: 1 } as any);
    expect(handler).toHaveBeenCalled();
    expect(resp).toEqual({ ok: true, value: 42 });
  });

  it('returns undefined for unknown kind (lets other listeners handle it)', async () => {
    const bus = new MessageBus();
    const resp = await bus.dispatch({ kind: 'nonexistent' } as any);
    expect(resp).toBeUndefined();
  });

  it('rejects re-registering the same kind (prevents accidental collisions)', () => {
    const bus = new MessageBus();
    bus.register('foo', (async () => undefined) as any);
    expect(() => bus.register('foo', (async () => undefined) as any)).toThrow(/already/i);
  });

  it('catches handler errors and returns standardised error response', async () => {
    const bus = new MessageBus();
    bus.register('boom', (async () => { throw new Error('kaboom'); }) as any);
    const resp = await bus.dispatch({ kind: 'boom' } as any);
    expect(resp).toMatchObject({ ok: false });
    expect((resp as any).error).toContain('kaboom');
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/message-bus.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement message bus**

`src/background/message-bus.ts`:

```typescript
import { logger } from '../shared/logger';

type Handler = (msg: any) => Promise<unknown> | unknown;

export class MessageBus {
  private handlers = new Map<string, Handler>();

  register(kind: string, handler: Handler): void {
    if (this.handlers.has(kind)) {
      throw new Error(`MessageBus: kind "${kind}" already registered`);
    }
    this.handlers.set(kind, handler);
  }

  /** Returns the handler's response, or undefined if no handler is registered. */
  async dispatch(msg: { kind?: string }): Promise<unknown> {
    if (!msg?.kind) return undefined;
    const handler = this.handlers.get(msg.kind);
    if (!handler) return undefined;
    try {
      return await handler(msg);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('bus', `handler "${msg.kind}" threw`, error);
      return { ok: false, kind: 'error', requestId: (msg as any).requestId, error };
    }
  }

  /** Bind onto chrome.runtime.onMessage. Call once at SW boot. */
  listen(): void {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      this.dispatch(msg).then((resp) => sendResponse(resp));
      return true; // keep channel open for async sendResponse
    });
  }
}
```

- [ ] **Step 4: Run bus test, verify pass**

Run: `pnpm test tests/unit/message-bus.test.ts`
Expected: PASS (4 passing).

- [ ] **Step 5: Write failing test for translation handlers**

`tests/unit/translation-handlers.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registerTranslationHandlers } from '../../src/background/handlers/translation-handlers';
import { MessageBus } from '../../src/background/message-bus';
import { TranslationRouter } from '../../src/background/translation-router';
import { ProviderRegistry } from '../../src/background/providers/registry';
import { CacheManager } from '../../src/background/cache-manager';
import { SettingsStore } from '../../src/background/settings-store';

function mockChrome() {
  const state: Record<string, unknown> = {};
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (k: string) => ({ [k]: state[k] })),
        set: vi.fn(async (o: Record<string, unknown>) => { Object.assign(state, o); }),
      },
      onChanged: { addListener: () => {} },
    },
  };
}

async function newRouter() {
  mockChrome();
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase('TranslationCache');
    r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
  });
  const registry = new ProviderRegistry();
  return { router: new TranslationRouter({ registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: new SettingsStore() }), registry };
}

describe('registerTranslationHandlers', () => {
  beforeEach(() => mockChrome());

  it('handles translate-text-batch via the bus', async () => {
    const { router, registry } = await newRouter();
    registry.register({ id: 'bing', supports: ['text'], translateText: async (b) => b.map((t) => `ZH:${t}`) });
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const resp = await bus.dispatch({
      kind: 'translate-text-batch', contentType: 'webpage', requestId: 'r1', items: [{ id: 'a', text: 'hi' }],
    });
    expect(resp).toMatchObject({ ok: true, kind: 'translate-text-batch-result' });
  });

  it('cancel aborts an in-flight text request', async () => {
    const { router, registry } = await newRouter();
    let aborted = false;
    registry.register({
      id: 'bing',
      supports: ['text'],
      translateText: (_b, _t, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
        }) as Promise<string[]>,
    });
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const respP = bus.dispatch({
      kind: 'translate-text-batch', contentType: 'webpage', requestId: 'r2', items: [{ id: 'a', text: 'hi' }],
    });
    await new Promise((r) => setTimeout(r, 10));
    await bus.dispatch({ kind: 'cancel', requestId: 'r2' });
    const resp = await respP;
    expect(aborted).toBe(true);
    expect((resp as any).ok).toBe(false);
  });

  it('keep-alive ping is registered and returns pong', async () => {
    const { router } = await newRouter();
    const bus = new MessageBus();
    registerTranslationHandlers(bus, router);
    const resp = await bus.dispatch({ kind: 'sw-ping' });
    expect(resp).toEqual({ ok: true, kind: 'sw-pong' });
  });
});
```

- [ ] **Step 6: Run, verify fail**

Run: `pnpm test tests/unit/translation-handlers.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 7: Implement translation handlers**

`src/background/handlers/translation-handlers.ts`:

```typescript
import type { MessageBus } from '../message-bus';
import type { TranslationRouter } from '../translation-router';
import type {
  TranslateRequest,
  TranslateTextResponse,
  TranslateImageResponse,
  TranslateErrorResponse,
} from '../../shared/messages';
import { logger } from '../../shared/logger';

const inflight = new Map<string, AbortController>();

export function registerTranslationHandlers(bus: MessageBus, router: TranslationRouter): void {
  bus.register('translate-text-batch', async (msg: Extract<TranslateRequest, { kind: 'translate-text-batch' }>) => {
    const ctrl = new AbortController();
    inflight.set(msg.requestId, ctrl);
    try {
      const { results } = await router.translateTextBatch({
        contentType: msg.contentType,
        items: msg.items,
        videoId: msg.videoId,
        signal: ctrl.signal,
      });
      return { ok: true, kind: 'translate-text-batch-result', requestId: msg.requestId, results } as TranslateTextResponse;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('handler', 'text batch failed', { requestId: msg.requestId, error });
      return { ok: false, requestId: msg.requestId, error } as TranslateErrorResponse;
    } finally {
      inflight.delete(msg.requestId);
    }
  });

  bus.register('translate-image', async (msg: Extract<TranslateRequest, { kind: 'translate-image' }>) => {
    const ctrl = new AbortController();
    inflight.set(msg.requestId, ctrl);
    try {
      const { translation } = await router.translateImage({
        dataUrl: msg.dataUrl,
        imageBytesHashHint: msg.imageBytesHashHint,
        signal: ctrl.signal,
      });
      return { ok: true, kind: 'translate-image-result', requestId: msg.requestId, translation } as TranslateImageResponse;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('handler', 'image translate failed', { requestId: msg.requestId, error });
      return { ok: false, requestId: msg.requestId, error } as TranslateErrorResponse;
    } finally {
      inflight.delete(msg.requestId);
    }
  });

  bus.register('cancel', async (msg: { requestId: string }) => {
    const ctrl = inflight.get(msg.requestId);
    ctrl?.abort();
    inflight.delete(msg.requestId);
    return { ok: true, kind: 'cancel-ack' };
  });

  // Lightweight keep-alive ping (see keep-alive.ts).
  bus.register('sw-ping', async () => ({ ok: true, kind: 'sw-pong' }));
}
```

- [ ] **Step 8: Implement SW keep-alive helper**

> **Why this exists**: MV3 Service Workers terminate after 30s of inactivity. Long fetches (LLM batches taking 20-40s) might or might not keep the SW alive depending on Chrome's heuristics. The `pingWhileBusy` helper guarantees liveness by polling a no-op `chrome.runtime.getPlatformInfo()` every 20 seconds while a request is in flight. Content scripts wrap their long requests with this helper.

`src/background/keep-alive.ts`:

```typescript
/** Run an async operation while periodically pinging a no-op chrome API to keep
 *  the Service Worker from being terminated mid-operation.
 */
export async function withKeepAlive<T>(op: () => Promise<T>, intervalMs = 20_000): Promise<T> {
  let stop = false;
  const pinger = (async () => {
    while (!stop) {
      await new Promise((r) => setTimeout(r, intervalMs));
      if (stop) break;
      try { await chrome.runtime.getPlatformInfo(); } catch { /* ignore */ }
    }
  })();
  try {
    return await op();
  } finally {
    stop = true;
    await pinger.catch(() => {});
  }
}
```

Wrap the long-running translateText/translateImage paths in `translation-handlers.ts`:

```typescript
import { withKeepAlive } from '../keep-alive';

// inside translate-text-batch handler, wrap the router call:
const { results } = await withKeepAlive(() => router.translateTextBatch({ ... }));
// inside translate-image handler:
const { translation } = await withKeepAlive(() => router.translateImage({ ... }));
```

- [ ] **Step 9: Run translation-handlers test, verify pass**

Run: `pnpm test tests/unit/translation-handlers.test.ts`
Expected: PASS (3 passing).

- [ ] **Step 10: Wire bus + handlers into Service Worker entry**

Replace `src/background/index.ts`:

```typescript
import { TranslationRouter } from './translation-router';
import { ProviderRegistry } from './providers/registry';
import { CacheManager } from './cache-manager';
import { SettingsStore } from './settings-store';
import { MessageBus } from './message-bus';
import { registerTranslationHandlers } from './handlers/translation-handlers';
import { logger } from '../shared/logger';

logger.info('sw', 'Service Worker booted');

// These constructors are cheap; IndexedDB connection is opened lazily.
const settings = new SettingsStore();
const cache = new CacheManager({ maxSizeMB: 200 });
const registry = new ProviderRegistry();
const router = new TranslationRouter({ registry, cache, settings });

// Singleton message bus. Feature modules register their own handlers below
// and in later phases (YouTube cache in Phase 5, image fetch fallback in Phase 6).
export const bus = new MessageBus();
registerTranslationHandlers(bus, router);

// Providers are registered in Phase 3 (Bing) and Phase 4 (LLMs, VLMs).

bus.listen();

// Re-export shared singletons so feature modules added in later phases can attach
// their own handlers without importing the bus through a new transitive chain.
export const sharedSingletons = { settings, cache, registry, router };
```

- [ ] **Step 11: Build, load extension, verify**

Run: `pnpm build`. Reload at `chrome://extensions`. Open SW DevTools. Expected: `[TT:sw] Service Worker booted` and no errors.

- [ ] **Step 12: Commit**

```bash
git add src/background/index.ts src/background/message-bus.ts src/background/keep-alive.ts src/background/handlers/translation-handlers.ts tests/unit/message-bus.test.ts tests/unit/translation-handlers.test.ts
git commit -m "feat(background): pluggable message bus, translation handlers, SW keep-alive"
```

---

**Phase 2 acceptance:** All unit tests pass (`pnpm test`). Extension loads cleanly. No providers registered yet, so actual translation requests will fail — that's expected.

---

## Phase 3: First Working Slice — Bing + Webpage Translation

Goal: end-to-end webpage translation works with the free Bing engine. After this phase you can install the extension, browse English pages, click the toolbar icon, and see bilingual translations.

### Task 3.1: Bing free provider

**Files:**
- Create: `src/background/providers/bing-free.ts`
- Create: `tests/unit/bing-free.test.ts`

> **前置依赖**：开始本任务前必须先 Read `spikes/01-free-endpoints/FINDINGS.md`，使用其中验证过的端点 URL 和鉴权抓取代码。如果与下面的示例代码不一致，以 FINDINGS 为准。Bing 改版的可能性比 spike 时的认知更高，盲信 plan 里的代码可能直接 404。

- [ ] **Step 1: Write failing test**

`tests/unit/bing-free.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BingFreeProvider } from '../../src/background/providers/bing-free';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('BingFreeProvider', () => {
  it('translates a batch by calling ttranslatev3 for each item', async () => {
    // Mock auth-scrape page
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/translator')) {
        return new Response(
          'IG:"IG123"... data-iid="iid.1"... params_AbusePreventionHelper = [12345, "tok-abc", 1000]',
          { status: 200 },
        );
      }
      if (u.includes('ttranslatev3')) {
        return new Response(JSON.stringify([{ translations: [{ text: 'translated', to: 'zh-Hans' }] }]), {
          status: 200,
        });
      }
      throw new Error('unexpected ' + u);
    });
    (globalThis as any).fetch = fetchMock;

    const p = new BingFreeProvider();
    const out = await p.translateText(['hello', 'world'], 'zh-CN');
    expect(out).toEqual(['translated', 'translated']);
    // 1 auth + 2 translate
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('re-scrapes auth when previous token is rejected (HTTP 400)', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async (url: string | URL) => {
      callCount++;
      const u = String(url);
      if (u.includes('/translator')) {
        return new Response(
          'IG:"IG' + callCount + '"... data-iid="iid.x"... params_AbusePreventionHelper = [1, "t", 1]',
          { status: 200 },
        );
      }
      if (u.includes('ttranslatev3')) {
        if (callCount === 2) return new Response('expired', { status: 400 });
        return new Response(JSON.stringify([{ translations: [{ text: 'ok', to: 'zh-Hans' }] }]), { status: 200 });
      }
      throw new Error('unexpected ' + u);
    });
    (globalThis as any).fetch = fetchMock;

    const p = new BingFreeProvider();
    const out = await p.translateText(['hi'], 'zh-CN');
    expect(out).toEqual(['ok']);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/bing-free.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement Bing provider**

`src/background/providers/bing-free.ts`:

```typescript
import type { TranslationProvider, TargetLang } from './types';
import { logger } from '../../shared/logger';

interface BingAuth {
  ig: string;
  iid: string;
  key: number;
  token: string;
  fetchedAt: number;
}

const AUTH_TTL_MS = 30 * 60 * 1000; // 30 min
const TRANSLATE_URL = 'https://www.bing.com/ttranslatev3';
const PAGE_URL = 'https://www.bing.com/translator';

export class BingFreeProvider implements TranslationProvider {
  id = 'bing';
  supports = ['text'] as const;
  private auth: BingAuth | null = null;

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    // Bing's free endpoint translates one text per request; we serialize but
    // network is keep-alive so the cost is mostly RTT.
    const out: string[] = [];
    for (const text of batch) {
      out.push(await this.translateOne(text, targetLang, signal));
    }
    return out;
  }

  private async translateOne(text: string, targetLang: TargetLang, signal?: AbortSignal): Promise<string> {
    const bingTo = targetLang === 'zh-CN' ? 'zh-Hans' : targetLang;
    let attempt = 0;
    while (attempt < 2) {
      const auth = await this.getAuth(signal);
      const url = `${TRANSLATE_URL}?isVertical=1&IG=${auth.ig}&IID=${auth.iid}`;
      const body = new URLSearchParams({
        fromLang: 'en',
        text,
        to: bingTo,
        token: auth.token,
        key: String(auth.key),
      });
      const res = await fetch(url, { method: 'POST', body, signal, credentials: 'include' });
      if (res.status === 400 || res.status === 401) {
        logger.warn('bing', 'auth rejected, re-scraping', { status: res.status });
        this.auth = null;
        attempt++;
        continue;
      }
      if (!res.ok) throw new Error(`Bing translate HTTP ${res.status}`);
      const data = await res.json() as Array<{ translations: Array<{ text: string }> }>;
      const translation = data?.[0]?.translations?.[0]?.text;
      if (!translation) throw new Error(`Bing translate: unexpected response shape`);
      return translation;
    }
    throw new Error('Bing translate: auth re-scrape exhausted');
  }

  private async getAuth(signal?: AbortSignal): Promise<BingAuth> {
    if (this.auth && Date.now() - this.auth.fetchedAt < AUTH_TTL_MS) return this.auth;
    const res = await fetch(PAGE_URL, { credentials: 'include', signal });
    if (!res.ok) throw new Error(`Bing /translator HTTP ${res.status}`);
    const html = await res.text();
    const igMatch = html.match(/IG:"([^"]+)"/);
    const iidMatch = html.match(/data-iid="([^"]+)"/);
    const paramsMatch = html.match(/params_AbusePreventionHelper\s*=\s*\[([^\]]+)\]/);
    if (!igMatch || !iidMatch || !paramsMatch) {
      throw new Error('Bing auth scrape: page format changed');
    }
    const parts = paramsMatch[1].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    const auth: BingAuth = {
      ig: igMatch[1],
      iid: iidMatch[1],
      key: Number(parts[0]),
      token: parts[1],
      fetchedAt: Date.now(),
    };
    this.auth = auth;
    return auth;
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/bing-free.test.ts`
Expected: PASS (2 passing).

- [ ] **Step 5: Register Bing in background entry**

Modify `src/background/index.ts` — replace the comment about providers with actual registration:

```typescript
// Add this import near the top
import { BingFreeProvider } from './providers/bing-free';

// Replace the "Providers are registered in Phase 3..." comment block with:
registry.register(new BingFreeProvider());
```

- [ ] **Step 6: Commit**

```bash
git add src/background/providers/bing-free.ts tests/unit/bing-free.test.ts src/background/index.ts
git commit -m "feat(providers): Bing free translation provider with auth re-scrape"
```

---

### Task 3.2: DOM Scanner (M3) — extract translatable units

**Files:**
- Create: `src/content/dom-scanner.ts`
- Create: `tests/unit/dom-scanner.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/dom-scanner.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { extractTranslationUnits } from '../../src/content/dom-scanner';

function setupDoc(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}

describe('extractTranslationUnits', () => {
  it('extracts text from simple paragraphs', () => {
    const root = setupDoc('<p>Hello world</p><p>Second paragraph</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text)).toEqual(['Hello world', 'Second paragraph']);
  });

  it('treats parent of mixed inline content as one unit', () => {
    const root = setupDoc('<p>Hello <strong>world</strong>, today</p>');
    const units = extractTranslationUnits(root);
    expect(units).toHaveLength(1);
    expect(units[0].text.replace(/\s+/g, ' ').trim()).toBe('Hello world, today');
  });

  it('skips script, style, code, pre, input, textarea, contenteditable', () => {
    const root = setupDoc(`
      <p>Translate me</p>
      <script>const x = "Do not translate";</script>
      <style>.x { color: red; }</style>
      <code>noTranslateInCode</code>
      <pre>line1\nline2</pre>
      <input value="Skip input">
      <textarea>Skip textarea</textarea>
      <div contenteditable="true">Skip editable</div>
    `);
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Translate me']);
  });

  it('skips empty text and pure whitespace', () => {
    const root = setupDoc('<p></p><p>   </p><p>real text</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['real text']);
  });

  it('skips text that is purely numeric or punctuation', () => {
    const root = setupDoc('<p>123</p><p>!!!</p><p>$5.99</p><p>real text</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['real text']);
  });

  it('assigns unique ids to each unit', () => {
    const root = setupDoc('<p>a</p><p>b</p><p>c</p>');
    const units = extractTranslationUnits(root);
    const ids = units.map((u) => u.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('recurses into shadow DOM', () => {
    const root = setupDoc('<div id="host"></div><p>outside</p>');
    const host = root.querySelector('#host')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<p>inside shadow</p>';
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim()).sort()).toEqual(['inside shadow', 'outside']);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/dom-scanner.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement DOM scanner**

`src/content/dom-scanner.ts`:

```typescript
export interface TranslationUnit {
  id: string;
  text: string;
  element: HTMLElement;
}

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'INPUT', 'TEXTAREA',
  'SELECT', 'OPTION', 'BUTTON', 'SVG', 'CANVAS', 'IFRAME', 'VIDEO', 'AUDIO',
]);

const ATTR_ID = 'data-tt-id';
const TRANSLATION_CLASS = 'tt-translation';

let unitCounter = 0;
function nextId(): string {
  unitCounter++;
  return `tt-${Date.now().toString(36)}-${unitCounter}`;
}

export function extractTranslationUnits(root: HTMLElement): TranslationUnit[] {
  const units: TranslationUnit[] = [];
  visit(root, units);
  return units;
}

function visit(node: Node, out: TranslationUnit[]): void {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;

  if (SKIP_TAGS.has(el.tagName)) return;
  if (el.isContentEditable) return;
  if (el.classList.contains(TRANSLATION_CLASS)) return;

  // Recurse into shadow DOM if present.
  if (el.shadowRoot) {
    for (const child of Array.from(el.shadowRoot.childNodes)) visit(child, out);
  }

  // A "leaf-text parent" is an element whose direct children include at least
  // one non-empty text node, and whose children are only text or inline tags
  // (no block-level descendants we'd want to translate separately).
  if (isLeafTextParent(el)) {
    const text = el.innerText.trim();
    if (text && isTranslatable(text)) {
      const id = nextId();
      el.setAttribute(ATTR_ID, id);
      out.push({ id, text, element: el });
    }
    // Don't recurse further into a leaf-text parent.
    return;
  }

  for (const child of Array.from(el.childNodes)) visit(child, out);
}

const INLINE_TAGS = new Set([
  'A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'U', 'SMALL', 'MARK',
  'SUB', 'SUP', 'CITE', 'Q', 'BR', 'WBR', 'ABBR', 'TIME', 'BDI', 'BDO',
  'KBD', 'SAMP', 'VAR', 'DFN',
]);

function isLeafTextParent(el: HTMLElement): boolean {
  let hasText = false;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child.textContent ?? '').trim()) hasText = true;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as HTMLElement).tagName;
      if (!INLINE_TAGS.has(tag)) return false;
    }
  }
  return hasText;
}

function isTranslatable(text: string): boolean {
  // Skip pure digits, pure punctuation, currency-only.
  if (!/[A-Za-z]/.test(text)) return false;
  // Require at least one Latin word of length 2+.
  return /[A-Za-z]{2,}/.test(text);
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/dom-scanner.test.ts`
Expected: PASS (7 passing).

- [ ] **Step 5: Commit**

```bash
git add src/content/dom-scanner.ts tests/unit/dom-scanner.test.ts
git commit -m "feat(content): DOM scanner extracts leaf-text parents as translation units"
```

---

### Task 3.3: Bilingual injection + removal

**Files:**
- Modify: `src/content/dom-scanner.ts`
- Modify: `tests/unit/dom-scanner.test.ts`
- Create/modify: `src/content/styles/webpage-bilingual.css`

- [ ] **Step 1: Add failing tests for inject/remove**

Append to `tests/unit/dom-scanner.test.ts`:

```typescript
import { injectTranslations, removeAllTranslations } from '../../src/content/dom-scanner';

describe('injectTranslations / removeAllTranslations', () => {
  it('appends a translation span after each translated unit', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    injectTranslations([{ id: 'u1', translation: '你好' }]);
    const span = document.querySelector('.tt-translation');
    expect(span?.textContent).toBe('你好');
    expect(span?.previousElementSibling?.textContent).toBe('Hello');
  });

  it('ignores ids that no longer exist in DOM', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    expect(() =>
      injectTranslations([
        { id: 'u1', translation: '你好' },
        { id: 'missing', translation: '不存在' },
      ]),
    ).not.toThrow();
    expect(document.querySelectorAll('.tt-translation').length).toBe(1);
  });

  it('removeAllTranslations clears all injected spans and ids', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p><p data-tt-id="u2">World</p>';
    injectTranslations([
      { id: 'u1', translation: '你好' },
      { id: 'u2', translation: '世界' },
    ]);
    expect(document.querySelectorAll('.tt-translation').length).toBe(2);
    removeAllTranslations();
    expect(document.querySelectorAll('.tt-translation').length).toBe(0);
    expect(document.querySelectorAll('[data-tt-id]').length).toBe(0);
  });

  it('injecting twice replaces rather than duplicating', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    injectTranslations([{ id: 'u1', translation: '你好' }]);
    injectTranslations([{ id: 'u1', translation: '你好（修改）' }]);
    const spans = document.querySelectorAll('.tt-translation');
    expect(spans.length).toBe(1);
    expect(spans[0].textContent).toBe('你好（修改）');
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/dom-scanner.test.ts -t "injectTranslations"`
Expected: FAIL — functions not exported.

- [ ] **Step 3: Implement inject/remove**

Append to `src/content/dom-scanner.ts`:

```typescript
const TRANSLATION_ATTR = 'data-tt-translation-for';

export function injectTranslations(results: { id: string; translation: string }[]): void {
  for (const r of results) {
    const target = document.querySelector(`[${ATTR_ID}="${cssEscape(r.id)}"]`);
    if (!target) continue;

    // Remove any previous injection for this id.
    const existing = document.querySelector(`[${TRANSLATION_ATTR}="${cssEscape(r.id)}"]`);
    existing?.remove();

    const span = document.createElement('span');
    span.className = TRANSLATION_CLASS;
    span.setAttribute(TRANSLATION_ATTR, r.id);
    span.textContent = r.translation;
    target.insertAdjacentElement('afterend', span);
  }
}

export function removeAllTranslations(): void {
  document.querySelectorAll(`.${TRANSLATION_CLASS}`).forEach((el) => el.remove());
  document.querySelectorAll(`[${ATTR_ID}]`).forEach((el) => el.removeAttribute(ATTR_ID));
}

function cssEscape(s: string): string {
  // CSS.escape may not exist in all jsdom-like envs; fall back to manual quoting.
  if (typeof (globalThis as any).CSS?.escape === 'function') return (globalThis as any).CSS.escape(s);
  return s.replace(/(["\\\]])/g, '\\$1');
}
```

- [ ] **Step 4: Add CSS for bilingual display**

`src/content/styles/webpage-bilingual.css`:

```css
.tt-translation {
  display: block;
  margin-top: 4px;
  padding: 4px 8px;
  background: rgba(138, 180, 248, 0.10);
  border-left: 3px solid #8ab4f8;
  color: inherit;
  font-size: 0.96em;
  line-height: 1.55;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  white-space: normal;
  word-break: break-word;
}
@media (prefers-color-scheme: dark) {
  .tt-translation {
    background: rgba(138, 180, 248, 0.14);
  }
}
```

- [ ] **Step 5: Run tests, verify pass**

Run: `pnpm test tests/unit/dom-scanner.test.ts`
Expected: PASS (11 passing total).

- [ ] **Step 6: Commit**

```bash
git add src/content/dom-scanner.ts tests/unit/dom-scanner.test.ts src/content/styles/webpage-bilingual.css
git commit -m "feat(content): bilingual inject and remove with CSS styling"
```

---

### Task 3.4: Content script orchestrator — talks to background

**Files:**
- Modify: `src/content/index.ts`

- [ ] **Step 1: Implement orchestrator**

Replace `src/content/index.ts`:

```typescript
import { extractTranslationUnits, injectTranslations, removeAllTranslations } from './dom-scanner';
import { logger } from '../shared/logger';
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
  return undefined;
});

logger.info('content', 'loaded on', location.hostname);
```

- [ ] **Step 2: Build and reload extension**

Run: `pnpm build`. Reload at `chrome://extensions`. Open the SW DevTools and a webpage — confirm both `[TT:sw]` and `[TT:content]` logs appear without errors.

- [ ] **Step 3: Commit**

```bash
git add src/content/index.ts
git commit -m "feat(content): orchestrator handling translate/cancel/restore states"
```

---

### Task 3.5: Popup UI — trigger translation

**Files:**
- Modify: `src/popup/popup.html`
- Modify: `src/popup/popup.ts`
- Create: `src/popup/popup.css`

- [ ] **Step 1: Replace popup.html**

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>Translation Tool</title>
    <link rel="stylesheet" href="./popup.css" />
  </head>
  <body>
    <header>
      <h1>Translation Tool</h1>
    </header>
    <main>
      <button id="translate" class="primary">翻译当前页面 / 还原</button>
      <p id="status" class="status"></p>
      <a id="options" href="#" class="link">⚙ 打开设置</a>
    </main>
    <script type="module" src="./popup.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Create popup.css**

```css
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 260px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  color: #222;
  background: #fff;
}
header { padding: 12px 14px 6px; }
header h1 { font-size: 14px; font-weight: 600; color: #555; }
main { padding: 4px 14px 14px; }
button.primary {
  width: 100%;
  padding: 10px 12px;
  background: #1a73e8;
  color: #fff;
  border: none;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
}
button.primary:hover { background: #1765c8; }
button.primary:disabled { background: #999; cursor: not-allowed; }
.status { margin-top: 10px; min-height: 16px; font-size: 12px; color: #666; }
.link {
  display: inline-block;
  margin-top: 12px;
  font-size: 12px;
  color: #1a73e8;
  text-decoration: none;
}
.link:hover { text-decoration: underline; }
@media (prefers-color-scheme: dark) {
  body { color: #ddd; background: #202124; }
  header h1 { color: #aaa; }
  .status { color: #aaa; }
}
```

- [ ] **Step 3: Implement popup.ts**

```typescript
import { logger } from '../shared/logger';

const btn = document.getElementById('translate') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLParagraphElement;
const optionsLink = document.getElementById('options') as HTMLAnchorElement;

btn.addEventListener('click', async () => {
  btn.disabled = true;
  status.textContent = '翻译中…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      status.textContent = '没有可用的标签页';
      return;
    }
    const resp = await chrome.tabs.sendMessage(tab.id, { kind: 'toggle-translate-page' });
    status.textContent = resp?.state === 'translated' ? '已翻译' : '已还原原文';
  } catch (e) {
    logger.error('popup', 'send failed', e);
    status.textContent = '失败：' + (e instanceof Error ? e.message : String(e));
  } finally {
    btn.disabled = false;
  }
});

optionsLink.addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
```

- [ ] **Step 4: Wire keyboard command to trigger same action**

Add to `src/background/index.ts` after the existing listener registration:

```typescript
chrome.commands?.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translate') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  await chrome.tabs.sendMessage(tab.id, { kind: 'toggle-translate-page' });
});
```

- [ ] **Step 5: Build and test end-to-end**

1. `pnpm build`
2. Reload extension at `chrome://extensions`
3. Open `https://en.wikipedia.org/wiki/Translation` (or any English article)
4. Click toolbar icon → popup opens
5. Click "翻译当前页面 / 还原" → wait — status updates to "已翻译"
6. Verify bilingual translations appear under each paragraph
7. Click again → reverts to original
8. Try `Alt+A` keyboard shortcut — same toggle behavior

If translation fails: open SW DevTools and content script DevTools to see error logs. Most likely culprits: Bing auth scrape regex (verify against Spike 1 findings), or `host_permissions` not granted.

- [ ] **Step 6: Commit**

```bash
git add src/popup src/background/index.ts
git commit -m "feat(popup): toolbar button triggers webpage translation; Alt+A shortcut"
```

---

### Task 3.6: SPA route-change handling

**Files:**
- Modify: `src/content/index.ts`

- [ ] **Step 1: Add route-change cleanup**

In `src/content/index.ts`, before the final `logger.info(...)` line, insert:

```typescript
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
```

- [ ] **Step 2: Manual verify**

Open https://github.com (an SPA). Translate the page → click a repo link (URL changes via pushState) → confirm translation state resets (re-clicking translates the new page fresh).

- [ ] **Step 3: Commit**

```bash
git add src/content/index.ts
git commit -m "feat(content): reset translation state on SPA route changes"
```

---

**Phase 3 acceptance:** Install extension, browse any English article (Wikipedia, BBC, NYT), click toolbar icon (or `Alt+A`) → bilingual translation appears within seconds. Click again → reverts. SPA navigation resets cleanly.

---

## Phase 4: LLM Providers + Options Page (BYOK)

Goal: user can configure DeepSeek / Kimi API keys and switch providers per content type. LLM batch protocol with editing-resistant parsing and single-segment fallback.

### Task 4.1: Google free provider (so we have a primary/secondary pair)

**Files:**
- Create: `src/background/providers/google-free.ts`
- Create: `tests/unit/google-free.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/google-free.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GoogleFreeProvider } from '../../src/background/providers/google-free';

beforeEach(() => vi.restoreAllMocks());

describe('GoogleFreeProvider', () => {
  it('translates a batch, joining chunks per item', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      const q = new URL(u).searchParams.get('q')!;
      // Mimic the [[["chunk1",...],["chunk2",...]], null, "en", ...] shape
      const chunks = q.split('. ').filter(Boolean).map((c) => [`[zh]${c}`, c, null, null, 1]);
      return new Response(JSON.stringify([chunks]), { status: 200 });
    });
    (globalThis as any).fetch = fetchMock;
    const p = new GoogleFreeProvider();
    const out = await p.translateText(['Hello. World.'], 'zh-CN');
    expect(out[0]).toContain('[zh]Hello');
    expect(out[0]).toContain('[zh]World');
  });

  it('throws on non-200', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 429 }));
    const p = new GoogleFreeProvider();
    await expect(p.translateText(['x'], 'zh-CN')).rejects.toThrow(/HTTP 429/);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/google-free.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement provider**

`src/background/providers/google-free.ts`:

```typescript
import type { TranslationProvider, TargetLang } from './types';

const ENDPOINT = 'https://translate.googleapis.com/translate_a/single';

export class GoogleFreeProvider implements TranslationProvider {
  id = 'google-free';
  supports = ['text'] as const;

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    const tl = targetLang === 'zh-CN' ? 'zh-CN' : targetLang;
    const out: string[] = [];
    for (const text of batch) {
      const url = `${ENDPOINT}?client=gtx&sl=en&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`Google free translate HTTP ${res.status}`);
      const data = await res.json() as Array<Array<Array<unknown>>>;
      // data[0] is an array of segments [[translated, original, ...], ...]
      const joined = data[0].map((seg) => String(seg[0] ?? '')).join('');
      out.push(joined);
    }
    return out;
  }
}
```

- [ ] **Step 4: Run test, verify pass; register provider**

Run: `pnpm test tests/unit/google-free.test.ts`
Expected: PASS.

Modify `src/background/index.ts` to register:

```typescript
import { GoogleFreeProvider } from './providers/google-free';
// ... after registry.register(new BingFreeProvider());
registry.register(new GoogleFreeProvider());
```

- [ ] **Step 5: Commit**

```bash
git add src/background/providers/google-free.ts tests/unit/google-free.test.ts src/background/index.ts
git commit -m "feat(providers): Google free translation endpoint"
```

---

### Task 4.2: Free engine auto-fallback wrapper

**Files:**
- Create: `src/background/providers/free-engine-fallback.ts`
- Create: `tests/unit/free-engine-fallback.test.ts`

When `settings.providers.webpage === 'bing'`, we actually want to try Bing first, fall back to Google on failure. This wrapper sits between the router and the real providers.

- [ ] **Step 1: Write failing test**

`tests/unit/free-engine-fallback.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import { FreeEngineFallback } from '../../src/background/providers/free-engine-fallback';
import type { TranslationProvider } from '../../src/background/providers/types';

const makeProvider = (id: string, behavior: 'ok' | 'fail'): TranslationProvider => ({
  id,
  supports: ['text'],
  translateText: vi.fn(async (b: string[]) => {
    if (behavior === 'fail') throw new Error(`${id} down`);
    return b.map((t) => `[${id}]${t}`);
  }),
});

describe('FreeEngineFallback', () => {
  it('uses primary when primary works', async () => {
    const primary = makeProvider('bing', 'ok');
    const secondary = makeProvider('google-free', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[bing]hi');
    expect(secondary.translateText).not.toHaveBeenCalled();
  });

  it('falls back to secondary when primary throws', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[google-free]hi');
  });

  it('throws aggregated error when both fail', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'fail');
    const wrap = new FreeEngineFallback(primary, secondary);
    await expect(wrap.translateText(['hi'], 'zh-CN')).rejects.toThrow(/both .* failed/i);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/free-engine-fallback.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement wrapper**

`src/background/providers/free-engine-fallback.ts`:

```typescript
import type { TranslationProvider, TargetLang } from './types';
import { logger } from '../../shared/logger';

export class FreeEngineFallback implements TranslationProvider {
  id: string;
  supports = ['text'] as const;

  constructor(
    private primary: TranslationProvider,
    private secondary: TranslationProvider,
  ) {
    this.id = `free-fallback(${primary.id},${secondary.id})`;
  }

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    try {
      return await this.primary.translateText(batch, targetLang, signal);
    } catch (e1) {
      logger.warn('free-fallback', `primary ${this.primary.id} failed, trying ${this.secondary.id}`, e1);
      try {
        return await this.secondary.translateText(batch, targetLang, signal);
      } catch (e2) {
        throw new Error(
          `both free engines failed: ${this.primary.id}=${(e1 as Error).message}; ${this.secondary.id}=${(e2 as Error).message}`,
        );
      }
    }
  }
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/free-engine-fallback.test.ts`
Expected: PASS.

- [ ] **Step 5: Wire fallback into router resolution**

The router currently does `registry.get(providerId)` directly. Add a thin resolver that, when the requested id matches `freeEngineFallback.primary`, returns the wrapped version. Modify `src/background/translation-router.ts`:

Add after the existing imports:

```typescript
import { FreeEngineFallback } from './providers/free-engine-fallback';
```

Add a private method on `TranslationRouter`:

```typescript
  private async resolveProvider(providerId: string): Promise<import('./providers/types').TranslationProvider> {
    const settings = await this.deps.settings.get();
    const fb = settings.freeEngineFallback;
    if (providerId === fb.primary && this.deps.registry.has(fb.secondary) && providerId !== fb.secondary) {
      return new FreeEngineFallback(
        this.deps.registry.get(fb.primary),
        this.deps.registry.get(fb.secondary),
      );
    }
    return this.deps.registry.get(providerId);
  }
```

Replace `const provider = this.deps.registry.get(providerId);` (in `translateTextBatch`) with:

```typescript
    const provider = await this.resolveProvider(providerId);
```

- [ ] **Step 6: Run all tests; everything still passes**

Run: `pnpm test`
Expected: PASS (all suites).

- [ ] **Step 7: Commit**

```bash
git add src/background/providers/free-engine-fallback.ts tests/unit/free-engine-fallback.test.ts src/background/translation-router.ts
git commit -m "feat(providers): free-engine fallback wrapper used by router"
```

---

### Task 4.3: LLM batch prompt protocol

**Files:**
- Create: `src/background/providers/llm-batch-prompt.ts`
- Create: `tests/unit/llm-batch-prompt.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/llm-batch-prompt.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { buildBatchPrompt, parseBatchResponse } from '../../src/background/providers/llm-batch-prompt';

describe('buildBatchPrompt', () => {
  it('encodes inputs with [[n]] markers and includes JSON instruction', () => {
    const prompt = buildBatchPrompt(['Hello', 'World']);
    expect(prompt).toContain('[[1]] Hello');
    expect(prompt).toContain('[[2]] World');
    expect(prompt).toMatch(/JSON/i);
    expect(prompt).toMatch(/简体中文/);
  });
});

describe('parseBatchResponse', () => {
  it('parses well-formed JSON array', () => {
    const r = parseBatchResponse('[{"i":1,"t":"你好"},{"i":2,"t":"世界"}]', 2);
    expect(r).toEqual(['你好', '世界']);
  });

  it('strips markdown code fences before parsing', () => {
    const r = parseBatchResponse('```json\n[{"i":1,"t":"你好"}]\n```', 1);
    expect(r).toEqual(['你好']);
  });

  it('tolerates trailing comma and single-quoted JSON-like output', () => {
    const r = parseBatchResponse(`[{'i':1,'t':'你好'},]`, 1);
    expect(r).toEqual(['你好']);
  });

  it('returns translations in input order even if model returns shuffled', () => {
    const r = parseBatchResponse('[{"i":2,"t":"世界"},{"i":1,"t":"你好"}]', 2);
    expect(r).toEqual(['你好', '世界']);
  });

  it('throws when number of items mismatch', () => {
    expect(() => parseBatchResponse('[{"i":1,"t":"你好"}]', 2)).toThrow(/mismatch/i);
  });

  it('throws on unparseable garbage', () => {
    expect(() => parseBatchResponse('definitely not json', 1)).toThrow();
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/llm-batch-prompt.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement prompt + parser**

`src/background/providers/llm-batch-prompt.ts`:

```typescript
export function buildBatchPrompt(items: string[]): string {
  const lines = items.map((t, i) => `[[${i + 1}]] ${t}`).join('\n');
  return [
    '你是翻译助手。把下面用 [[i]] 编号标记的英文片段翻译成简体中文。',
    '严格保持编号一一对应。',
    '只返回一个 JSON 数组，格式为：[{"i":1,"t":"..."},{"i":2,"t":"..."}]',
    '不要包裹在 markdown 代码块中。不要加任何解释。',
    '',
    lines,
  ].join('\n');
}

interface ParsedItem { i: number; t: string }

export function parseBatchResponse(raw: string, expectedCount: number): string[] {
  let text = raw.trim();

  // 1. Strip ```json ... ``` or ``` ... ``` fences.
  const fenceMatch = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) text = fenceMatch[1].trim();

  // 2. Locate the outermost JSON array (LLMs sometimes prepend chatter).
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('LLM response: no JSON array found');
  }
  let jsonish = text.slice(start, end + 1);

  // 3. Tolerate single quotes around keys/values and trailing commas.
  jsonish = jsonish
    .replace(/,(\s*[}\]])/g, '$1')                   // trailing commas
    .replace(/'/g, '"');                              // single → double quotes

  let arr: ParsedItem[];
  try {
    arr = JSON.parse(jsonish) as ParsedItem[];
  } catch (e) {
    throw new Error('LLM response: JSON parse failed: ' + (e as Error).message);
  }
  if (!Array.isArray(arr)) throw new Error('LLM response: not an array');
  if (arr.length !== expectedCount) {
    throw new Error(`LLM response: item count mismatch (got ${arr.length}, expected ${expectedCount})`);
  }

  // Sort by index, then validate all indices 1..N present exactly once.
  const sorted = [...arr].sort((a, b) => (a.i ?? 0) - (b.i ?? 0));
  for (let i = 0; i < expectedCount; i++) {
    if (sorted[i].i !== i + 1) throw new Error('LLM response: indices not consecutive 1..N');
    if (typeof sorted[i].t !== 'string') throw new Error('LLM response: missing/invalid "t" field');
  }
  return sorted.map((x) => x.t);
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/llm-batch-prompt.test.ts`
Expected: PASS (6 passing).

- [ ] **Step 5: Commit**

```bash
git add src/background/providers/llm-batch-prompt.ts tests/unit/llm-batch-prompt.test.ts
git commit -m "feat(providers): LLM batch prompt builder and tolerant response parser"
```

---

### Task 4.4: OpenAI-compatible LLM client (DeepSeek + Kimi)

**Files:**
- Create: `src/background/providers/openai-compatible-llm.ts`
- Create: `src/background/providers/deepseek.ts`
- Create: `src/background/providers/kimi.ts`
- Create: `tests/unit/openai-compatible-llm.test.ts`

DeepSeek and Kimi both expose OpenAI-compatible `/chat/completions` endpoints. We implement one base class and parameterize.

- [ ] **Step 1: Write failing test**

`tests/unit/openai-compatible-llm.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { OpenAICompatibleLLM } from '../../src/background/providers/openai-compatible-llm';

beforeEach(() => vi.restoreAllMocks());

describe('OpenAICompatibleLLM', () => {
  it('batches multiple texts in a single chat/completions request', async () => {
    const fetchMock = vi.fn(async (_url, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body.messages[0].role).toBe('user');
      expect(body.response_format).toEqual({ type: 'json_object' });
      // Verify both items are in the prompt
      expect(body.messages[0].content).toContain('[[1]] hello');
      expect(body.messages[0].content).toContain('[[2]] world');
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"results":[{"i":1,"t":"你好"},{"i":2,"t":"世界"}]}' } }],
        }),
        { status: 200 },
      );
    });
    (globalThis as any).fetch = fetchMock;
    const llm = new OpenAICompatibleLLM({
      id: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test',
    });
    const out = await llm.translateText(['hello', 'world'], 'zh-CN');
    expect(out).toEqual(['你好', '世界']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falls back to per-segment requests when batch parse fails', async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => {
      call++;
      if (call === 1) {
        // Bad batch response
        return new Response(JSON.stringify({ choices: [{ message: { content: 'totally broken' } }] }), { status: 200 });
      }
      // Subsequent single-item calls succeed
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"results":[{"i":1,"t":"译"}]}' } }] }),
        { status: 200 },
      );
    });
    (globalThis as any).fetch = fetchMock;
    const llm = new OpenAICompatibleLLM({
      id: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test',
      maxItemsPerBatch: 8,
    });
    const out = await llm.translateText(['a', 'b'], 'zh-CN');
    expect(out).toEqual(['译', '译']);
    // 1 batch attempt + 2 single-segment fallbacks
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('splits large batch into chunks of maxItemsPerBatch', async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (_url, init: RequestInit) => {
      calls++;
      const body = JSON.parse(init.body as string);
      const prompt = body.messages[0].content;
      // Count [[n]] markers to verify chunk size
      const itemCount = (prompt.match(/\[\[\d+\]\]/g) ?? []).length;
      const results = Array.from({ length: itemCount }, (_, i) => ({ i: i + 1, t: `t${i}` }));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }] }),
        { status: 200 },
      );
    });
    (globalThis as any).fetch = fetchMock;
    const llm = new OpenAICompatibleLLM({
      id: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-test',
      maxItemsPerBatch: 3,
    });
    const inputs = ['1', '2', '3', '4', '5', '6', '7'];
    const out = await llm.translateText(inputs, 'zh-CN');
    expect(out).toHaveLength(7);
    // 7 items / 3 per batch = ceil(7/3) = 3 calls
    expect(calls).toBe(3);
  });

  it('throws when no apiKey configured', async () => {
    const llm = new OpenAICompatibleLLM({
      id: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: '',
    });
    await expect(llm.translateText(['x'], 'zh-CN')).rejects.toThrow(/api key/i);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/openai-compatible-llm.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement base LLM client**

`src/background/providers/openai-compatible-llm.ts`:

```typescript
import type { TranslationProvider, TargetLang } from './types';
import { buildBatchPrompt, parseBatchResponse } from './llm-batch-prompt';
import { logger } from '../../shared/logger';

export interface OpenAICompatibleConfig {
  id: string;
  baseUrl: string;     // e.g. "https://api.deepseek.com"
  model: string;       // e.g. "deepseek-chat"
  apiKey: string;
  /** Cap items per batch request so single HTTP call stays <20s (SW keep-alive
   *  is belt-and-suspenders; small batches are the real guarantee). Default 8. */
  maxItemsPerBatch?: number;
}

interface ChatCompletionsResponse {
  choices: Array<{ message: { content: string } }>;
}

export class OpenAICompatibleLLM implements TranslationProvider {
  id: string;
  supports = ['text'] as const;

  constructor(private cfg: OpenAICompatibleConfig) {
    this.id = cfg.id;
  }

  async translateText(batch: string[], _targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    if (!this.cfg.apiKey) throw new Error(`${this.cfg.id}: API key not configured`);
    if (batch.length === 0) return [];

    const chunkSize = this.cfg.maxItemsPerBatch ?? 8;
    const out: string[] = [];

    for (let i = 0; i < batch.length; i += chunkSize) {
      const chunk = batch.slice(i, i + chunkSize);
      try {
        // 1. Try batched chunk.
        const result = await this.callBatch(chunk, signal);
        out.push(...result);
      } catch (e) {
        logger.warn(this.cfg.id, 'chunk batch failed, falling back to per-item', (e as Error).message);
        // 2. Fallback: one request per item in this chunk only.
        for (const t of chunk) {
          out.push((await this.callBatch([t], signal))[0]);
        }
      }
    }
    return out;
  }

  private async callBatch(batch: string[], signal?: AbortSignal): Promise<string[]> {
    const prompt = buildBatchPrompt(batch);
    const url = `${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        response_format: { type: 'json_object' },
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${this.cfg.id} HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json() as ChatCompletionsResponse;
    const content = data?.choices?.[0]?.message?.content ?? '';

    // response_format: json_object guarantees an OBJECT (not array) at the top level.
    // Our prompt asks for an array but the provider wraps it. Strip any wrapping object
    // and try both shapes.
    const tryShapes = [content, extractInnerArray(content)];
    for (const candidate of tryShapes) {
      if (!candidate) continue;
      try {
        return parseBatchResponse(candidate, batch.length);
      } catch { /* try next */ }
    }
    throw new Error(`${this.cfg.id}: response not parseable as batch`);
  }
}

function extractInnerArray(s: string): string | null {
  // Look for `"results": [ ... ]` or `"items": [ ... ]` patterns.
  const m = s.match(/"(?:results|items|data|translations)"\s*:\s*(\[[\s\S]*?\])/);
  return m ? m[1] : null;
}
```

- [ ] **Step 4: Implement DeepSeek and Kimi wrappers**

`src/background/providers/deepseek.ts`:

```typescript
import { OpenAICompatibleLLM } from './openai-compatible-llm';

export class DeepSeekProvider extends OpenAICompatibleLLM {
  constructor(apiKey: string) {
    super({
      id: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      apiKey,
    });
  }
}
```

`src/background/providers/kimi.ts`:

```typescript
import { OpenAICompatibleLLM } from './openai-compatible-llm';

export class KimiProvider extends OpenAICompatibleLLM {
  constructor(apiKey: string) {
    super({
      id: 'kimi',
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k',
      apiKey,
    });
  }
}
```

- [ ] **Step 5: Run tests, verify pass**

Run: `pnpm test tests/unit/openai-compatible-llm.test.ts`
Expected: PASS (3 passing).

- [ ] **Step 6: Register LLM providers reactively in SW**

Modify `src/background/index.ts`. Replace the existing single-shot provider registration with a function that re-registers when settings change:

```typescript
import { DeepSeekProvider } from './providers/deepseek';
import { KimiProvider } from './providers/kimi';

async function reregisterProviders() {
  const s = await settings.get();
  // Free engines: always available, no key needed
  registry.register(new BingFreeProvider());
  registry.register(new GoogleFreeProvider());
  // LLM providers: only if key is set
  if (s.apiKeys.deepseek) registry.register(new DeepSeekProvider(s.apiKeys.deepseek));
  if (s.apiKeys.kimi) registry.register(new KimiProvider(s.apiKeys.kimi));
}

await reregisterProviders();
settings.subscribe((next, prev) => {
  if (next.apiKeys.deepseek !== prev.apiKeys.deepseek || next.apiKeys.kimi !== prev.apiKeys.kimi) {
    reregisterProviders().catch((e) => logger.error('sw', 'reregister failed', e));
  }
});
```

(The top-level `await` requires the SW entry to be a module — already configured in manifest.)

- [ ] **Step 7: Commit**

```bash
git add src/background/providers tests/unit/openai-compatible-llm.test.ts src/background/index.ts
git commit -m "feat(providers): DeepSeek and Kimi LLM clients sharing OpenAI-compatible base"
```

---

### Task 4.5: Options page UI — provider config

**Files:**
- Modify: `src/options/options.html`
- Modify: `src/options/options.ts`
- Create: `src/options/options.css`

- [ ] **Step 1: Replace options.html**

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>Translation Tool · 设置</title>
    <link rel="stylesheet" href="./options.css" />
  </head>
  <body>
    <h1>Translation Tool 设置</h1>

    <section>
      <h2>翻译引擎</h2>
      <p class="hint">网页、字幕、图片可分别选择不同引擎。免费引擎开箱即用；LLM 引擎需填写 API Key。</p>
      <div class="row">
        <label for="webpage-provider">网页文字</label>
        <select id="webpage-provider">
          <option value="bing">Bing (免费)</option>
          <option value="google-free">Google (免费)</option>
          <option value="deepseek">DeepSeek (BYOK)</option>
          <option value="kimi">Kimi (BYOK)</option>
        </select>
      </div>
      <div class="row">
        <label for="subtitle-provider">YouTube 字幕</label>
        <select id="subtitle-provider">
          <option value="bing">Bing (免费)</option>
          <option value="google-free">Google (免费)</option>
          <option value="deepseek">DeepSeek (BYOK)</option>
          <option value="kimi">Kimi (BYOK)</option>
        </select>
      </div>
      <div class="row">
        <label for="image-provider">图片翻译</label>
        <select id="image-provider">
          <option value="deepseek-vl">DeepSeek-VL (BYOK)</option>
          <option value="kimi-vision">Kimi Vision (BYOK)</option>
        </select>
      </div>
    </section>

    <section>
      <h2>免费引擎降级</h2>
      <p class="hint">当主免费引擎失败时自动切到备用。</p>
      <div class="row">
        <label for="fallback-primary">主</label>
        <select id="fallback-primary">
          <option value="bing">Bing</option>
          <option value="google-free">Google</option>
        </select>
      </div>
      <div class="row">
        <label for="fallback-secondary">备</label>
        <select id="fallback-secondary">
          <option value="bing">Bing</option>
          <option value="google-free">Google</option>
        </select>
      </div>
    </section>

    <section>
      <h2>API Key 管理</h2>
      <p class="hint">仅保存在本机；不会同步到任何云端。</p>
      <div class="row">
        <label for="key-deepseek">DeepSeek Key</label>
        <input id="key-deepseek" type="password" placeholder="sk-..." autocomplete="off" />
      </div>
      <div class="row">
        <label for="key-kimi">Kimi Key</label>
        <input id="key-kimi" type="password" placeholder="sk-..." autocomplete="off" />
      </div>
      <div class="row">
        <label for="key-deepseek-vl">DeepSeek-VL Key</label>
        <input id="key-deepseek-vl" type="password" placeholder="sk-..." autocomplete="off" />
      </div>
      <div class="row">
        <label for="key-kimi-vision">Kimi Vision Key</label>
        <input id="key-kimi-vision" type="password" placeholder="sk-..." autocomplete="off" />
      </div>
    </section>

    <section>
      <h2>YouTube 字幕样式</h2>
      <div class="row">
        <label for="sub-fontsize">字号</label>
        <select id="sub-fontsize">
          <option value="sm">小</option>
          <option value="md">中</option>
          <option value="lg">大</option>
        </select>
      </div>
      <div class="row">
        <label for="sub-position">位置</label>
        <select id="sub-position">
          <option value="bottom">底部</option>
          <option value="top">顶部</option>
        </select>
      </div>
      <div class="row">
        <label for="sub-showoriginal">显示原文</label>
        <input id="sub-showoriginal" type="checkbox" />
      </div>
    </section>

    <section>
      <h2>缓存</h2>
      <div class="row">
        <label for="cache-size">最大占用 (MB)</label>
        <input id="cache-size" type="number" min="10" max="2000" step="10" />
      </div>
      <button id="clear-cache" class="secondary">清空缓存</button>
    </section>

    <div class="actions">
      <button id="save" class="primary">保存</button>
      <span id="status"></span>
    </div>

    <script type="module" src="./options.ts"></script>
  </body>
</html>
```

- [ ] **Step 2: Create options.css**

```css
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  max-width: 720px;
  margin: 32px auto;
  padding: 0 24px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Microsoft YaHei", sans-serif;
  color: #222;
  line-height: 1.55;
}
h1 { font-size: 22px; margin-bottom: 24px; }
h2 { font-size: 15px; color: #555; margin-bottom: 8px; }
.hint { font-size: 12px; color: #888; margin-bottom: 12px; }
section { padding: 16px 0; border-top: 1px solid #eee; }
section:first-of-type { border-top: 0; }
.row { display: flex; align-items: center; gap: 12px; margin: 8px 0; }
.row label { width: 160px; font-size: 13px; color: #333; }
.row input, .row select {
  flex: 1; padding: 6px 8px; font-size: 13px;
  border: 1px solid #ccc; border-radius: 4px; background: #fff;
}
.row input[type=checkbox] { flex: 0; }
button {
  padding: 8px 16px; border: none; border-radius: 4px;
  font-size: 13px; cursor: pointer;
}
button.primary { background: #1a73e8; color: #fff; }
button.primary:hover { background: #1765c8; }
button.secondary { background: #eee; color: #333; }
button.secondary:hover { background: #ddd; }
.actions { margin-top: 24px; display: flex; align-items: center; gap: 12px; }
#status { font-size: 12px; color: #1a8a3a; }
@media (prefers-color-scheme: dark) {
  body { color: #ddd; background: #202124; }
  h2, .hint, .row label { color: #aaa; }
  .row input, .row select { background: #303134; color: #ddd; border-color: #555; }
  button.secondary { background: #3a3b3e; color: #ddd; }
  section { border-color: #3a3b3e; }
}
```

- [ ] **Step 3: Implement options.ts**

```typescript
import { DEFAULT_SETTINGS, type Settings, type TextProviderId, type ImageProviderId } from '../shared/settings-schema';

const STORAGE_KEY = 'settings';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(STORAGE_KEY);
  return { ...DEFAULT_SETTINGS, ...(r[STORAGE_KEY] ?? {}) };
}

async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: s });
}

function populate(s: Settings) {
  $<HTMLSelectElement>('webpage-provider').value = s.providers.webpage;
  $<HTMLSelectElement>('subtitle-provider').value = s.providers.subtitle;
  $<HTMLSelectElement>('image-provider').value = s.providers.image;
  $<HTMLSelectElement>('fallback-primary').value = s.freeEngineFallback.primary;
  $<HTMLSelectElement>('fallback-secondary').value = s.freeEngineFallback.secondary;
  $<HTMLInputElement>('key-deepseek').value = s.apiKeys.deepseek ?? '';
  $<HTMLInputElement>('key-kimi').value = s.apiKeys.kimi ?? '';
  $<HTMLInputElement>('key-deepseek-vl').value = s.apiKeys['deepseek-vl'] ?? '';
  $<HTMLInputElement>('key-kimi-vision').value = s.apiKeys['kimi-vision'] ?? '';
  $<HTMLSelectElement>('sub-fontsize').value = s.subtitleStyle.fontSize;
  $<HTMLSelectElement>('sub-position').value = s.subtitleStyle.position;
  $<HTMLInputElement>('sub-showoriginal').checked = s.subtitleStyle.showOriginal;
  $<HTMLInputElement>('cache-size').value = String(s.cache.maxSizeMB);
}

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
  };
}

(async () => {
  populate(await loadSettings());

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

- [ ] **Step 4: Build and test end-to-end**

1. `pnpm build`
2. Reload extension
3. Right-click toolbar icon → "Options" — settings page loads
4. Change "网页文字" to "DeepSeek (BYOK)" → enter a real DeepSeek API key in the Key field → Save
5. Go to an English webpage → click toolbar → translate → confirm requests go to DeepSeek (check Network in SW DevTools)
6. Clear key → revert to Bing → verify it switches back

- [ ] **Step 5: Commit**

```bash
git add src/options
git commit -m "feat(options): settings page for providers, keys, subtitle style, cache"
```

---

**Phase 4 acceptance:** Options page works. User can BYOK upgrade to DeepSeek or Kimi. Free engine fallback switches automatically on Bing failure. LLM batch protocol parses tolerantly and falls back to per-item on bad output.

---

## Phase 5: YouTube Subtitle

Goal: on any youtube.com/watch page with English captions, clicking the toolbar icon enables a bilingual overlay that rolls forward as the video plays. Use Spike 2 findings (`spikes/02-youtube-timedtext/FINDINGS.md`) for the exact API paths.

### Task 5.1: Timedtext Fetcher (M4a) — three-strategy extractor

**Files:**
- Create: `src/content/youtube/timedtext-fetcher.ts`
- Create: `tests/unit/timedtext-fetcher.test.ts`
- Create: `tests/fixtures/timedtext-sample.json`

> **前置依赖**：开始本任务前必须先 Read `spikes/02-youtube-timedtext/FINDINGS.md`，确认 `ytInitialPlayerResponse` 字段路径和 timedtext URL 模式。如果 spike 发现路径已变，以 FINDINGS 为准。

- [ ] **Step 1: Create fixture from a real video (or copy from Spike 2 output)**

`tests/fixtures/timedtext-sample.json` — paste a real `?fmt=json3` response captured during Spike 2. Should look roughly like:

```json
{
  "events": [
    { "tStartMs": 1000, "dDurationMs": 2000, "segs": [{ "utf8": "Hello, " }, { "utf8": "world." }] },
    { "tStartMs": 3500, "dDurationMs": 1800, "segs": [{ "utf8": "Welcome to the channel." }] }
  ]
}
```

- [ ] **Step 2: Write failing test**

`tests/unit/timedtext-fetcher.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { parseJson3, fetchTimedtextDirect, type Cue } from '../../src/content/youtube/timedtext-fetcher';
import fixture from '../fixtures/timedtext-sample.json';

beforeEach(() => vi.restoreAllMocks());

describe('parseJson3', () => {
  it('joins segs and converts ms to seconds', () => {
    const cues: Cue[] = parseJson3(fixture);
    expect(cues).toHaveLength(2);
    expect(cues[0].start).toBeCloseTo(1.0);
    expect(cues[0].dur).toBeCloseTo(2.0);
    expect(cues[0].text).toBe('Hello, world.');
    expect(cues[1].text).toBe('Welcome to the channel.');
  });

  it('skips events with no segs', () => {
    const cues = parseJson3({ events: [{ tStartMs: 0, dDurationMs: 100 }, ...fixture.events] });
    expect(cues).toHaveLength(2);
  });
});

describe('fetchTimedtextDirect', () => {
  it('fetches and parses json3 for a videoId', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(fixture), { status: 200 }));
    (globalThis as any).fetch = fetchMock;
    const cues = await fetchTimedtextDirect('VID123');
    expect(cues).toHaveLength(2);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('v=VID123');
    expect(url).toContain('lang=en');
    expect(url).toContain('fmt=json3');
  });

  it('returns null on 404 (no English captions available)', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 404 }));
    expect(await fetchTimedtextDirect('VIDNONE')).toBeNull();
  });
});
```

- [ ] **Step 3: Run test, verify fail**

Run: `pnpm test tests/unit/timedtext-fetcher.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement fetcher**

`src/content/youtube/timedtext-fetcher.ts`:

```typescript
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
export function extractFromPlayerResponse(): { baseUrl: string; languageCode: string } | null {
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
  return { baseUrl: chosen.baseUrl, languageCode: chosen.languageCode };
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

/** Full multi-strategy attempt. Returns null if both static strategies fail.
 * Caller falls back to DOM live-scrape mode (see Task 5.9) when this returns null.
 */
export async function getEnglishCues(videoId: string, signal?: AbortSignal): Promise<Cue[] | null> {
  // Strategy 1: playerResponse → baseUrl
  try {
    const info = extractFromPlayerResponse();
    if (info) {
      const cues = await fetchTimedtextFromBaseUrl(info.baseUrl, signal);
      if (cues.length) return cues;
    }
  } catch (e) { logger.warn('timedtext', 'strategy 1 failed', (e as Error).message); }

  // Strategy 2: direct URL
  try {
    const cues = await fetchTimedtextDirect(videoId, signal);
    if (cues && cues.length) return cues;
  } catch (e) { logger.warn('timedtext', 'strategy 2 failed', (e as Error).message); }

  return null;
}
```

- [ ] **Step 5: Run test, verify pass**

Run: `pnpm test tests/unit/timedtext-fetcher.test.ts`
Expected: PASS (4 passing).

- [ ] **Step 6: Commit**

```bash
git add src/content/youtube/timedtext-fetcher.ts tests/unit/timedtext-fetcher.test.ts tests/fixtures/timedtext-sample.json
git commit -m "feat(youtube): timedtext fetcher with multi-strategy fallback"
```

---

### Task 5.2: Rolling Translator (M4b)

**Files:**
- Create: `src/content/youtube/rolling-translator.ts`
- Create: `tests/unit/rolling-translator.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/rolling-translator.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import { RollingTranslator } from '../../src/content/youtube/rolling-translator';
import type { Cue } from '../../src/content/youtube/timedtext-fetcher';

const cues: Cue[] = [
  { start: 0,  dur: 2, text: 'A' },
  { start: 2,  dur: 2, text: 'B' },
  { start: 4,  dur: 2, text: 'C' },
  { start: 10, dur: 2, text: 'D' },
  { start: 40, dur: 2, text: 'E' },
];

describe('RollingTranslator', () => {
  it('on first tick (t=0), schedules a batch covering 0..30s', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const arg = sendBatch.mock.calls[0][0];
    expect(arg.map((x: any) => x.text)).toEqual(['A', 'B', 'C', 'D']); // E is at 40s, outside window
  });

  it('does not re-translate already-translated cues', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    sendBatch.mockClear();
    await rt.tick(1); // window is 1..31, but A,B,C,D already done
    expect(sendBatch).not.toHaveBeenCalled();
  });

  it('eventually translates E when window slides past 40s', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    sendBatch.mockClear();
    await rt.tick(15); // window 15..45 — picks up E
    expect(sendBatch).toHaveBeenCalled();
    const arg = sendBatch.mock.calls[0][0];
    expect(arg.map((x: any) => x.text)).toEqual(['E']);
  });

  it('chunks into batches of maxBatch size', async () => {
    const many: Cue[] = Array.from({ length: 25 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 60, maxBatch: 20 });
    await rt.tick(0);
    expect(sendBatch).toHaveBeenCalledTimes(2);
    expect(sendBatch.mock.calls[0][0].length).toBe(20);
    expect(sendBatch.mock.calls[1][0].length).toBe(5);
  });

  it('lookup(t) returns the cue active at time t with translation', async () => {
    const sendBatch = vi.fn(async (items) => items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })));
    const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
    await rt.tick(0);
    const cue = rt.lookup(1); // A is active 0..2
    expect(cue?.text).toBe('A');
    expect(cue?.translation).toBe('A-zh');
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/rolling-translator.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`src/content/youtube/rolling-translator.ts`:

```typescript
import type { Cue } from './timedtext-fetcher';
import { logger } from '../../shared/logger';

export interface TranslatedCue extends Cue {
  id: string;
  translation: string;
}

export interface RollingOpts {
  cues: Cue[];
  sendBatch: (items: { id: string; text: string }[]) => Promise<{ id: string; translation: string }[]>;
  lookAheadSec: number;
  maxBatch: number;
  /** Optional: seed already-translated cues (from cache). */
  seed?: TranslatedCue[];
}

export class RollingTranslator {
  private translated = new Map<string, TranslatedCue>(); // id → translated cue
  private pending = new Set<string>();

  constructor(private opts: RollingOpts) {
    if (opts.seed) {
      for (const c of opts.seed) this.translated.set(c.id, c);
    }
  }

  /** Called periodically by the controller with the video's current time. */
  async tick(currentTime: number): Promise<void> {
    const windowEnd = currentTime + this.opts.lookAheadSec;
    const candidates = this.opts.cues
      .map((c, idx) => ({ ...c, id: cueId(idx, c) }))
      .filter((c) => c.start + c.dur >= currentTime && c.start <= windowEnd)
      .filter((c) => !this.translated.has(c.id) && !this.pending.has(c.id));

    if (candidates.length === 0) return;

    for (const c of candidates) this.pending.add(c.id);

    for (let i = 0; i < candidates.length; i += this.opts.maxBatch) {
      const slice = candidates.slice(i, i + this.opts.maxBatch);
      try {
        const result = await this.opts.sendBatch(slice.map((s) => ({ id: s.id, text: s.text })));
        const byId = new Map(result.map((r) => [r.id, r.translation]));
        for (const c of slice) {
          const t = byId.get(c.id);
          if (t !== undefined) {
            this.translated.set(c.id, { ...c, translation: t });
          }
          this.pending.delete(c.id);
        }
      } catch (e) {
        logger.warn('rolling', 'batch failed', (e as Error).message);
        for (const c of slice) this.pending.delete(c.id);
      }
    }
  }

  /** Find the active cue at current time, with translation if available. */
  lookup(currentTime: number): TranslatedCue | undefined {
    for (let idx = 0; idx < this.opts.cues.length; idx++) {
      const c = this.opts.cues[idx];
      if (c.start <= currentTime && currentTime < c.start + c.dur) {
        const id = cueId(idx, c);
        return this.translated.get(id);
      }
    }
    return undefined;
  }

  /** Dump all translated cues — used to persist YouTube cache after watching. */
  exportTranslated(): TranslatedCue[] {
    return [...this.translated.values()].sort((a, b) => a.start - b.start);
  }
}

function cueId(idx: number, c: Cue): string {
  return `cue-${idx}-${Math.round(c.start * 1000)}`;
}
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/rolling-translator.test.ts`
Expected: PASS (5 passing).

- [ ] **Step 5: Commit**

```bash
git add src/content/youtube/rolling-translator.ts tests/unit/rolling-translator.test.ts
git commit -m "feat(youtube): rolling-translator with lookAhead window and batching"
```

---

### Task 5.3: Overlay Renderer (M4c)

**Files:**
- Create: `src/content/youtube/overlay-renderer.ts`
- Modify: `src/content/styles/youtube-overlay.css`

- [ ] **Step 1: Implement overlay**

`src/content/youtube/overlay-renderer.ts`:

```typescript
import type { TranslatedCue } from './rolling-translator';
import type { Settings } from '../../shared/settings-schema';

export class OverlayRenderer {
  private container: HTMLDivElement | null = null;
  private originalEl: HTMLDivElement | null = null;
  private translationEl: HTMLDivElement | null = null;
  private style: Settings['subtitleStyle'];

  constructor(style: Settings['subtitleStyle']) {
    this.style = style;
  }

  mount(videoContainer: HTMLElement): void {
    if (this.container) return;
    this.container = document.createElement('div');
    this.container.className = 'tt-subtitle-overlay';
    this.container.dataset.position = this.style.position;
    this.container.dataset.fontsize = this.style.fontSize;

    this.originalEl = document.createElement('div');
    this.originalEl.className = 'tt-sub-original';
    if (!this.style.showOriginal) this.originalEl.style.display = 'none';

    this.translationEl = document.createElement('div');
    this.translationEl.className = 'tt-sub-translation';

    this.container.appendChild(this.originalEl);
    this.container.appendChild(this.translationEl);
    videoContainer.appendChild(this.container);

    // Move into the fullscreen element when entering fullscreen.
    document.addEventListener('fullscreenchange', this.handleFullscreen);
  }

  private handleFullscreen = () => {
    if (!this.container) return;
    const fsEl = document.fullscreenElement as HTMLElement | null;
    if (fsEl && !fsEl.contains(this.container)) {
      fsEl.appendChild(this.container);
    }
  };

  update(cue: TranslatedCue | undefined): void {
    if (!this.container || !this.originalEl || !this.translationEl) return;
    if (!cue) {
      this.originalEl.textContent = '';
      this.translationEl.textContent = '';
      this.container.style.opacity = '0';
      return;
    }
    this.originalEl.textContent = cue.text;
    this.translationEl.textContent = cue.translation || '…';
    this.container.style.opacity = '1';
  }

  updateStyle(style: Settings['subtitleStyle']): void {
    this.style = style;
    if (this.container) {
      this.container.dataset.position = style.position;
      this.container.dataset.fontsize = style.fontSize;
    }
    if (this.originalEl) this.originalEl.style.display = style.showOriginal ? '' : 'none';
  }

  unmount(): void {
    document.removeEventListener('fullscreenchange', this.handleFullscreen);
    this.container?.remove();
    this.container = null;
    this.originalEl = null;
    this.translationEl = null;
  }
}
```

- [ ] **Step 2: Write overlay CSS**

Replace `src/content/styles/youtube-overlay.css`:

```css
.tt-subtitle-overlay {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  z-index: 60;
  pointer-events: none;
  text-align: center;
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  border-radius: 6px;
  padding: 6px 14px;
  max-width: 90%;
  line-height: 1.4;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
               "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  text-shadow: 0 1px 2px rgba(0,0,0,0.8);
  transition: opacity 0.15s;
  opacity: 0;
}
.tt-subtitle-overlay[data-position="bottom"] { bottom: 60px; }
.tt-subtitle-overlay[data-position="top"]    { top: 60px; }
.tt-subtitle-overlay[data-fontsize="sm"] { font-size: 14px; }
.tt-subtitle-overlay[data-fontsize="md"] { font-size: 18px; }
.tt-subtitle-overlay[data-fontsize="lg"] { font-size: 22px; }
.tt-subtitle-overlay .tt-sub-original    { color: #f5f5f5; font-weight: 400; }
.tt-subtitle-overlay .tt-sub-translation { color: #8ab4f8; font-weight: 500; margin-top: 2px; }
```

- [ ] **Step 3: Commit**

```bash
git add src/content/youtube/overlay-renderer.ts src/content/styles/youtube-overlay.css
git commit -m "feat(youtube): overlay renderer with fullscreen reparenting"
```

---

### Task 5.4: Native CC Killer (M4d)

**Files:**
- Create: `src/content/youtube/native-cc-killer.ts`

- [ ] **Step 1: Implement**

`src/content/youtube/native-cc-killer.ts`:

```typescript
import { logger } from '../../shared/logger';

/** Programmatically toggle YouTube's CC button off if it's currently on. */
export function disableNativeCC(): void {
  const ccButton = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
  if (!ccButton) {
    logger.warn('cc-killer', 'CC button not found');
    return;
  }
  // aria-pressed="true" means CC is currently ON.
  if (ccButton.getAttribute('aria-pressed') === 'true') {
    ccButton.click();
    logger.info('cc-killer', 'disabled native CC');
  }
}
```

- [ ] **Step 2: Commit**

```bash
git add src/content/youtube/native-cc-killer.ts
git commit -m "feat(youtube): toggle off YouTube native CC to avoid conflict"
```

---

### Task 5.5: YouTube cache bridge — feature-local message handlers

Goal: instead of editing the core `translation-handlers.ts` to add YouTube cache messages, register YouTube-specific message handlers from a YouTube-owned file. Phase 2 code stays untouched.

**Files:**
- Create: `src/background/handlers/youtube-cache-handler.ts`
- Modify: `src/background/index.ts`
- Create: `tests/unit/youtube-cache-handler.test.ts`

- [ ] **Step 1: Write failing test**

`tests/unit/youtube-cache-handler.test.ts`:

```typescript
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { registerYouTubeCacheHandlers } from '../../src/background/handlers/youtube-cache-handler';
import { MessageBus } from '../../src/background/message-bus';
import { CacheManager } from '../../src/background/cache-manager';

beforeEach(async () => {
  (globalThis as any).chrome = {
    storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}) }, onChanged: { addListener: () => {} } },
  };
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase('TranslationCache');
    r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
  });
});

describe('registerYouTubeCacheHandlers', () => {
  it('round-trips put-youtube-cache then get-youtube-cache', async () => {
    const bus = new MessageBus();
    const cache = new CacheManager({ maxSizeMB: 10 });
    registerYouTubeCacheHandlers(bus, cache);

    await bus.dispatch({
      kind: 'put-youtube-cache',
      videoId: 'vid42',
      providerId: 'bing',
      cues: [{ start: 1, dur: 2, original: 'Hi', translation: '嗨' }],
    });
    const resp = await bus.dispatch({ kind: 'get-youtube-cache', videoId: 'vid42' });
    expect((resp as any).entry?.cues?.[0].translation).toBe('嗨');
  });

  it('get-youtube-cache returns null entry when nothing cached', async () => {
    const bus = new MessageBus();
    const cache = new CacheManager({ maxSizeMB: 10 });
    registerYouTubeCacheHandlers(bus, cache);
    const resp = await bus.dispatch({ kind: 'get-youtube-cache', videoId: 'nonexistent' });
    expect((resp as any).entry).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/youtube-cache-handler.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement YouTube cache handler**

`src/background/handlers/youtube-cache-handler.ts`:

```typescript
import type { MessageBus } from '../message-bus';
import type { CacheManager, YouTubeCue } from '../cache-manager';

export function registerYouTubeCacheHandlers(bus: MessageBus, cache: CacheManager): void {
  bus.register('get-youtube-cache', async (msg: { videoId: string }) => {
    const entry = await cache.getYouTube(msg.videoId);
    return { ok: true, kind: 'youtube-cache', entry };
  });

  bus.register('put-youtube-cache', async (msg: { videoId: string; providerId: string; cues: YouTubeCue[] }) => {
    await cache.putYouTube(msg.videoId, { cues: msg.cues, providerId: msg.providerId });
    return { ok: true, kind: 'youtube-cache-put' };
  });
}
```

- [ ] **Step 4: Register from SW entry**

In `src/background/index.ts`, after `registerTranslationHandlers(bus, router);`, add:

```typescript
import { registerYouTubeCacheHandlers } from './handlers/youtube-cache-handler';
registerYouTubeCacheHandlers(bus, cache);
```

This is the only line in core touched by Phase 5. Everything else lives in the YouTube folder.

- [ ] **Step 5: Run tests, verify pass**

Run: `pnpm test tests/unit/youtube-cache-handler.test.ts`
Expected: PASS (2 passing).

- [ ] **Step 6: Commit**

```bash
git add src/background/handlers/youtube-cache-handler.ts src/background/index.ts tests/unit/youtube-cache-handler.test.ts
git commit -m "feat(youtube): cache bridge handlers registered via message bus"
```

---

### Task 5.6: YouTube state machine — controller

Split from the original Task 5.5 monolith. This file owns: state (`idle` / `active`), the public entry points `startTranslation` / `stopTranslation`, and bus-message reception. No I/O details, no tick loops — those live in 5.7 and 5.8.

**Files:**
- Modify: `src/content/youtube/controller.ts`

> **前置依赖**：实现前请 Read `spikes/02-youtube-timedtext/FINDINGS.md` 确认 timedtext 当前可用路径。

- [ ] **Step 1: Replace controller stub**

```typescript
import { getEnglishCues, type Cue } from './timedtext-fetcher';
import { RollingTranslator, type TranslatedCue } from './rolling-translator';
import { OverlayRenderer } from './overlay-renderer';
import { disableNativeCC } from './native-cc-killer';
import { startPlaybackLoop, stopPlaybackLoop } from './playback-monitor';
import { getCachedCues, persistCues } from './cache-bridge';
import { DEFAULT_SETTINGS, type Settings } from '../../shared/settings-schema';
import { logger } from '../../shared/logger';
import type { TranslateRequest, TranslateTextResponse, TranslateErrorResponse } from '../../shared/messages';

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

  // 2. Fetch fresh if no cache.
  if (!cues) cues = await getEnglishCues(videoId);
  if (!cues || cues.length === 0) {
    showToast('此视频无英文字幕轨道。');
    return;
  }

  const video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
  const container = videoContainer();
  if (!video || !container) { logger.warn('yt', 'video or container missing'); return; }

  disableNativeCC();
  const renderer = new OverlayRenderer(settings.subtitleStyle);
  renderer.mount(container);

  const translator = new RollingTranslator({
    cues, seed, lookAheadSec: 30, maxBatch: 20,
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
  if (state === 'idle' || !session) return;
  await persistCues(session.videoId, session.translator, session.settings.providers.subtitle);
  stopPlaybackLoop();
  session.renderer.unmount();
  session = null;
  state = 'idle';
}

// SPA navigation between videos: reset.
let lastVideoId = videoIdFromUrl();
new MutationObserver(() => {
  const v = videoIdFromUrl();
  if (v !== lastVideoId) { lastVideoId = v; stopTranslation().catch(() => {}); }
}).observe(document.body, { childList: true, subtree: true });

// Bus messages.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.kind === 'toggle-translate-page') {
    (state === 'active' ? stopTranslation() : startTranslation())
      .then(() => sendResponse({ ok: true, state }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  return undefined;
});

// Live style update from Options page.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings || !session) return;
  loadSettings().then(() => session?.renderer.updateStyle(settings.subtitleStyle));
});

logger.info('yt', 'controller loaded');
```

This file is now ~110 lines, well under the 150-line budget.

- [ ] **Step 2: Commit**

```bash
git add src/content/youtube/controller.ts
git commit -m "feat(youtube): controller state machine split from monolith"
```

---

### Task 5.7: Playback monitor — tick loop and video element wiring

Extracted from the original Task 5.5 controller. Owns the `setInterval` tick loop, the `timeupdate` listener, and persistence cadence. The controller passes it a `SessionContext`; the monitor calls back into `translator.tick()` and `renderer.update()`.

**Files:**
- Create: `src/content/youtube/playback-monitor.ts`

- [ ] **Step 1: Implement playback monitor**

```typescript
import { logger } from '../../shared/logger';
import { persistCues } from './cache-bridge';
import type { RollingTranslator } from './rolling-translator';
import type { OverlayRenderer } from './overlay-renderer';
import type { Settings } from '../../shared/settings-schema';

interface Session {
  videoId: string;
  video: HTMLVideoElement;
  renderer: OverlayRenderer;
  translator: RollingTranslator;
  settings: Settings;
}

let tickInterval: number | null = null;
let onTimeUpdate: (() => void) | null = null;
let attachedVideo: HTMLVideoElement | null = null;
let persistCounter = 0;

export function startPlaybackLoop(s: Session): void {
  // Render-on-timeupdate (fires frequently, cheap).
  onTimeUpdate = () => s.renderer.update(s.translator.lookup(s.video.currentTime));
  s.video.addEventListener('timeupdate', onTimeUpdate);
  attachedVideo = s.video;

  // Translation work loop (fixed 1Hz, independent of video frame rate).
  tickInterval = window.setInterval(async () => {
    try { await s.translator.tick(s.video.currentTime); }
    catch (e) { logger.warn('yt-monitor', 'tick failed', e); }

    // Persist every ~10 ticks (10s) to avoid pounding the bus.
    persistCounter++;
    if (persistCounter >= 10) {
      persistCounter = 0;
      persistCues(s.videoId, s.translator, s.settings.providers.subtitle).catch(() => {});
    }
  }, 1000);
}

export function stopPlaybackLoop(): void {
  if (tickInterval) { clearInterval(tickInterval); tickInterval = null; }
  if (attachedVideo && onTimeUpdate) {
    attachedVideo.removeEventListener('timeupdate', onTimeUpdate);
    onTimeUpdate = null;
    attachedVideo = null;
  }
  persistCounter = 0;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/content/youtube/playback-monitor.ts
git commit -m "feat(youtube): playback monitor split from controller"
```

---

### Task 5.8: Cache bridge — talks to background for YouTube cache

Extracted I/O concern. Pure messaging wrapper; mocking-friendly.

**Files:**
- Create: `src/content/youtube/cache-bridge.ts`

- [ ] **Step 1: Implement**

```typescript
import { logger } from '../../shared/logger';
import type { RollingTranslator } from './rolling-translator';

export async function getCachedCues(videoId: string): Promise<{
  cues: Array<{ start: number; dur: number; original: string; translation: string }>;
} | null> {
  try {
    const resp = await chrome.runtime.sendMessage({ kind: 'get-youtube-cache', videoId });
    return resp?.entry ?? null;
  } catch (e) { logger.debug('yt-cache', 'get failed', e); return null; }
}

export async function persistCues(videoId: string, translator: RollingTranslator, providerId: string): Promise<void> {
  const cues = translator.exportTranslated().map((c) => ({
    start: c.start, dur: c.dur, original: c.text, translation: c.translation,
  }));
  if (cues.length === 0) return;
  try {
    await chrome.runtime.sendMessage({ kind: 'put-youtube-cache', videoId, providerId, cues });
  } catch (e) { logger.debug('yt-cache', 'persist failed', e); }
}
```

- [ ] **Step 2: Manual rebuild and end-to-end test**

1. `pnpm build` → reload extension
2. Open a YouTube video with English captions
3. Click toolbar icon → bilingual overlay appears within ~2s
4. Drag progress bar forward 30s → backfill within a few seconds
5. Refresh page → click translate → instant load from cache (no network in DevTools Network tab)
6. Change subtitle font size in Options → reflects immediately on the overlay
7. Click toolbar again → overlay disappears

- [ ] **Step 3: Commit**

```bash
git add src/content/youtube/cache-bridge.ts
git commit -m "feat(youtube): cache bridge split from controller"
```

---


---

### Task 5.9: Strategy 3 fallback — DOM live-scrape mode

Goal: when both static timedtext strategies fail (auth-required video, region-restricted, future API change), fall back to scraping YouTube's own rendered subtitle DOM in real time. Produces translations on-the-fly per displayed cue, without a static cue array.

**Files:**
- Create: `src/content/youtube/dom-scrape-mode.ts`
- Modify: `src/content/youtube/controller.ts`

- [ ] **Step 1: Implement live DOM scrape mode**

`src/content/youtube/dom-scrape-mode.ts`:

```typescript
import { OverlayRenderer } from './overlay-renderer';
import type { Settings } from '../../shared/settings-schema';
import { logger } from '../../shared/logger';
import type { TranslateRequest, TranslateTextResponse, TranslateErrorResponse } from '../../shared/messages';

/** Watch YouTube's own caption segments, send each new line to background for translation,
 *  then render via OverlayRenderer. Fallback when timedtext fetch fails entirely.
 */
export class DomScrapeMode {
  private observer: MutationObserver | null = null;
  private renderer: OverlayRenderer;
  private translationCache = new Map<string, string>(); // englishText → translation
  private inFlight = new Set<string>();
  private lastShownText = '';

  constructor(private settings: Settings, private videoId: string) {
    this.renderer = new OverlayRenderer(settings.subtitleStyle);
  }

  mount(videoContainer: HTMLElement): void {
    this.renderer.mount(videoContainer);
    const target = document.querySelector('#movie_player') ?? document.body;
    this.observer = new MutationObserver(() => this.tick());
    this.observer.observe(target, { childList: true, subtree: true, characterData: true });
    this.tick();
  }

  unmount(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.renderer.unmount();
  }

  updateStyle(style: Settings['subtitleStyle']): void {
    this.renderer.updateStyle(style);
  }

  private tick(): void {
    const segs = document.querySelectorAll<HTMLElement>('.ytp-caption-segment');
    const text = Array.from(segs).map((s) => s.textContent ?? '').join(' ').trim();
    if (!text || text === this.lastShownText) return;
    this.lastShownText = text;

    const cached = this.translationCache.get(text);
    if (cached) {
      this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: cached });
      return;
    }

    // Show original immediately + loading placeholder for translation.
    this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation: '…' });
    this.requestTranslation(text);
  }

  private async requestTranslation(text: string): Promise<void> {
    if (this.inFlight.has(text)) return;
    this.inFlight.add(text);
    try {
      const req: TranslateRequest = {
        kind: 'translate-text-batch',
        contentType: 'subtitle',
        requestId: `yt-live-${Date.now()}`,
        items: [{ id: 'live', text }],
        videoId: this.videoId,
      };
      const resp = (await chrome.runtime.sendMessage(req)) as TranslateTextResponse | TranslateErrorResponse;
      if (!resp.ok) { logger.warn('yt-live', resp.error); return; }
      const translation = resp.results[0]?.translation ?? '';
      this.translationCache.set(text, translation);
      // Only update if the user hasn't moved on to a new line.
      if (this.lastShownText === text) {
        this.renderer.update({ id: 'live', start: 0, dur: 0, text, translation });
      }
    } finally {
      this.inFlight.delete(text);
    }
  }
}
```

- [ ] **Step 2: Wire fallback into controller**

In `src/content/youtube/controller.ts`, modify `startTranslation` to invoke live mode when both cache lookup and static fetch yield no cues. Locate the existing fallback block:

```typescript
  // 2. Fetch fresh if no cache.
  if (!cues) cues = await getEnglishCues(videoId);
  if (!cues || cues.length === 0) {
    showToast('此视频无英文字幕轨道。');
    return;
  }
```

Replace with:

```typescript
  // 2. Fetch fresh if no cache (Strategy 1 + 2).
  if (!cues) cues = await getEnglishCues(videoId);

  // 3. If still no cues, try Strategy 3 (DOM live-scrape) before giving up.
  if (!cues || cues.length === 0) {
    const container = videoContainer();
    if (!container) { showToast('此视频无英文字幕轨道。'); return; }
    const ccBtn = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
    if (ccBtn?.getAttribute('aria-pressed') !== 'true') ccBtn?.click();
    liveMode = new DomScrapeMode(settings, videoId);
    liveMode.mount(container);
    state = 'active';
    showToast('正在使用 YouTube 字幕实时翻译（兜底模式）。');
    return;
  }
```

Add at module top:

```typescript
import { DomScrapeMode } from './dom-scrape-mode';
let liveMode: DomScrapeMode | null = null;
```

Update `stopTranslation` to also unmount `liveMode` (insert before `state = 'idle'`):

```typescript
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
```

Update the `chrome.storage.onChanged` listener to also propagate style to `liveMode`:

```typescript
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  loadSettings().then(() => {
    session?.renderer.updateStyle(settings.subtitleStyle);
    liveMode?.updateStyle(settings.subtitleStyle);
  });
});
```

- [ ] **Step 3: Manual verify**

Find a video where static timedtext fails (e.g., a region-restricted video, or temporarily break `getEnglishCues` by editing it to `return null`). Confirm the live mode kicks in: original text appears immediately (from YT's own CC), translation appears within ~1-2s.

- [ ] **Step 4: Commit**

```bash
git add src/content/youtube/dom-scrape-mode.ts src/content/youtube/controller.ts
git commit -m "feat(youtube): DOM live-scrape fallback when static timedtext fails"
```

---

**Phase 5 acceptance:** YouTube videos with English captions get bilingual overlays. Translation rolls forward as you watch. Cache makes second viewing instant. Style edits in Options reflect live. Live-scrape fallback engages when static timedtext fetch fails.

---

## Phase 6: Image Translation (VLM)

Goal: right-click any image → "翻译此图" → VLM identifies and translates text → bubble overlay on the image.

### Task 6.1: VLM provider (DeepSeek-VL + Kimi-Vision)

**Files:**
- Create: `src/background/providers/openai-compatible-vlm.ts`
- Create: `src/background/providers/deepseek-vl.ts`
- Create: `src/background/providers/kimi-vision.ts`
- Create: `tests/unit/openai-compatible-vlm.test.ts`

DeepSeek-VL and Kimi Vision both use OpenAI-style chat with `image_url` content parts. Same base class pattern as text LLMs.

> **⚠️ 模型名验证（必做）**：开始本任务前先用 `curl` 列出每家当前可用的视觉模型，**不要盲用 plan 里的 model 字符串**——这些 ID 一年改 1-2 次：
>
> ```bash
> # DeepSeek
> curl -s https://api.deepseek.com/v1/models -H "Authorization: Bearer $DEEPSEEK_KEY" | jq '.data[] | select(.id|test("vl|vision";"i")) | .id'
> # Kimi (Moonshot)
> curl -s https://api.moonshot.cn/v1/models -H "Authorization: Bearer $KIMI_KEY" | jq '.data[] | select(.id|test("vision";"i")) | .id'
> ```
>
> 把返回的 model id 写入下面 `deepseek-vl.ts` 和 `kimi-vision.ts` 的 `model:` 字段，并把验证结果（具体型号 + 当时定价）追加到 `spikes/01-free-endpoints/FINDINGS.md` 末尾"VLM 验证"小节存档。

- [ ] **Step 1: Write failing test**

`tests/unit/openai-compatible-vlm.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { OpenAICompatibleVLM } from '../../src/background/providers/openai-compatible-vlm';

beforeEach(() => vi.restoreAllMocks());

describe('OpenAICompatibleVLM', () => {
  it('sends image_url content part and parses translation from response', async () => {
    const fetchMock = vi.fn(async (_url, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      const content = body.messages[0].content;
      expect(Array.isArray(content)).toBe(true);
      expect(content.find((c: any) => c.type === 'image_url')).toBeDefined();
      expect(content.find((c: any) => c.type === 'text').text).toMatch(/识别|translate/i);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '识别结果：你好世界' } }] }),
        { status: 200 },
      );
    });
    (globalThis as any).fetch = fetchMock;
    const vlm = new OpenAICompatibleVLM({
      id: 'deepseek-vl', baseUrl: 'https://api.deepseek.com', model: 'deepseek-vl', apiKey: 'sk-test',
    });
    const out = await vlm.translateImage!('data:image/png;base64,iVBORw0KGgo=', 'zh-CN');
    expect(out).toContain('你好世界');
  });

  it('throws on no API key', async () => {
    const vlm = new OpenAICompatibleVLM({
      id: 'deepseek-vl', baseUrl: 'https://api.deepseek.com', model: 'deepseek-vl', apiKey: '',
    });
    await expect(vlm.translateImage!('data:image/png;base64,iVBORw0KGgo=', 'zh-CN')).rejects.toThrow(/api key/i);
  });

  it('throws on HTTP error', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('forbidden', { status: 403 }));
    const vlm = new OpenAICompatibleVLM({
      id: 'deepseek-vl', baseUrl: 'https://api.deepseek.com', model: 'deepseek-vl', apiKey: 'sk-test',
    });
    await expect(vlm.translateImage!('data:image/png;base64,iVBORw0KGgo=', 'zh-CN')).rejects.toThrow(/HTTP 403/);
  });
});
```

- [ ] **Step 2: Run test, verify fail**

Run: `pnpm test tests/unit/openai-compatible-vlm.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement base VLM**

`src/background/providers/openai-compatible-vlm.ts`:

```typescript
import type { TranslationProvider, TargetLang } from './types';

export interface OpenAICompatibleVLMConfig {
  id: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const PROMPT = `请识别图片中的所有英文文字，并翻译成简体中文。
- 如果图片没有可识别的英文文字，回复："图片中未检测到英文文字"
- 否则按以下格式输出：

【原文】
<识别到的英文，保留换行和层次>

【译文】
<简体中文翻译，与原文对应>`;

export class OpenAICompatibleVLM implements TranslationProvider {
  id: string;
  supports = ['image'] as const;

  constructor(private cfg: OpenAICompatibleVLMConfig) {
    this.id = cfg.id;
  }

  // Text translation is unsupported on VLM-only entries; router enforces.
  async translateText(): Promise<string[]> {
    throw new Error(`${this.cfg.id}: text translation not supported`);
  }

  async translateImage(dataUrl: string, _targetLang: TargetLang, signal?: AbortSignal): Promise<string> {
    if (!this.cfg.apiKey) throw new Error(`${this.cfg.id}: API key not configured`);

    const url = `${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 1024,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${this.cfg.id} HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json() as { choices: Array<{ message: { content: string } }> };
    const content = data?.choices?.[0]?.message?.content?.trim() ?? '';
    if (!content) throw new Error(`${this.cfg.id}: empty response`);
    return content;
  }
}
```

- [ ] **Step 4: Implement provider wrappers**

`src/background/providers/deepseek-vl.ts`:

```typescript
import { OpenAICompatibleVLM } from './openai-compatible-vlm';

export class DeepSeekVLProvider extends OpenAICompatibleVLM {
  constructor(apiKey: string) {
    super({
      id: 'deepseek-vl',
      baseUrl: 'https://api.deepseek.com',
      // VERIFY MODEL NAME via curl /v1/models before shipping; deepseek-vl was
      // the original name but newer revisions exist (e.g. deepseek-vl2).
      model: 'deepseek-vl',
      apiKey,
    });
  }
}
```

`src/background/providers/kimi-vision.ts`:

```typescript
import { OpenAICompatibleVLM } from './openai-compatible-vlm';

export class KimiVisionProvider extends OpenAICompatibleVLM {
  constructor(apiKey: string) {
    super({
      id: 'kimi-vision',
      baseUrl: 'https://api.moonshot.cn/v1',
      // VERIFY MODEL NAME via curl /v1/models before shipping; Moonshot has
      // renamed/replaced their vision model several times.
      model: 'moonshot-v1-8k-vision-preview',
      apiKey,
    });
  }
}
```

- [ ] **Step 5: Register VLM providers in SW**

Update `reregisterProviders` in `src/background/index.ts`:

```typescript
import { DeepSeekVLProvider } from './providers/deepseek-vl';
import { KimiVisionProvider } from './providers/kimi-vision';

// Inside reregisterProviders(), after Kimi:
if (s.apiKeys['deepseek-vl']) registry.register(new DeepSeekVLProvider(s.apiKeys['deepseek-vl']));
if (s.apiKeys['kimi-vision']) registry.register(new KimiVisionProvider(s.apiKeys['kimi-vision']));
```

Extend the `settings.subscribe` change detection to include VLM keys:

```typescript
settings.subscribe((next, prev) => {
  const keysChanged =
    next.apiKeys.deepseek !== prev.apiKeys.deepseek ||
    next.apiKeys.kimi !== prev.apiKeys.kimi ||
    next.apiKeys['deepseek-vl'] !== prev.apiKeys['deepseek-vl'] ||
    next.apiKeys['kimi-vision'] !== prev.apiKeys['kimi-vision'];
  if (keysChanged) {
    reregisterProviders().catch((e) => logger.error('sw', 'reregister failed', e));
  }
});
```

- [ ] **Step 6: Run tests, verify pass**

Run: `pnpm test tests/unit/openai-compatible-vlm.test.ts`
Expected: PASS (3 passing).

- [ ] **Step 7: Commit**

```bash
git add src/background/providers tests/unit/openai-compatible-vlm.test.ts src/background/index.ts
git commit -m "feat(providers): DeepSeek-VL and Kimi-Vision multimodal providers"
```

---

### Task 6.2: Image router throttle (global concurrency = 2)

**Files:**
- Modify: `src/background/translation-router.ts`
- Modify: `tests/unit/translation-router.test.ts`

- [ ] **Step 1: Add failing test for throttle**

Append to `tests/unit/translation-router.test.ts`:

```typescript
import { ProviderRegistry as _PR } from '../../src/background/providers/registry';

describe('TranslationRouter.translateImage throttle', () => {
  it('limits concurrent VLM calls to 2', async () => {
    mockChrome();
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve(); r.onerror = () => resolve(); r.onblocked = () => resolve();
    });

    let active = 0;
    let peak = 0;
    const registry = new _PR();
    registry.register({
      id: 'deepseek-vl',
      supports: ['image'],
      translateText: async () => { throw new Error('not supported'); },
      translateImage: async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 50));
        active--;
        return 'ok';
      },
    });
    // Override default settings so providers.image is deepseek-vl
    const store = new SettingsStore();
    await store.update({ providers: { webpage: 'bing', subtitle: 'bing', image: 'deepseek-vl' } } as any);

    const router = new TranslationRouter({
      registry, cache: new CacheManager({ maxSizeMB: 10 }), settings: store,
    });

    await Promise.all(Array.from({ length: 5 }, (_, i) =>
      router.translateImage({ dataUrl: `data:img${i}`, imageBytesHashHint: `h${i}` }),
    ));
    expect(peak).toBeLessThanOrEqual(2);
  });
});
```

- [ ] **Step 2: Run test, expect fail (no throttle yet)**

Run: `pnpm test tests/unit/translation-router.test.ts -t "throttle"`
Expected: FAIL — `peak` will be 5.

- [ ] **Step 3: Implement throttle in router**

In `src/background/translation-router.ts`, add a simple semaphore:

```typescript
// Add at module top:
const MAX_IMAGE_CONCURRENCY = 2;

// Add as private fields on the class:
  private imageActive = 0;
  private imageQueue: Array<() => void> = [];

  private async acquireImageSlot(): Promise<void> {
    if (this.imageActive < MAX_IMAGE_CONCURRENCY) {
      this.imageActive++;
      return;
    }
    await new Promise<void>((resolve) => this.imageQueue.push(resolve));
    this.imageActive++;
  }

  private releaseImageSlot(): void {
    this.imageActive--;
    const next = this.imageQueue.shift();
    if (next) next();
  }
```

Wrap the body of `translateImage`:

```typescript
  async translateImage(req: ImageRequest): Promise<ImageResponse> {
    await this.acquireImageSlot();
    try {
      // ... existing body unchanged ...
    } finally {
      this.releaseImageSlot();
    }
  }
```

- [ ] **Step 4: Run test, verify pass**

Run: `pnpm test tests/unit/translation-router.test.ts`
Expected: PASS (all tests).

- [ ] **Step 5: Commit**

```bash
git add src/background/translation-router.ts tests/unit/translation-router.test.ts
git commit -m "feat(router): global concurrency limit of 2 for image translations"
```

---

### Task 6.3: Image translator content module (M5)

**Files:**
- Create: `src/content/image-translator.ts`
- Modify: `src/content/index.ts`

- [ ] **Step 1: Implement image translator**

`src/content/image-translator.ts`:

```typescript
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
    bubble.setContent(resp.translation, { loading: false });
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
```

- [ ] **Step 2: Wire image translator into content entry**

In `src/content/index.ts`, add listener for image-translate triggers (sent from background after context menu click):

```typescript
import { translateImage } from './image-translator';

// Add to the existing chrome.runtime.onMessage.addListener:
//   if (msg?.kind === 'context-menu-translate-image') {
//     translateImage(msg.srcUrl).then(() => sendResponse({ ok: true }));
//     return true;
//   }
```

The full updated listener block:

```typescript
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
```

- [ ] **Step 3: Commit**

```bash
git add src/content/image-translator.ts src/content/index.ts
git commit -m "feat(content): image translator with bubble overlay and dual-fetch fallback"
```

---

### Task 6.4: Background context menu + image fetch handler (feature-local)

Like Task 5.5 for YouTube, the image-fetch fallback handler lives in a Phase-6-owned file. Core (Phase 2) is not edited.

**Files:**
- Create: `src/background/context-menus.ts`
- Create: `src/background/handlers/image-fetch-handler.ts`
- Modify: `src/background/index.ts`
- Create: `tests/unit/image-fetch-handler.test.ts`

- [ ] **Step 1: Implement context menu setup**

`src/background/context-menus.ts`:

```typescript
import { logger } from '../shared/logger';

export function registerContextMenus(): void {
  // chrome.contextMenus.create can throw on duplicate id; wrap to ignore.
  try {
    chrome.contextMenus.create({
      id: 'tt-translate-image',
      title: '翻译此图',
      contexts: ['image'],
    });
  } catch (e) { logger.debug('menu', 'create threw (likely already exists)', e); }

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== 'tt-translate-image' || !tab?.id || !info.srcUrl) return;
    chrome.tabs.sendMessage(tab.id, { kind: 'context-menu-translate-image', srcUrl: info.srcUrl })
      .catch((e) => logger.warn('menu', 'sendMessage to content failed', e));
  });
}
```

- [ ] **Step 2: Register on install/startup**

In `src/background/index.ts`, add near the top after the other imports:

```typescript
import { registerContextMenus } from './context-menus';
```

And after the initial `reregisterProviders()` call:

```typescript
chrome.runtime.onInstalled.addListener(registerContextMenus);
chrome.runtime.onStartup.addListener(registerContextMenus);
// Also call once at SW boot in case neither fires (e.g., dev reload).
registerContextMenus();
```

- [ ] **Step 3: Write failing test for image-fetch handler**

`tests/unit/image-fetch-handler.test.ts`:

```typescript
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registerImageFetchHandler } from '../../src/background/handlers/image-fetch-handler';
import { MessageBus } from '../../src/background/message-bus';

beforeEach(() => vi.restoreAllMocks());

describe('registerImageFetchHandler', () => {
  it('fetches image bytes and returns data URL', async () => {
    const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    (globalThis as any).fetch = vi.fn(async () => new Response(blob, { status: 200 }));
    const bus = new MessageBus();
    registerImageFetchHandler(bus);
    const resp = await bus.dispatch({ kind: 'fetch-image-bytes', srcUrl: 'https://x.test/a.png' });
    expect((resp as any).ok).toBe(true);
    expect((resp as any).dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('returns error response on HTTP failure', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 403 }));
    const bus = new MessageBus();
    registerImageFetchHandler(bus);
    const resp = await bus.dispatch({ kind: 'fetch-image-bytes', srcUrl: 'https://x.test/a.png' });
    expect((resp as any).ok).toBe(false);
    expect((resp as any).error).toMatch(/403/);
  });
});
```

- [ ] **Step 4: Implement handler**

`src/background/handlers/image-fetch-handler.ts`:

```typescript
import type { MessageBus } from '../message-bus';

export function registerImageFetchHandler(bus: MessageBus): void {
  bus.register('fetch-image-bytes', async (msg: { srcUrl: string }) => {
    try {
      const res = await fetch(msg.srcUrl);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const blob = await res.blob();
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      return { ok: true, dataUrl };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
}
```

- [ ] **Step 5: Register from SW entry**

In `src/background/index.ts`, after `registerYouTubeCacheHandlers(bus, cache);`, add:

```typescript
import { registerImageFetchHandler } from './handlers/image-fetch-handler';
registerImageFetchHandler(bus);
```

This is the only core line touched by Phase 6.

- [ ] **Step 6: Run tests, verify pass**

Run: `pnpm test tests/unit/image-fetch-handler.test.ts`
Expected: PASS (2 passing).

- [ ] **Step 7: Manual end-to-end test**

1. `pnpm build` → reload extension
2. Configure DeepSeek-VL API key in Options
3. Open a webpage with English text in an image (e.g., a meme, a sign in a photo, an infographic)
4. Right-click the image → "翻译此图"
5. Within 5-10 seconds, a bubble should appear in the image's top-right with the translation
6. Click 📋 → translation copies to clipboard
7. Click × → bubble closes
8. Right-click same image again → instant result from cache
9. Try a CORS-protected image (e.g., a Twitter image) → confirm fallback to background fetch works

- [ ] **Step 8: Commit**

```bash
git add src/background/context-menus.ts src/background/handlers/image-fetch-handler.ts src/background/index.ts tests/unit/image-fetch-handler.test.ts
git commit -m "feat(image): context menu and image-bytes fetch handler via message bus"
```

---

**Phase 6 acceptance:** Right-click any image → translate via VLM → bubble overlay. Cached on bytes hash. Concurrency limited to 2 across all tabs.

---

## Phase 7: Polish, README, Acceptance

Goal: make the extension presentable, ship-ready, and verified against spec.

### Task 7.1: Real icons

**Files:**
- Modify: `public/icons/16.png`, `48.png`, `128.png`

- [ ] **Step 1: Replace placeholder icons**

Design or source a simple icon (a translation-related glyph: "译" character, or A→中 motif). Tools: Figma, Inkscape, or download from icons8.com / flaticon.com (free with attribution). Export at 16×16, 48×48, 128×128.

- [ ] **Step 2: Verify in Chrome**

Reload extension. Confirm icons render at all three sizes (toolbar, extension page, store mock).

- [ ] **Step 3: Commit**

```bash
git add public/icons
git commit -m "chore: replace placeholder icons with final design"
```

---

### Task 7.2: Comprehensive README

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Replace README with full version**

```markdown
# Translation Tool

A Chrome (Manifest V3) extension that translates English → 简体中文 for:
- **Webpage text** — bilingual side-by-side on click
- **YouTube subtitles** — bilingual overlay synced with video, with caching
- **Images** — right-click → "翻译此图" → VLM identifies and translates text

Built for personal use, no telemetry, all data stays local.

## Features

- **Free out of the box** — Bing translate (with Google fallback) needs no API key
- **BYOK upgrades** — drop in DeepSeek / Kimi keys for higher quality on text and subtitles
- **Multimodal image translation** — DeepSeek-VL or Kimi Vision; one API call does both OCR and translation
- **IndexedDB cache** — 200 MB LRU, second viewing is instant and free
- **Privacy-respecting** — keys stored in chrome.storage.local; no sync to any server

## Install (Development)

```bash
pnpm install
pnpm dev        # builds to dist/ with hot reload
```

1. Open `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked" → select the `dist/` folder

## Configure

Right-click the extension icon → "Options". Configure:
- Provider per content type (webpage / subtitle / image)
- API keys for DeepSeek, Kimi, DeepSeek-VL, Kimi Vision
- Free-engine fallback order (Bing ↔ Google)
- YouTube subtitle style (font size, position, original visibility)
- Cache limit (MB)

For images, a VLM key is required (no free fallback).

## Usage

- **Webpage** — click toolbar icon or press `Alt+A`. Click again to revert.
- **YouTube** — open any video with English captions, click toolbar icon. The overlay rolls forward as you watch.
- **Image** — right-click any image → "翻译此图". A bubble appears in the image's top-right with the result.

## Architecture

Pure Chrome extension. Service Worker hosts the translation router, cache, and API calls. Content scripts handle DOM, YouTube, and image interactions.

See [docs/superpowers/specs/2026-05-19-translation-tool-design.md](docs/superpowers/specs/2026-05-19-translation-tool-design.md) for the full design, and [docs/superpowers/plans/2026-05-19-translation-tool.md](docs/superpowers/plans/2026-05-19-translation-tool.md) for the implementation plan.

## Privacy

- API keys: stored in `chrome.storage.local`, never synced
- Translated content: sent only to the provider you configured
- No analytics, no telemetry, no remote servers operated by this project
- Cache: stored in IndexedDB on your machine; cleared with the extension

## Development

```bash
pnpm test           # vitest unit tests
pnpm typecheck      # TypeScript type check
pnpm lint           # ESLint
pnpm build          # production build → dist/
```

## Project Structure

```
src/
├── background/     # Service Worker (router, cache, settings, providers)
├── content/        # Content scripts (DOM scanner, YouTube controller, image translator)
├── popup/          # Toolbar popup
├── options/        # Options page
└── shared/         # Cross-layer types and utilities
spikes/             # Throwaway investigations from Phase 1
tests/              # Unit tests (vitest)
docs/superpowers/   # Spec and plan documents
```

## Known Limitations

- Free Bing/Google endpoints are unofficial — may break if providers change them. Mitigation: fallback to BYOK LLM.
- Shadow-DOM-heavy SPAs (Reddit new, Twitter) may have partial coverage.
- YouTube videos without English captions get a "no captions" toast (we don't do ASR).
- PDF translation, manga, and DOM-less Flash content are not supported.

## License

MIT (personal use). See LICENSE.
```

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: comprehensive README"
```

---

### Task 7.3: Privacy policy file (for future Web Store submission)

**Files:**
- Create: `PRIVACY.md`

- [ ] **Step 1: Write privacy policy**

```markdown
# Translation Tool · Privacy Policy

Last updated: 2026-05-19

## What we collect

**Nothing on our servers.** This extension has no backend operated by the developer.

## What is sent off your device

When you translate content, the following is sent **only to the translation provider you configured**:

| Content type | Provider candidates |
|---|---|
| Webpage text | Bing, Google, DeepSeek, Kimi |
| YouTube subtitles | Bing, Google, DeepSeek, Kimi |
| Images | DeepSeek-VL, Kimi Vision |

The chosen provider sees the text or image you ask it to translate. Their data handling policies apply.

If you use the default Bing or Google free endpoints, no API key is sent; the endpoint is invoked anonymously.

## What stays on your device

- Translation cache (IndexedDB, up to 200 MB by default)
- API keys (chrome.storage.local — not synced to any cloud account)
- Settings

## What we never do

- We do not collect analytics or telemetry
- We do not operate any servers
- We do not transmit data to anyone other than your chosen translation provider
- We do not share your API keys

## Permissions explanation

- `storage` — save your settings and API keys locally
- `contextMenus` — add the "翻译此图" right-click option
- `activeTab` — read the current tab's URL when you click the toolbar icon
- `scripting` — backup channel to inject content scripts when the static manifest scripts aren't yet active
- `host_permissions: <all_urls>` — required to translate text on any webpage you visit

## Contact

This is a personal-use extension. For issues, file an issue at the repository.
```

- [ ] **Step 2: Commit**

```bash
git add PRIVACY.md
git commit -m "docs: privacy policy"
```

---

### Task 7.4: Full acceptance run against spec §9

Walk through each acceptance criterion from the spec.

- [ ] **Step 1: Build and load production extension**

```bash
pnpm build
```

Load `dist/` in Chrome (or reload existing unpacked).

- [ ] **Step 2: Acceptance criteria run**

For each criterion, perform the test and record pass/fail. Fix anything that fails and re-run.

| # | Criterion | How to test | Pass? |
|---|---|---|---|
| 1 | Webpage bilingual on click; second click reverts | Open en.wikipedia.org/wiki/Translation, click icon, verify, click again | |
| 2 | YouTube subtitled video shows overlay; progress-bar seek works | Open a TED talk or similar, click icon, scrub timeline | |
| 3 | Right-click image → bubble within 5s | Find an image with English text, right-click → 翻译此图 | |
| 4 | LLM key set → uses LLM; key cleared → falls back to free | Set DeepSeek key, translate; clear key, translate again | |
| 5 | Restart browser, cached items still work offline | Translate something, quit Chrome, reopen offline, verify | |
| 6 | Offline: cached works; uncached errors cleanly | Disable network, try cached page → ok, try fresh page → error toast | |
| 7 | Uninstall extension → cache and config cleared | Uninstall, reinstall, verify no leftover data | |

- [ ] **Step 3: Run full test suite**

```bash
pnpm typecheck
pnpm lint
pnpm test
```

All three should pass with zero errors.

- [ ] **Step 4: Commit any final fixes**

```bash
git status
# If any files modified during acceptance debugging:
git add <files>
git commit -m "fix: <description of last-mile fixes>"
```

- [ ] **Step 5: Tag MVP release**

```bash
git tag -a v0.1.0 -m "MVP release: webpage + YouTube + image translation"
```

---

**Phase 7 acceptance:** All 7 acceptance criteria from spec §9 pass. Real icons in place. README and privacy policy ready. v0.1.0 tag created.

---

## Wrap-up

After Phase 7 you have:
- A working, locally-installed Chrome extension that translates webpages, YouTube subtitles, and images
- A test suite covering hash, settings, cache, providers, batch protocol, DOM scanning, rolling translation
- Spike notes preserving the empirical validations of risky external APIs
- Documentation: design spec, implementation plan, README, privacy policy

**Optional follow-ups (post-MVP, V1.5+):**
- Hover/selection word translation
- YouTube side-panel learning view (E3 from spec)
- Site whitelist for auto-translate on page load
- Translation history viewer
- PDF text translation
- Export YouTube subtitles to SRT
- Multi-language support (beyond EN → zh-CN)






