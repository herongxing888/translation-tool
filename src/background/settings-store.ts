import { DEFAULT_SETTINGS, type Settings } from '../shared/settings-schema';
import { logger } from '../shared/logger';

const STORAGE_KEY = 'settings';

type Subscriber = (next: Settings, prev: Settings) => void;

export class SettingsStore {
  private cached: Settings | null = null;
  private subscribers: Subscriber[] = [];

  constructor() {
    chrome.storage.onChanged.addListener((changes, area?: string) => {
      if ((area !== undefined && area !== 'local') || !changes[STORAGE_KEY]) return;
      const prev = (changes[STORAGE_KEY].oldValue as Settings) ?? DEFAULT_SETTINGS;
      const next = (changes[STORAGE_KEY].newValue as Settings) ?? DEFAULT_SETTINGS;
      this.cached = next;
      this.subscribers.forEach((s) => {
        try { s(next, prev); } catch (e) { logger.error('settings', 'subscriber threw', e); }
      });
    });
  }

  async get(): Promise<Settings> {
    if (this.cached) return this.cached;
    const raw = await chrome.storage.local.get(STORAGE_KEY);
    this.cached = mergeDeep(DEFAULT_SETTINGS, raw[STORAGE_KEY] ?? {});
    return this.cached;
  }

  async update(patch: DeepPartial<Settings>): Promise<void> {
    const current = await this.get();
    const next = mergeDeep(current, patch);
    await chrome.storage.local.set({ [STORAGE_KEY]: next });
    this.cached = next;
  }

  subscribe(cb: Subscriber): () => void {
    this.subscribers.push(cb);
    return () => {
      this.subscribers = this.subscribers.filter((s) => s !== cb);
    };
  }
}

type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

function mergeDeep<T>(base: T, patch: DeepPartial<T>): T {
  if (patch === undefined || patch === null) return base;
  if (typeof base !== 'object' || base === null) return patch as T;
  if (Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as object) };
  for (const [k, v] of Object.entries(patch as object)) {
    out[k] = mergeDeep((base as Record<string, unknown>)[k], v as never);
  }
  return out as T;
}
