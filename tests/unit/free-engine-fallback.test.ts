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
    const wrap = new FreeEngineFallback(primary, secondary, undefined, 50);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[google-free]hi');
  });
});

describe('FreeEngineFallback tertiary', () => {
  it('calls tertiary when both free engines fail; tertiary succeeds', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'fail');
    const tertiary = makeProvider('deepseek', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary, tertiary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[deepseek]hi');
    expect(tertiary.translateText).toHaveBeenCalled();
  });

  it('throws aggregated error mentioning all 3 providers when all fail', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'fail');
    const tertiary = makeProvider('deepseek', 'fail');
    const wrap = new FreeEngineFallback(primary, secondary, tertiary);
    await expect(wrap.translateText(['hi'], 'zh-CN')).rejects.toThrow(/all providers failed/i);
  });

  it('does NOT call tertiary when primary succeeds', async () => {
    const primary = makeProvider('bing', 'ok');
    const secondary = makeProvider('google-free', 'ok');
    const tertiary = makeProvider('deepseek', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary, tertiary);
    await wrap.translateText(['hi'], 'zh-CN');
    expect(tertiary.translateText).not.toHaveBeenCalled();
  });

  it('does NOT call tertiary when only primary fails (secondary works)', async () => {
    const primary = makeProvider('bing', 'fail');
    const secondary = makeProvider('google-free', 'ok');
    const tertiary = makeProvider('deepseek', 'ok');
    const wrap = new FreeEngineFallback(primary, secondary, tertiary);
    const out = await wrap.translateText(['hi'], 'zh-CN');
    expect(out[0]).toBe('[google-free]hi');
    expect(tertiary.translateText).not.toHaveBeenCalled();
  });
});
