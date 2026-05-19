import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BingFreeProvider } from '../../src/background/providers/bing-free';

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('BingFreeProvider', () => {
  it('translates a batch by calling ttranslatev3 for each item', async () => {
    // Mock auth-scrape page
    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/translator')) {
        return new Response(
          'IG:"IG123"... data-iid="iid.1"... params_AbusePreventionHelper = [12345, "tok-abc", 1000]',
          { status: 200 },
        );
      }
      if (u.includes('ttranslatev3')) {
        return new Response(JSON.stringify([{ translations: [{ text: 'translated', to: 'zh-Hans' }] }]), {
          status: 200,
        });
      }
      throw new Error('unexpected ' + u);
    });
    (globalThis as any).fetch = fetchMock;

    const p = new BingFreeProvider();
    const out = await p.translateText(['hello', 'world'], 'zh-CN');
    expect(out).toEqual(['translated', 'translated']);
    // 1 auth + 2 translate
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('re-scrapes auth when previous token is rejected (HTTP 400)', async () => {
    let callCount = 0;
    const fetchMock = vi.fn(async (url: string | URL) => {
      callCount++;
      const u = String(url);
      if (u.includes('/translator')) {
        return new Response(
          'IG:"IG' + callCount + '"... data-iid="iid.x"... params_AbusePreventionHelper = [1, "t", 1]',
          { status: 200 },
        );
      }
      if (u.includes('ttranslatev3')) {
        if (callCount === 2) return new Response('expired', { status: 400 });
        return new Response(JSON.stringify([{ translations: [{ text: 'ok', to: 'zh-Hans' }] }]), { status: 200 });
      }
      throw new Error('unexpected ' + u);
    });
    (globalThis as any).fetch = fetchMock;

    const p = new BingFreeProvider();
    const out = await p.translateText(['hi'], 'zh-CN');
    expect(out).toEqual(['ok']);
  });
});
