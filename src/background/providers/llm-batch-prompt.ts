export function buildBatchPrompt(items: string[]): string {
  const lines = items.map((t, i) => `[[${i + 1}]] ${t}`).join('\n');
  return [
    '你是字幕翻译助手。下面是某影视片段的连续英文字幕，用 [[i]] 编号标记。',
    '请把每一条翻译成简体中文。要求：',
    '- 严格保持编号一一对应（输入 N 条 → 输出 N 条）',
    '- 把整批字幕视作连贯对话；指代、动词形态、补语在中文里要前后一致',
    '- 一句话被切成多条字幕时，分别翻译时要让中文也连贯，必要时省略重复主语',
    '- 不要合并、拆分或重排编号',
    '',
    '只返回一个 JSON 数组：[{"i":1,"t":"..."},{"i":2,"t":"..."}]',
    '不要包裹在 markdown 代码块中。不要加任何解释。',
    '',
    lines,
  ].join('\n');
}

interface ParsedItem { i?: number; t?: unknown }

/**
 * Parse an LLM batch translation response into an ordered `string[]` of length
 * `expectedCount`.
 *
 * Providers return wildly different shapes — especially with
 * `response_format: json_object`, which forces a top-level OBJECT even though
 * our prompt asks for a bare array. We therefore normalize several shapes:
 *   - bare array:            [{"i":1,"t":"..."}, ...]  or  ["...", "..."]
 *   - object-wrapped array:  {"<anyKey>": [ ... ]}        (e.g. Moonshot/DeepSeek)
 *   - index-keyed map:       {"1":"...","2":"..."}        (or {"1":{"t":"..."}})
 *   - single object:         {"i":1,"t":"..."}            (expectedCount === 1)
 *
 * Throws if nothing yields exactly `expectedCount` strings; the caller retries
 * per-item, then surfaces the error.
 */
export function parseBatchResponse(raw: string, expectedCount: number): string[] {
  let text = raw.trim();

  // 1. Strip ```json ... ``` or ``` ... ``` fences.
  const fenceMatch = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) text = fenceMatch[1].trim();

  // 2. Strategy A — a bare JSON array somewhere in the text (also catches the
  //    common object-wrapped case, since slicing first '[' .. last ']' lands on
  //    the inner array of {"results":[ ... ]}).
  const arr = extractArray(text);
  if (arr) {
    const out = normalizeArray(arr, expectedCount);
    if (out) return out;
  }

  // 3. Strategy B — a JSON object (json_object mode: wrapped array under an
  //    unrecognized key, an index-keyed map, or a single item object).
  const obj = extractObject(text);
  if (obj) {
    const out = normalizeObject(obj, expectedCount);
    if (out) return out;
  }

  throw new Error('LLM response: unparseable shape (expected ' + expectedCount + '): ' + raw.slice(0, 200));
}

/** Parse `s` as JSON; if that fails, relax single quotes / trailing commas and retry. */
function parseLoose(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    try {
      const relaxed = s
        .replace(/,(\s*[}\]])/g, '$1') // trailing commas
        .replace(/'/g, '"'); // single → double quotes
      return JSON.parse(relaxed);
    } catch {
      return undefined;
    }
  }
}

function extractArray(text: string): unknown[] | null {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end === -1 || end < start) return null;
  const v = parseLoose(text.slice(start, end + 1));
  return Array.isArray(v) ? v : null;
}

function extractObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return null;
  const v = parseLoose(text.slice(start, end + 1));
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Turn one item (a string, or a {t} object) into a string. */
function itemToString(item: unknown): string | null {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object' && typeof (item as ParsedItem).t === 'string') {
    return (item as ParsedItem).t as string;
  }
  return null;
}

function normalizeArray(arr: unknown[], expectedCount: number): string[] | null {
  if (arr.length !== expectedCount) return null;

  // Array of {i,t} objects → order by `i`, validate consecutive 1..N.
  if (arr.every((x) => x && typeof x === 'object' && !Array.isArray(x) && 't' in (x as object))) {
    const items = arr as ParsedItem[];
    const sorted = [...items].sort((a, b) => (a.i ?? 0) - (b.i ?? 0));
    const out: string[] = [];
    for (let i = 0; i < expectedCount; i++) {
      if (sorted[i].i !== i + 1) return null;
      if (typeof sorted[i].t !== 'string') return null;
      out.push(sorted[i].t as string);
    }
    return out;
  }

  // Array of plain strings → use by position.
  if (arr.every((x) => typeof x === 'string')) return arr as string[];

  return null;
}

function normalizeObject(obj: Record<string, unknown>, expectedCount: number): string[] | null {
  // a) First array-valued property — covers {"<anyKey>": [ ... ]}.
  for (const v of Object.values(obj)) {
    if (Array.isArray(v)) {
      const out = normalizeArray(v, expectedCount);
      if (out) return out;
    }
  }

  // b) Index-keyed map — {"1":"...","2":"..."} or {"1":{"t":"..."}}.
  const keys = Object.keys(obj);
  if (keys.length === expectedCount && keys.every((k) => /^\d+$/.test(k))) {
    const out: string[] = [];
    for (const n of keys.map(Number).sort((a, b) => a - b)) {
      const s = itemToString(obj[String(n)]);
      if (s === null) return null;
      out.push(s);
    }
    return out;
  }

  // c) Single {i,t} / {t} object.
  if (expectedCount === 1 && typeof obj.t === 'string') return [obj.t];

  return null;
}
