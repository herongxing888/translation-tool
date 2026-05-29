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
    .replace(/,(\s*[}\]])/g, '$1')   // trailing commas
    .replace(/'/g, '"');              // single → double quotes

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
