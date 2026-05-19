import { describe, expect, it, beforeEach, vi } from 'vitest';
import { SettingsStore } from '../../src/background/settings-store';
import { DEFAULT_SETTINGS } from '../../src/shared/settings-schema';

function mockStorage(initial: Record<string, unknown> = {}) {
  const state = { ...initial };
  const listeners: Array<(changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => void> = [];
  (globalThis as any).chrome = {
    storage: {
      local: {
        get: vi.fn(async (key: string | null) =>
          key === null ? { ...state } : { [key]: state[key] },
        ),
        set: vi.fn(async (obj: Record<string, unknown>) => {
          const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: state[k], newValue: v };
            state[k] = v;
          }
          listeners.forEach((l) => l(changes));
        }),
      },
      onChanged: { addListener: (fn: any) => listeners.push(fn) },
    },
  };
  return state;
}

describe('SettingsStore', () => {
  beforeEach(() => { mockStorage(); });

  it('returns defaults when storage is empty', async () => {
    const store = new SettingsStore();
    const s = await store.get();
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it('persists patch and merges over defaults', async () => {
    const store = new SettingsStore();
    await store.update({ subtitleStyle: { fontSize: 'lg', position: 'top', showOriginal: false } });
    const s = await store.get();
    expect(s.subtitleStyle.fontSize).toBe('lg');
    expect(s.providers.webpage).toBe('bing'); // unchanged default preserved
  });

  it('round-trips apiKeys', async () => {
    const store = new SettingsStore();
    await store.update({ apiKeys: { deepseek: 'sk-test-123' } });
    const s = await store.get();
    expect(s.apiKeys.deepseek).toBe('sk-test-123');
  });

  it('notifies subscribers on change', async () => {
    const store = new SettingsStore();
    const cb = vi.fn();
    store.subscribe(cb);
    await store.update({ cache: { maxSizeMB: 100 } });
    expect(cb).toHaveBeenCalled();
  });
});
