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

  it('processes batch with at most 4 concurrent translate calls', async () => {
    // Each translate call holds a latch for HOLD_MS; we measure peak concurrency.
    const HOLD_MS = 40;
    const BATCH_SIZE = 8;
    let active = 0;
    let peak = 0;

    // Resolve all latches at the end so we don't depend on real timers in CI.
    const latches: Array<() => void> = [];

    const fetchMock = vi.fn(async (url: string | URL) => {
      const u = String(url);
      if (u.includes('/translator')) {
        return new Response(
          'IG:"IG1"... data-iid="iid.1"... params_AbusePreventionHelper = [1, "tok", 1]',
          { status: 200 },
        );
      }
      if (u.includes('ttranslatev3')) {
        active++;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => {
          latches.push(resolve);
          // Auto-resolve after HOLD_MS so the test doesn't hang.
          setTimeout(resolve, HOLD_MS);
        });
        active--;
        return new Response(JSON.stringify([{ translations: [{ text: 'ok', to: 'zh-Hans' }] }]), {
          status: 200,
        });
      }
      throw new Error('unexpected ' + u);
    });
    (globalThis as any).fetch = fetchMock;

    const p = new BingFreeProvider();
    const items = Array.from({ length: BATCH_SIZE }, (_, i) => `item${i}`);
    const out = await p.translateText(items, 'zh-CN');

    expect(out).toHaveLength(BATCH_SIZE);
    expect(out.every((t) => t === 'ok')).toBe(true);
    // Peak concurrent translate fetches must not exceed CONCURRENCY=4.
    expect(peak).toBeGreaterThan(1); // confirm actual parallelism happened
    expect(peak).toBeLessThanOrEqual(4);
  });
});
