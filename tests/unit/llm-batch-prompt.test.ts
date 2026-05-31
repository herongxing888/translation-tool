import { describe, it, expect } from 'vitest';
import { buildBatchPrompt, parseBatchResponse } from '../../src/background/providers/llm-batch-prompt';

describe('buildBatchPrompt', () => {
  it('numbers each item with [[i]] markers', () => {
    const p = buildBatchPrompt(['Hello', 'World']);
    expect(p).toContain('[[1]] Hello');
    expect(p).toContain('[[2]] World');
  });

  it('includes JSON array instruction', () => {
    const p = buildBatchPrompt(['x']);
    expect(p).toContain('JSON');
  });
});

describe('parseBatchResponse', () => {
  it('parses a clean JSON array', () => {
    const out = parseBatchResponse('[{"i":1,"t":"你好"},{"i":2,"t":"世界"}]', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('strips markdown code fences', () => {
    const out = parseBatchResponse('```json\n[{"i":1,"t":"你好"}]\n```', 1);
    expect(out).toEqual(['你好']);
  });

  it('tolerates single quotes and trailing commas', () => {
    const out = parseBatchResponse("[{'i':1,'t':'你好'},]", 1);
    expect(out).toEqual(['你好']);
  });

  it('handles out-of-order indices', () => {
    const out = parseBatchResponse('[{"i":2,"t":"世界"},{"i":1,"t":"你好"}]', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('throws on wrong item count', () => {
    const out = () => parseBatchResponse('[{"i":1,"t":"你好"}]', 2);
    expect(out).toThrow();
  });

  it('throws on non-JSON', () => {
    const out = () => parseBatchResponse('definitely not json', 1);
    expect(out).toThrow();
  });

  // json_object mode (Moonshot/DeepSeek) wraps the array in an object.
  it('unwraps array under the known "results" key', () => {
    const out = parseBatchResponse('{"results":[{"i":1,"t":"你好"},{"i":2,"t":"世界"}]}', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('unwraps array under an unrecognized key', () => {
    const out = parseBatchResponse('{"subtitles":[{"i":1,"t":"你好"}]}', 1);
    expect(out).toEqual(['你好']);
  });

  it('unwraps a wrapped array of plain strings', () => {
    const out = parseBatchResponse('{"data":["你好","世界"]}', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('reads an index-keyed map of strings', () => {
    const out = parseBatchResponse('{"1":"你好","2":"世界"}', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('reads an index-keyed map of objects', () => {
    const out = parseBatchResponse('{"2":{"t":"世界"},"1":{"t":"你好"}}', 2);
    expect(out).toEqual(['你好', '世界']);
  });

  it('reads a single {i,t} object when one item is expected', () => {
    const out = parseBatchResponse('{"i":1,"t":"你好"}', 1);
    expect(out).toEqual(['你好']);
  });

  it('reads a single {t} object when one item is expected', () => {
    const out = parseBatchResponse('{"t":"你好"}', 1);
    expect(out).toEqual(['你好']);
  });

  it('does not corrupt translations containing apostrophes', () => {
    const out = parseBatchResponse('[{"i":1,"t":"it\'s ok"}]', 1);
    expect(out).toEqual(["it's ok"]);
  });

  it('throws on an unrecognizable object shape', () => {
    const out = () => parseBatchResponse('{"foo":"bar","baz":1}', 2);
    expect(out).toThrow();
  });
});
