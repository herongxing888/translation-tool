import { describe, expect, it, vi } from 'vitest';
import { FreeEngineFallback } from '../../src/background/providers/free-engine-fallback';
import type { TranslationProvider } from '../../src/background/providers/types';

const makeProvider = (id: string, behavior: 'ok' | 'fail'): TranslationProvider => ({
  id,
  supports: ['text'],
  translateText: vi.fn(async (b: string[]) => {
    if (behavior === 'fail') throw new Error(`${id} down`);
    return b.map((t) => `[${id}]${t}`);
  }),
});

const makeSlowProvider = (id: string, delayMs: number): TranslationProvider => ({
  id,
  supports: ['text'],
  translateText: vi.fn(async (b: string[]) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return b.map((t) => `[${id}]${t}`);
  }),
});

describe('FreeEngineFallback', () => {
  it('uses primary when primary works', async () => {
    const primary = makeProvider('bing', 'ok');
    const secondary = makeProvider('google-free', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[bing]hi');
    expect(secondary.translateText).not.toHaveBeenCalled();
  });

  it('falls back to secondary when primary throws', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[google-free]hi');
  });

  it('throws aggregated error when both fail', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'fail');
    const wrap = new FreeEngineFallback(primary, secondary);
    await expect(wrap.translateText(['hi'], 'zh-CN')).rejects.toThrow(/both .* failed/i);
  });

  it('times out slow primary and falls back to secondary', async () => {
    const primary = makeSlowProvider('bing', 200); // 200ms > 50ms timeout
    const secondary = makeProvider('google-free', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary, 50);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[google-free]hi');
  });
});
