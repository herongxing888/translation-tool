import { describe, expect, it, vi, beforeEach } from 'vitest';
import { OpenAICompatibleVLM } from '../../src/background/providers/openai-compatible-vlm';

beforeEach(() => { vi.restoreAllMocks(); });

describe('OpenAICompatibleVLM', () => {
  it('sends image_url content part and parses translation from response', async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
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
