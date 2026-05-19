import { describe, expect, it, vi, beforeEach } from 'vitest';
import { GoogleFreeProvider } from '../../src/background/providers/google-free';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('GoogleFreeProvider', () => {
  it('translates a batch, joining chunks per item', async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      const q = new URL(u).searchParams.get('q')!;
      // Mimic the [[["chunk1",...],["chunk2",...]], null, "en", ...] shape
      const chunks = q.split('. ').filter(Boolean).map((c) => [`[zh]${c}`, c, null, null, 1]);
      return new Response(JSON.stringify([chunks]), { status: 200 });
    });
    (globalThis as any).fetch = fetchMock;
    const p = new GoogleFreeProvider();
    const out = await p.translateText(['Hello. World.'], 'zh-CN');
    expect(out[0]).toContain('[zh]Hello');
    expect(out[0]).toContain('[zh]World');
  });

  it('throws on non-200', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 429 }));
    const p = new GoogleFreeProvider();
    await expect(p.translateText(['x'], 'zh-CN')).rejects.toThrow(/HTTP 429/);
  });
});
