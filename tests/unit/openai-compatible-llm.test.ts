import { describe, expect, it, vi, beforeEach } from 'vitest';
import { OpenAICompatibleLLM } from '../../src/background/providers/openai-compatible-llm';

beforeEach(() => {
  vi.restoreAllMocks();
});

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
