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

  it('instructs the model to translate as consecutive lines with shared context', () => {
    const p = buildBatchPrompt(['Hello', 'World']);
    expect(p).toMatch(/连续|连贯|上下文/);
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
