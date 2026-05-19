import { describe, expect, it } from 'vitest';
import { ProviderRegistry } from '../../src/background/providers/registry';
import type { TranslationProvider } from '../../src/background/providers/types';

const fakeBing: TranslationProvider = {
  id: 'bing',
  supports: ['text'],
  translateText: async (batch) => batch.map((t) => `[zh] ${t}`),
};

const fakeDeepSeekVL: TranslationProvider = {
  id: 'deepseek-vl',
  supports: ['image'],
  translateText: async () => { throw new Error('not supported'); },
  translateImage: async () => 'image translation result',
};

describe('ProviderRegistry', () => {
  it('registers and retrieves a provider by id', () => {
    const r = new ProviderRegistry();
    r.register(fakeBing);
    expect(r.get('bing')).toBe(fakeBing);
  });

  it('throws for unknown provider id', () => {
    const r = new ProviderRegistry();
    expect(() => r.get('nonexistent')).toThrow(/not registered/);
  });

  it('lists registered ids', () => {
    const r = new ProviderRegistry();
    r.register(fakeBing);
    r.register(fakeDeepSeekVL);
    expect(r.ids().sort()).toEqual(['bing', 'deepseek-vl']);
  });
});
