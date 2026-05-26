# 网页浮动按钮 · 设计文档

> 在每个网页上注入一个可拖动的浮动按钮，点击弹出小面板，再点确认触发翻译当前页面。
>
> 日期：2026-05-25 · 状态：设计待审核

---

## 1. 背景与目标

### 1.1 现状
- 触发翻译当前页面的入口只有两个：浏览器右上角工具栏图标（弹出 popup），以及快捷键 `Alt+A`。
- 对鼠标用户来说，每次都要把视线从内容区域移到工具栏，且工具栏图标在某些 Chrome 版本下默认折叠在扩展抽屉里，不可见。
- popup 仅有"翻译/还原"一个按钮，没有为未来的交互式翻译（用户输入内容直接翻译）留出位置。

### 1.2 目标（v1）
1. 每个 http(s) 网页上显示一个可拖动的浮动按钮，位置记忆。
2. 点击按钮 → 弹出小面板，含一个"确认翻译当前页面 / 还原原文"主按钮。
3. 走和当前 popup 完全相同的翻译路径，不引入第二条触发逻辑。
4. Options 页提供"显示页面浮动按钮"全局开关，默认 ON。

### 1.3 显式不做（v1）
- 按站点白/黑名单
- 在浮动面板内输入文本直接翻译（v2，但面板要为它留扩展余地）
- 选项面板里选择引擎 / 范围 / 显示样式（v2）
- 长按、双击、右键菜单等额外手势
- iframe 内重复注入
- i18n

---

## 2. 用户故事

1. **首次见到** — 用户安装扩展后访问任意网页，看到右下角出现一个 56×56 的圆形浮动按钮，显示扩展图标。
2. **触发翻译** — 用户点击按钮，按钮旁边弹出一个 240×140 的小面板，里面有状态文字"准备翻译当前页面"和一个"翻译当前页面"按钮，点击后面板关闭，页面开始按现有流程双语对照。
3. **还原** — 用户再次点击浮动按钮，面板状态文字变成"已翻译，点击还原原文"，主按钮变成"还原原文"，点击后页面恢复原状。
4. **挪位置** — 浮动按钮挡到内容时，用户按下按钮拖到屏幕其他位置；松开后位置保留，刷新页面 / 切到新标签也保持。
5. **关掉** — 不喜欢浮动按钮的用户去 Options 页关掉"显示页面浮动按钮"开关，所有打开的标签实时隐藏按钮。

---

## 3. 架构

### 3.1 新增模块

```
src/content/
├── floating-button.ts        ← 新增。UI 注入、拖动、状态显示、点击转发到 toggleTranslate()
└── styles/
    └── floating-button.css   ← 新增。整个 shadow DOM 内部样式
```

### 3.2 改动现有模块

| 文件 | 改动 |
|---|---|
| [src/content/index.ts](src/content/index.ts) | 1) 顶层 frame 检测后调用 `floatingButton.mount()`；2) 把 `state` 变量提升为模块级，导出 `getPageState()` 给浮动面板读；3) 把 `toggleTranslate()` 导出，浮动面板直接调用，不再走 sendMessage 绕一圈 |
| [src/content/styles/webpage-bilingual.css](src/content/styles/webpage-bilingual.css) | 不变 |
| [src/shared/settings-schema.ts](src/shared/settings-schema.ts) | 在 `Settings` 添加：`ui: { floatingButton: { enabled: boolean; position: { rightOffset: number; bottomOffset: number } } }`，默认 `enabled: true`，位置 `right=24, bottom=24` |
| [src/options/options.html](src/options/options.html) | 新增 section "页面 UI"，单个 checkbox "显示页面浮动按钮" |
| [src/options/options.ts](src/options/options.ts) | 读/写新增字段 |
| [src/manifest.ts](src/manifest.ts) | `web_accessible_resources` 加入 `icons/*.png`，让 shadow DOM 里的 `<img>` 能通过 `chrome.runtime.getURL` 拿到图标 |

CSS 不走 manifest 的 `content_scripts.css` —— 浮动按钮的样式封闭在 shadow DOM 内，`floating-button.css` 通过 Vite 的 `?inline` 导入为字符串，运行时塞进 shadow root 的 `<style>` 节点。这样不会污染页面。

---

## 4. 浮动 UI 实现

### 4.1 DOM 结构

挂在 `document.documentElement`（不是 body，避免被站点 body 的 transform/overflow 影响）下：

```html
<div id="__tt-floating-host" style="all:initial; position:fixed; ...">
  #shadow-root (closed)
    <style>/* floating-button.css 全量 */</style>
    <button class="tt-fab" aria-label="翻译工具">
      <img src="<runtime icon url>" />
    </button>
    <div class="tt-panel" hidden>
      <div class="tt-status">准备翻译当前页面</div>
      <button class="tt-confirm">翻译当前页面</button>
      <a class="tt-settings" href="#">⚙ 打开设置</a>
    </div>
  /shadow-root
</div>
```

- Host element 用 `all:initial` 抵消页面的标签级 CSS。
- Shadow root 用 `closed` 模式，避免页面脚本（包括 React devtools 之类）误抓。
- 图标 src 用 `chrome.runtime.getURL('icons/48.png')` —— 这要求 manifest 把 icon 文件 list 进 `web_accessible_resources`。

### 4.2 manifest 改动

```ts
web_accessible_resources: [
  { resources: ['icons/16.png', 'icons/48.png', 'icons/128.png'], matches: ['<all_urls>'] },
],
```

### 4.3 位置策略

- 存储格式：`{ rightOffset: number, bottomOffset: number }`，单位 px，表示距视口右下角的距离。
- 初始默认 `right=24, bottom=24`。
- 加载时 clamp：`rightOffset` 限制在 `[0, viewportWidth - 56]`，`bottomOffset` 同理，防止存的位置在更窄的窗口里跑出视口。
- 监听 `window.resize`，超出时同样 clamp 回边缘。
- 拖动时用 `transform: translate(...)` 实时跟随 pointer，pointerup 时把最终值换算成 right/bottom 偏移，写 storage，并把 transform 清除、用 right/bottom 锁住。

### 4.4 点击 vs 拖动判定

- `pointerdown`：记录起点坐标，进入"待定"状态。
- `pointermove`：若位移 > 3px，进入"拖动"状态，开始更新 transform。
- `pointerup`：
  - 若从未进入"拖动"状态 → 触发 click（开/关面板）。
  - 否则 → 落点写 storage，**不**触发 click。
- 防止误触：拖动状态下 `pointercancel` / 鼠标离开视口 → 取消拖动，恢复到拖动前的 right/bottom。

### 4.5 面板交互

- 默认 hidden。点击 FAB 后定位在按钮上方（如果上方放不下则下方），并通过 `getBoundingClientRect` 决定向左还是向右展开，确保不出视口。
- 面板内显示当前状态：`getPageState() === 'observing'` 时显示"已翻译，点击还原原文"+ 按钮文案"还原原文"；否则显示"准备翻译当前页面" + 按钮文案"翻译当前页面"。
- 点击主按钮 → 调用 `toggleTranslate()`，关闭面板，下一次再开面板时状态文字会更新。
- 点击"⚙ 打开设置" → 直接调 `chrome.runtime.openOptionsPage()`（content script 在 MV3 下可直接调用，无需绕 background）。
- 关闭面板的条件：再次点击 FAB；面板外的 pointerdown（监听在 document 上）；Esc 键。

### 4.6 状态同步

- `floating-button.ts` 维护一个本地变量 `currentState: 'idle' | 'observing'`，初始读 `getPageState()`。
- 在 `index.ts` 的 `toggleTranslate()` 改完 `state` 后调用 `floatingButton.notifyStateChanged()`（一个简单的回调注册）。
- SPA 路由跳转触发 `stopAndRestore()` 后也调用同一回调，确保面板下次显示是正确状态。

### 4.7 启用 / 禁用

- mount 时读 `settings.ui.floatingButton.enabled`，false 则不创建 host。
- 监听 `chrome.storage.onChanged`，该字段变化时：true → 调用 `mount()`；false → 调用 `unmount()`（从 DOM 摘除 host）。

---

## 5. 跳过场景

`floating-button.ts` 在以下情况不 mount：

1. `window.top !== window` —— iframe 内。
2. `location.protocol` 不是 `http:` 或 `https:` —— 跳过 `chrome://`, `chrome-extension://`, `about:`, `view-source:` 等。
3. `document.contentType` 不是 `text/html` —— 跳过纯 PDF / XML / 图片直链页面。
4. YouTube 视频页（`*.youtube.com/watch*`）—— 已经有 YouTube 字幕浮层，再加按钮会乱；后续可以做但 v1 跳过。`floating-button.ts` 检查 `location.hostname.endsWith('youtube.com')` 时跳过。

---

## 6. 数据流

```
用户点击 FAB
    └─ floating-button.ts: onFabClick()
        └─ openPanel()

用户点击面板主按钮
    └─ floating-button.ts: onConfirm()
        ├─ toggleTranslate()           ← 直接调用，不走 chrome.runtime.sendMessage
        ├─ closePanel()
        └─ notifyStateChanged()        ← 内部更新本地 state，下次开面板用

Options 页切换 "显示浮动按钮"
    └─ chrome.storage.local 写入 ui.floatingButton.enabled
        └─ 各 tab 的 content script 监听到 onChanged
            └─ true → mount() | false → unmount()
```

---

## 7. 模块边界

- **floating-button.ts** 只做 UI（DOM、拖动、面板开关、显示状态）。不知道翻译怎么发生，只调用 `toggleTranslate()`。
- **index.ts** 拥有翻译状态机和真正的 translate 逻辑。它导出 `toggleTranslate()` 和 `getPageState()`，并提供 `subscribeStateChange(cb)`（一组模块级回调，`toggleTranslate` 和 `stopAndRestore` 改完 `state` 后逐个调用）让浮动按钮订阅。
- **设置** 通过 `chrome.storage.local` 读取，由 background 的 `settings-store.ts` 在写入时填默认值即可（已有机制，只是字段扩展）。

---

## 8. 测试

### 8.1 单元测试（vitest + jsdom）

新建 [tests/content/floating-button.test.ts](tests/content/floating-button.test.ts)：

1. `mount()` 在 jsdom 中创建 host element 和 shadow root，按钮存在。
2. `unmount()` 移除 host element。
3. 模拟 pointer 序列：down + move 1px + up → 触发 click（开面板）。
4. 模拟 pointer 序列：down + move 50px + up → 不触发 click，新位置写入 storage mock。
5. 模拟 storage 中位置超出视口 → clamp 后实际样式在视口内。
6. iframe 场景（`window.top !== window` mock）→ `mount()` 不创建任何 DOM。

### 8.2 手动 smoke

build 后 load unpacked，访问：
- 维基百科首页（长文档）：按钮可见、可拖动、可翻译、可还原。
- Reddit 旧版（heavy CSS）：按钮不被遮挡，shadow DOM 样式不被穿透。
- YouTube 视频页：按钮**不**出现。
- `chrome://extensions`：按钮**不**出现。
- 任意一个无字幕图片直链（如 `https://upload.wikimedia.org/.../foo.png`）：按钮**不**出现。
- Options 页面关掉开关 → 其它已打开标签的按钮立刻消失。

---

## 9. 未列入但已知的取舍

- **不**使用 React/Vue 渲染浮动按钮。原生 DOM + shadow DOM 在 size、加载顺序、和 manifest 配置上更可控，且当前项目没有任何前端框架。
- **不**做按站点开关。Options 页加一个全局开关已经够用；如果未来用户反馈再加白/黑名单。
- **不**做面板内引擎/范围选择。用户明确说当前只需"确认翻译"一个动作，未来要加的是"输入文本翻译"，面板的纵向扩展位是为这个留的。
- 暗色模式：CSS 里用 `@media (prefers-color-scheme: dark)` 跟随系统，复用 popup 的配色。

---

## 10. 验收标准

- [ ] 在任意 http(s) 网页打开，看到右下角浮动按钮，挂在 documentElement 下。
- [ ] 点击按钮弹出面板，再点确认按钮触发翻译，行为与现有工具栏 popup 完全一致。
- [ ] 拖动按钮到新位置，刷新页面 / 新开标签后按钮仍在该位置（同分辨率下）。
- [ ] 窗口缩小到按钮超出视口时，按钮自动 clamp 回边缘。
- [ ] iframe / chrome:// / YouTube watch 页不出现按钮。
- [ ] Options 页关闭"显示页面浮动按钮"后，已打开标签的按钮立即消失，重新打开仍隐藏。
- [ ] vitest 通过；pnpm typecheck 通过；pnpm lint 通过。
