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
