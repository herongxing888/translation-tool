# Context-aware Pre-translation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop sending isolated 3-5 word ASR fragments to the LLM; send batches with cross-line context. Pre-translate the whole video upfront with 3-way concurrency so playback starts in ~2-3 s and the rolling window never stalls.

**Architecture:**
- `buildBatchPrompt` learns to tell the model these are *consecutive* subtitle lines and to keep references/pronouns consistent across them.
- `RollingTranslator` shifts from "translate the next 30 s on each tick" to "enqueue every untranslated cue upfront, run N concurrent workers, push batches overlapping the current playhead to the front of the queue."
- Controller and tests updated.

**Tech Stack:** existing — TypeScript, Vitest, no new deps.

---

### Task 1: Context-aware batch prompt

**Files:**
- Modify: `src/background/providers/llm-batch-prompt.ts`
- Test: `tests/unit/llm-batch-prompt.test.ts`

- [ ] **Step 1: Write failing test**

```ts
it('instructs the model to use cross-line context', () => {
  const p = buildBatchPrompt(['Hello', 'World']);
  // Must contain language nudging continuity (consecutive / context / 上下文)
  expect(p).toMatch(/连续|上下文|连贯/);
});
```

- [ ] **Step 2: Update prompt to include context hint**

Rewrite `buildBatchPrompt` body to:
```ts
return [
  '你是字幕翻译助手。下面是某影视片段的连续英文字幕，用 [[i]] 编号标记。',
  '请把每一条翻译成简体中文。要求：',
  '- 严格保持编号一一对应（输入 N 条 → 输出 N 条）',
  '- 把整批字幕视作连贯对话；指代、动词形态、补语在中文里要前后一致',
  '- 一句话被切成多条字幕时，分别翻译时要让中文也连贯，不要重复主语',
  '- 不要合并、拆分或重排编号',
  '',
  '只返回一个 JSON 数组：[{"i":1,"t":"..."},{"i":2,"t":"..."}]',
  '不要包裹在 markdown 代码块中。不要加任何解释。',
  '',
  lines,
].join('\n');
```

- [ ] **Step 3: Tests pass + typecheck**

Run: `pnpm test tests/unit/llm-batch-prompt.test.ts && pnpm typecheck`
Expected: all green.

- [ ] **Step 4: Commit**

```
feat(yt): teach batch prompt to translate consecutive lines with shared context
```

---

### Task 2: Concurrent kickoff in RollingTranslator

**Files:**
- Modify: `src/content/youtube/rolling-translator.ts`
- Test: `tests/unit/rolling-translator.test.ts`

**Design:**

Add to `RollingOpts`:
- `concurrency?: number` — max in-flight batches (default 3)
- `priorityHorizonSec?: number` — batches whose cues overlap `[currentTime, currentTime + horizon]` jump to the front (default 60)

Behavior changes:
1. First `tick(t)` call enqueues **all** untranslated cues as batches of `maxBatch` (preserving cue order).
2. A pool of `concurrency` workers drains the queue; batches whose cue range overlaps the current playhead window go first.
3. Subsequent `tick(t)` calls re-sort the queue if `t` has moved outside the priority window (seek detection — reprioritize the new horizon).
4. One failed batch logs + drops, others continue (queue keeps draining).
5. `tick()` returns once kickoff is *started*; it does NOT await all workers (that would block the 1 Hz loop). Workers finish in the background.
6. `lookup(t)` and `exportTranslated()` unchanged.

**Steps:**

- [ ] **Step 1: Update existing tests for the new behavior**

The test "on first tick (t=0), schedules a batch covering 0..30s" must become "enqueues ALL cues upfront" — both [A,B,C,D] and [E] should be translated after `tick(0)` resolves (workers drain immediately because `sendBatch` mock resolves synchronously).

```ts
it('on first tick (t=0), enqueues every untranslated cue', async () => {
  const sendBatch = vi.fn(async (items) =>
    items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })),
  );
  const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20, concurrency: 3 });
  await rt.tick(0);
  await rt.drain();
  const texts = sendBatch.mock.calls.flatMap((c: any) => c[0].map((x: any) => x.text));
  expect(new Set(texts)).toEqual(new Set(['A', 'B', 'C', 'D', 'E']));
});
```

Update "eventually translates E when window slides past 40s" to assert E is translated **without** sliding the window, via drain:
```ts
it('translates the whole video upfront, including cues far past the priority horizon', async () => {
  const sendBatch = vi.fn(async (items) =>
    items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' })),
  );
  const rt = new RollingTranslator({ cues, sendBatch, lookAheadSec: 30, maxBatch: 20 });
  await rt.tick(0);
  await rt.drain();
  expect(rt.lookup(41)?.translation).toBe('E-zh');
});
```

Keep "chunks into batches of maxBatch size" and "does not re-translate already-translated cues" and "lookup(t)" but adjust to `await rt.drain()` where needed.

- [ ] **Step 2: Add new tests**

```ts
it('runs at most `concurrency` batches in flight at once', async () => {
  const many: Cue[] = Array.from({ length: 100 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
  let inflight = 0;
  let peak = 0;
  const sendBatch = vi.fn(async (items) => {
    inflight++; peak = Math.max(peak, inflight);
    await new Promise((r) => setTimeout(r, 5));
    inflight--;
    return items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' }));
  });
  const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 3 });
  await rt.tick(0);
  await rt.drain();
  expect(peak).toBe(3);
});

it('prioritizes the batch overlapping currentTime first', async () => {
  const many: Cue[] = Array.from({ length: 60 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
  const order: string[] = [];
  const sendBatch = vi.fn(async (items) => {
    order.push(items[0].text);
    return items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' }));
  });
  const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 1 });
  await rt.tick(30); // playhead at 30s — batch covering t30..t39 should run first
  await rt.drain();
  expect(order[0]).toBe('t30');
});

it('survives a single batch failure and keeps draining the rest', async () => {
  const many: Cue[] = Array.from({ length: 30 }, (_, i) => ({ start: i, dur: 0.5, text: `t${i}` }));
  const sendBatch = vi.fn(async (items) => {
    if (items[0].text === 't10') throw new Error('boom');
    return items.map((it: any) => ({ id: it.id, translation: it.text + '-zh' }));
  });
  const rt = new RollingTranslator({ cues: many, sendBatch, lookAheadSec: 30, maxBatch: 10, concurrency: 2 });
  await rt.tick(0);
  await rt.drain();
  expect(rt.lookup(0)?.translation).toBe('t0-zh');
  expect(rt.lookup(20)?.translation).toBe('t20-zh');
});
```

- [ ] **Step 3: Implement**

Rewrite `rolling-translator.ts` to:
- Build the list of batches once (lazily on first `tick`), each batch is `{ cues: TranslatedCue[]; startSec: number; endSec: number; queued: boolean }`
- Maintain a queue ordered by priority, with workers pulling from the head
- Workers stop when the queue is empty; subsequent `tick`s no-op except to reprioritize
- Expose `drain(): Promise<void>` that resolves when all workers idle and queue empty — for tests; not called by playback-monitor

- [ ] **Step 4: Run full test file**

Run: `pnpm test tests/unit/rolling-translator.test.ts && pnpm typecheck`
Expected: all green.

- [ ] **Step 5: Commit**

```
feat(yt): pre-translate whole video with concurrent priority queue
```

---

### Task 3: Wire controller + production verify

**Files:**
- Modify: `src/content/youtube/controller.ts`

- [ ] **Step 1: Pass new opts in the `new RollingTranslator(...)` call**

```ts
const translator = new RollingTranslator({
  cues, seed,
  lookAheadSec: 60,         // priority horizon
  maxBatch: 30,             // bigger context block
  concurrency: 3,
  sendBatch: async (items) => { /* unchanged */ },
});
```

- [ ] **Step 2: Run the full validation chain**

```
pnpm typecheck && pnpm test && pnpm build
```
Expected: all green.

- [ ] **Step 3: Commit**

```
feat(yt): wire concurrent pre-translation in controller (3-way, 60s horizon, 30/batch)
```

---

## Self-review checklist

- Prompt change: covered by Task 1.
- Whole-video upfront: covered by Task 2 (kickoff enqueues all cues).
- 3-way concurrency: covered by Task 2 (worker pool + concurrency test).
- Priority window: covered by Task 2 (priority test).
- Failure isolation: covered by Task 2 (failure test).
- Controller integration: covered by Task 3.
- No new dependency.
- Cache path unchanged (per-item cache key still `textCacheKey(text, 'zh-CN', providerId)`); seeded cues path still works.
