# Translation Tool · 设计文档

> 个人使用的 Chrome 浏览器内容翻译扩展，方向：English → 简体中文，覆盖网页文字、图片、YouTube 视频字幕三类内容。
>
> 日期：2026-05-19 · 状态：设计确认完成，待写实施计划

---

## 1. 产品目标

### 1.1 用户场景
一位中文母语用户在 Windows 上用 Chrome 浏览英文网页、看 YouTube 英文视频、遇到英文图片信息时，希望快速看懂中文译文，同时保留原文方便对照学习。

### 1.2 功能范围（MVP）

| 内容 | 触发 | 显示方式 |
|---|---|---|
| 网页文字 | 工具栏图标点击 / 快捷键 `Alt+A` | 双语对照（原文不动，下方追加译文） |
| YouTube 字幕 | 在视频页点击工具栏图标 | 浮层接管原生字幕，滚动预译未来 30 秒 |
| 图片 | 右键菜单"翻译此图" | 图片右上角气泡浮层显示译文 |

### 1.3 显式不做（V1.5+）

- 划词翻译
- YouTube 侧边字幕面板（学习模式）
- 网页白名单自动翻译
- 翻译历史记录
- 多语言切换（首版死锁定 EN → 简体中文）
- PDF 内文字翻译
- 字幕导出 SRT
- 商业化、账号系统、云端同步
- 无字幕 YouTube 视频的语音识别（ASR）

---

## 2. 技术决策摘要

| 维度 | 决策 | 关键依据 |
|---|---|---|
| 产品形态 | 纯 Chrome 扩展（Manifest V3），不依赖本地程序 | YouTube 字幕走 timedtext 接口，无需 OCR/ASR；图片用多模态大模型一步到位 |
| 翻译模式 | 内置免费引擎 + BYOK（用户自带 LLM Key） | 开箱可用 + 进阶高质量 |
| 默认免费引擎 | Bing 主、Google 备，自动健康检查切换 | 国内网络环境 Bing 直连；Google 作为科学上网后的备用 |
| 文本 LLM | deepseek、kimi（OpenAI 兼容 API） | 用户已有 Key；中文翻译质量高、价格便宜 |
| 图片翻译 | 多模态大模型（deepseek-vl / kimi-vision） | 复用同一套账单；对复杂版式比传统 OCR 准 |
| 引擎路由 | 按内容类型分别配置 | 文字 / 字幕 / 图片可以各选不同 provider |
| 批量策略 | 一次一批 + 编号对齐协议，失败回退单段 | LLM 调用降本 30-60% |
| 缓存 | IndexedDB，LRU 上限 200MB | 永久保留已翻片段，跨标签共享 |
| 字幕策略 | 接管 YouTube 原生字幕，浮层双语显示 | 样式统一可控 |
| 字幕生成 | 滚动翻译（预译未来 30 秒），首播完整缓存到本地 | 看多少翻多少，二次观看零成本 |
| 网页文字 | 双语对照（D1） + 工具栏手动触发（T2） | 省 token，避免自动翻浪费 |
| 技术栈 | TypeScript + Vite + @crxjs/vite-plugin，无前端框架 | MV3 事实标准工具链；popup / options 是简单表单 |

---

## 3. 系统架构

```
┌──────────────────────────── Chrome Extension (Manifest V3) ──────────────────────────┐
│                                                                                       │
│   ┌─────────────────┐    ┌──────────────────┐    ┌──────────────────────────────┐    │
│   │ Browser Action  │    │ Options Page     │    │ Service Worker (background)  │    │
│   │ (Popup)         │    │ (settings.html)  │    │ ─────────────────────────────│    │
│   │ · 翻译开关      │◄──►│ · API Key 管理   │◄──►│ · Translation Router (M1)    │    │
│   │ · 状态指示      │    │ · 引擎路由       │    │ · Provider Clients (M2)      │    │
│   │ · 设置入口      │    │ · 字幕样式       │    │ · Cache Manager (M6)         │    │
│   └─────────────────┘    │ · 缓存管理       │    │ · Settings Store (M7)        │    │
│            ▲             └──────────────────┘    │ · Context Menus              │    │
│            │                                     └──────────────────────────────┘    │
│            │ chrome.runtime.sendMessage                  ▲                           │
│            ▼                                              │                          │
│   ┌─────────────────────────────────────────────────────────────────────────────┐   │
│   │ Content Scripts                                                              │   │
│   │ · DOM Scanner (M3)               注入 <all_urls>                             │   │
│   │ · YouTube Controller (M4)        仅注入 *.youtube.com                        │   │
│   │ · Image Translator (M5)          注入 <all_urls>                             │   │
│   └─────────────────────────────────────────────────────────────────────────────┘   │
│                                              │                                       │
└──────────────────────────────────────────────┼───────────────────────────────────────┘
                                               │ HTTPS
                                               ▼
                            ┌──────────────────────────────────┐
                            │ 外部翻译服务                      │
                            │ · Bing / Google 免费端点         │
                            │ · DeepSeek / Kimi (LLM)          │
                            │ · DeepSeek-VL / Kimi-Vision (VLM)│
                            └──────────────────────────────────┘
```

**分层职责**：
- **UI 层**：Popup（工具栏点击）+ Options 页（独立 tab 设置）
- **Background 层（Service Worker）**：MV3 唯一后台。所有 API 调用、缓存读写、Key 存储集中在此
- **Content Script 层**：注入每个页面，按 URL 决定挂载哪些子模块

**为何 API 调用全在 Service Worker：**
1. content script 在网页 CSP 上下文，调外部 API 易被拦截
2. API Key 必须隔离在 background，网页上下文不应可读
3. 翻译缓存要跨标签共享，background 是天然汇聚点

**消息协议**：`chrome.runtime.sendMessage` 异步消息。

---

## 4. 模块拆分

### M1. Translation Router（Service Worker 核心）

所有翻译请求总入口，按内容类型路由到对应 provider，集成批量、重试、缓存。

```ts
type TranslateRequest = {
  contentType: 'webpage' | 'subtitle' | 'image';
  payload:
    | { type: 'text-batch'; items: { id: string; text: string }[] }
    | { type: 'image'; dataUrl: string };
};

type TranslateResponse =
  | { ok: true; results: { id: string; translation: string }[] }
  | { ok: false; error: string };
```

**流程**：按 contentType 查用户配置选 provider → 对 text-batch 逐条查缓存 → 未命中的合并 batch 送 Provider Client → 写缓存 → 返回结果。

**依赖**：M2 Provider Clients、M6 Cache Manager、M7 Settings Store。

---

### M2. Provider Clients（Service Worker · 可扩展）

每个翻译服务一个 client，统一接口。新增 provider 只加一个文件。

```ts
interface TranslationProvider {
  id: string;
  supports: ('text' | 'image')[];
  translateText(batch: string[], targetLang: 'zh-CN'): Promise<string[]>;
  translateImage?(dataUrl: string, targetLang: 'zh-CN'): Promise<string>;
}
```

**首版包含**：BingFreeClient、GoogleFreeClient、DeepSeekClient、KimiClient、DeepSeekVLClient、KimiVisionClient。

**LLM 批量协议（J2）**：

```
你是翻译助手。把下面用[[i]]编号标记的英文片段翻译成简体中文。
保持编号一一对应。只返回 JSON 数组：[{"i":1,"t":"..."},{"i":2,"t":"..."}]。

[[1]] {text 1}
[[2]] {text 2}
...
```

LLM 客户端启用 `response_format: json_object` 强制结构化输出。JSON 解析失败 → 自动回退单段重试 1 轮。

---

### M3. DOM Scanner（content script · 网页文字）

**算法**：
1. 用户点工具栏图标 → popup 发消息触发"翻译当前页"
2. 扫描 `document.body`，跳过 `<script>`、`<style>`、`<noscript>`、`<code>`、`<pre>`、`contenteditable` 元素、`<input>` `<textarea>`
3. 递归遍历 Shadow DOM
4. 收集"叶子文本节点的父元素"作为翻译单元（段落级粒度，节省调用）；若父元素内含混合的文本节点 + 行内子标签（如 `<p>Hello <strong>world</strong></p>`），取整个父元素的 `innerText` 作为一个翻译单元，行内子标签的语义在译文中按整段对照呈现，不再分裂翻译
5. 给每个单元打 `data-tt-id="{uuid}"`，收集 `{id, text}` batch 发 background
6. 收到译文 → 在单元后追加 `<span class="tt-translation">{译文}</span>`，原文保留 → 双语对照
7. 监听 `history.pushState / popstate` 检测 SPA 路由变化，重置翻译状态
8. 二次点击图标 → 移除所有 `.tt-translation` → 恢复原页

**为什么按段落不按句子**：减少 API 调用次数；保留段落上下文 LLM 翻译质量更高；不破坏行内子标签格式。

---

### M4. YouTube Subtitle Controller（content script · 仅 youtube.com）

四个子组件：

**M4a. Timedtext Fetcher（多策略 + 失败降级）**
- 策略 1：从 `ytInitialPlayerResponse.captions.playerCaptionsTracklistRenderer.captionTracks` 提取英文轨道
- 策略 2：直接拼 `https://www.youtube.com/api/timedtext?lang=en&v={videoId}&fmt=json3`
- 策略 3（兜底）：监听 YouTube 自渲染的字幕 DOM `.ytp-caption-segment`，配合 `video.currentTime` 实时读取

**M4b. Rolling Translator**
- 监听 `<video>.timeupdate`，每秒检查未来 30 秒内的未翻译 cue
- 攒成 batch（最多 20 条）→ 发 background → 缓存到 IndexedDB（key 含 `videoId`）

**M4c. Overlay Renderer**
- 在 video 容器内插入 `<div class="tt-subtitle-overlay">`，绝对定位
- 监听 `timeupdate`，找当前时间对应 cue → 显示双行（原文 / 译文）
- 监听 `fullscreenchange`，浮层 reparent 到全屏元素下

**M4d. YouTube Native CC Killer**
- 进入翻译模式 → 模拟点击 YouTube 的 CC 按钮关闭原生字幕，避免冲突

---

### M5. Image Translator（content script · 全站启用）

**流程**：
1. Service Worker 注册 `chrome.contextMenus.create({ contexts: ['image'] })`
2. 用户右键图片选"翻译此图" → background 收到事件 → 发消息给 content script
3. content script `fetch(imageUrl)` 拿 blob → 转 base64
4. base64 发 background → VLM provider
5. 收到译文 → content script 在图片右上角覆盖气泡浮层显示（带"复制" / "关闭"按钮）

**容错**：fetch 失败 → 用 background 的 fetch 重试（绕过部分 referer 限制）；30s VLM 超时阈值；同图二次右键命中缓存秒出。

**节流**：跨 tab 全局并发上限 2 由 M1 Translation Router 维护（content script 是 per-tab 的，无法跨 tab 限流）。M5 只负责"发请求 + 等结果 + 显示"，并发控制在 background 一侧的请求队列里实现。

---

### M6. Cache Manager（Service Worker）

IndexedDB schema：

```
DB: TranslationCache
├── store: text_cache
│   key: hash(text + targetLang + providerId)
│   value: { hash, original, translation, providerId, lastAccess, size }
├── store: image_cache
│   key: hash(imageBytes + providerId)
│   value: { hash, translation, providerId, lastAccess, size }
└── store: youtube_cache
    key: videoId
    value: { videoId, cues: [{start, original, translation}], providerId, lastAccess }
```

**LRU**：每次 hit 更新 `lastAccess`；总容量达 200MB 阈值时按 `lastAccess` 升序删到 150MB。

---

### M7. Settings Store（Service Worker · 配置持久化）

```ts
type Settings = {
  providers: {
    webpage:  'bing' | 'google-free' | 'deepseek' | 'kimi';
    subtitle: 'bing' | 'google-free' | 'deepseek' | 'kimi';
    image:    'deepseek-vl' | 'kimi-vision';
  };
  apiKeys: Record<string, string>;
  freeEngineFallback: { primary: 'bing'; secondary: 'google-free' };
  subtitleStyle: {
    fontSize: 'sm' | 'md' | 'lg';
    position: 'top' | 'bottom';
    showOriginal: boolean;
  };
  cache: { maxSizeMB: 200 };
};
```

**存储**：`chrome.storage.local`（非 sync，API Key 不应跨设备同步上传）。
**变更广播**：`chrome.storage.onChanged` 通知所有 content script 和 background。

---

## 5. 数据流（典型场景端到端时序）

### 5.1 场景 A · 网页全文翻译

```
用户点工具栏图标
  → Popup sendMessage {action:'toggleTranslate'}
  → Content Script 扫描 DOM → 收集 [{id,text}]
  → sendMessage {translate, batch}
  → Service Worker 查 IndexedDB → 未命中合并 batch
  → HTTPS 请求 Provider API
  → 解析译文 JSON → 写缓存
  → 返回 translations
  → Content Script 注入 .tt-translation span
  → 用户看到双语对照
```

**容错**：
- 翻译进行中再点图标 → content script 发 `cancel` 消息给 background，background 标记对应 batch 的 AbortController 取消 fetch
- HTTP 失败 → 备用免费引擎自动重试 1 次
- LLM JSON 解析失败 → 自动降级单段 J1 模式重试 1 轮，再失败抛错

### 5.2 场景 B · YouTube 字幕翻译

```
进入 watch 页 → 抽取 captionTracks → GET timedtext 拿 cues[]
等用户点工具栏图标"翻译"
  → 检查 youtube_cache[videoId]
  → 关 YT 原生 CC + 渲染空浮层
  → 监听 video.timeupdate
    → 每秒查未来 30s 未翻译 cue
    → 攒批 20 条发请求 → 写 video_cache
    → 浮层显示当前时间对应 cue 的双语两行
  → 用户拖进度条 → 触发再预译
```

**容错**：timedtext 失败显示"此视频无英文字幕轨道"；批次失败退化按需翻当前 cue；切到下一视频清理监听器、保留缓存。

### 5.3 场景 C · 图片翻译

```
用户右键图片 → 选"翻译此图"
  → background context menu handler → sendMessage 给 content script
  → fetch(srcUrl) → blob → base64
  → sendMessage 给 background
  → 查 image_cache
  → POST VLM API
  → 写缓存 → 返回译文
  → content script 在图片右上角气泡浮层显示
```

**容错**：fetch 失败 fallback 到 background fetch（绕过 referer）；30s VLM 超时；二次右键命中缓存秒出。

---

## 6. 工程结构

### 6.1 目录

```
translation-tool/
├── manifest.json                       # 由 vite 从 src/manifest.ts 生成
├── package.json
├── tsconfig.json
├── vite.config.ts                      # vite + @crxjs/vite-plugin
├── README.md
├── docs/superpowers/specs/
│   └── 2026-05-19-translation-tool-design.md
├── src/
│   ├── manifest.ts
│   ├── background/
│   │   ├── index.ts                    # 入口、消息路由
│   │   ├── translation-router.ts       # M1
│   │   ├── cache-manager.ts            # M6
│   │   ├── settings-store.ts           # M7
│   │   ├── context-menus.ts
│   │   └── providers/                  # M2
│   │       ├── types.ts
│   │       ├── registry.ts
│   │       ├── bing-free.ts
│   │       ├── google-free.ts
│   │       ├── deepseek.ts
│   │       ├── kimi.ts
│   │       ├── deepseek-vl.ts
│   │       ├── kimi-vision.ts
│   │       └── llm-batch-prompt.ts
│   ├── content/
│   │   ├── index.ts
│   │   ├── dom-scanner.ts              # M3
│   │   ├── youtube/                    # M4
│   │   │   ├── controller.ts
│   │   │   ├── timedtext-fetcher.ts
│   │   │   ├── rolling-translator.ts
│   │   │   ├── overlay-renderer.ts
│   │   │   └── native-cc-killer.ts
│   │   ├── image-translator.ts         # M5
│   │   └── styles/
│   │       ├── webpage-bilingual.css
│   │       └── youtube-overlay.css
│   ├── popup/
│   │   ├── popup.html
│   │   ├── popup.ts
│   │   └── popup.css
│   ├── options/
│   │   ├── options.html
│   │   ├── options.ts
│   │   └── options.css
│   └── shared/
│       ├── messages.ts                 # 消息类型定义
│       ├── settings-schema.ts
│       ├── hash.ts
│       └── logger.ts
├── public/
│   ├── icons/                          # 16/32/48/128
│   └── _locales/
│       ├── en/messages.json
│       └── zh_CN/messages.json
└── tests/
    ├── unit/
    │   ├── llm-batch-prompt.test.ts
    │   ├── cache-manager.test.ts
    │   └── dom-scanner.test.ts
    └── fixtures/
```

### 6.2 工具链

| 用途 | 选择 |
|---|---|
| 语言 | TypeScript 5.x |
| 构建 | Vite 5 + @crxjs/vite-plugin |
| 单测 | Vitest |
| 规范 | ESLint + Prettier 默认配置 |
| 包管理 | pnpm |

**显式不引入**：React/Vue（popup/options 是简单表单）、Webpack、Tailwind、E2E 框架。

### 6.3 manifest.json 关键配置

```jsonc
{
  "manifest_version": 3,
  "name": "Translation Tool",
  "version": "0.1.0",
  "description": "English → 简体中文 网页/图片/YouTube 字幕翻译",
  "permissions": ["storage", "contextMenus", "activeTab", "scripting"],
  "host_permissions": ["<all_urls>"],
  "background": { "service_worker": "src/background/index.ts", "type": "module" },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["src/content/index.ts"],
      "css": ["src/content/styles/webpage-bilingual.css"],
      "run_at": "document_idle"
    },
    {
      "matches": ["*://*.youtube.com/*"],
      "js": ["src/content/youtube/controller.ts"],
      "css": ["src/content/styles/youtube-overlay.css"],
      "run_at": "document_idle"
    }
  ],
  "action": {
    "default_popup": "src/popup/popup.html",
    "default_icon": { "16":"icons/16.png", "48":"icons/48.png", "128":"icons/128.png" }
  },
  "options_page": "src/options/options.html",
  "icons": { "16":"icons/16.png", "48":"icons/48.png", "128":"icons/128.png" },
  "commands": {
    "toggle-translate": {
      "suggested_key": { "default": "Alt+A" },
      "description": "翻译/还原当前网页"
    }
  }
}
```

### 6.4 开发流程

```bash
pnpm install
pnpm dev         # vite HMR，dist/ 自动构建
# chrome://extensions → 开发者模式 → 加载已解压扩展 → 选 dist/
pnpm test        # vitest 单测
pnpm build       # 生产构建
```

---

## 7. 风险与权衡

| ID | 风险 | 等级 | 应对 |
|---|---|---|---|
| R1 | 免费翻译端点随时失效（Bing/Google 改接口/限流/封 IP） | 高 | 双通道自动健康检查切换；Options 页加诊断按钮；UI 引导填 BYOK |
| R2 | YouTube 字幕 API 不稳定（字段改名、加密、反爬） | 中高 | M4a 三策略降级（playerResponse / 直拼 URL / DOM 监听）；失败明确提示 |
| R3 | LLM 批量协议解析失败 | 中 | `response_format: json_object`；宽容解析（strip fence、容错）；失败回退单段重试 1 轮限制 |
| R4 | Service Worker 30s 空闲被终止 → 内存状态丢失 | 中 | 所有共享状态放 IndexedDB / chrome.storage；SW 内变量视为可丢；逻辑设计可重入 |
| R5 | content script CSP / Shadow DOM / SPA 兼容问题 | 中 | 递归遍历 Shadow DOM；监听 pushState/popstate；内联 style 兜底；README 列已知不兼容站点 |
| R6 | 翻译质量参差（Bing 在专业内容上很烂） | 低（用户感知强） | 首次启动 popup 引导配置 LLM；Options 标注 provider 质量/速度/成本 |
| R7 | 图片 VLM 延迟与成本 | 低 | M5 请求队列并发上限 2；浮层加载状态；bytes hash 缓存命中 |
| R8 | API Key 安全与隐私 | 中 | chrome.storage.local 隔离；README 明示数据流向；logger 自动 redact apiKey |
| R9 | Chrome Web Store 审核（host_permissions: all_urls） | 低 | 隐私政策明确；single-purpose 描述；个人使用可暂不上架 |

### 实施期先做 Spike 的高风险点

R1、R2、R4 是会让项目卡住的真风险，plan 第一阶段就要建独立 Spike 任务验证可行性：
1. **Spike 1**：Bing / Google 免费端点当前可用性、limit 阈值、稳定性
2. **Spike 2**：YouTube timedtext 当前路径与字段，找 3 个不同视频验证 M4a 三策略
3. **Spike 3**：Service Worker 在跨消息场景下 IndexedDB 连接管理样板代码

---

## 8. 已知未决项（实现期解决）

- **TODO**：免费引擎具体端点 URL（Bing 端点近期改过，需写代码时再调研确认）
- **TODO**：deepseek / kimi 当前 API 文档版本与模型名（写 provider 时核对）
- **TODO**：deepseek-vl / kimi-vision 当前 API 文档与定价（写 VLM provider 时核对）
- **TODO**：YouTube `ytInitialPlayerResponse` 字段路径（写 timedtext-fetcher 时实地抓视频确认）
- **TODO**：扩展图标设计（MVP 用占位图标）

这些都是"实现阶段查文档就清楚"的事项，不影响架构决策。

---

## 9. 接受标准（Definition of Done · MVP）

1. 浏览任意英文网页，点工具栏图标 → 段落级双语对照显示；二次点击恢复原文
2. 打开任意有英文字幕轨道的 YouTube 视频，点工具栏图标 → 浮层显示双语字幕；拖进度条不卡顿
3. 右键任意网页图片选"翻译此图" → 5 秒内浮层显示译文
4. Options 页配置任一 LLM API Key 后，对应内容类型使用 LLM 翻译；未配置时使用免费引擎
5. 重启浏览器，已翻译过的网页 / 视频字幕 / 图片二次访问命中缓存秒出
6. 关闭网络，已缓存内容仍可显示；未缓存内容明确报错
7. 卸载扩展，所有数据（缓存 + 配置）随扩展清空
