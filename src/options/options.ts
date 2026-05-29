import { DEFAULT_SETTINGS, type Settings, type TextProviderId, type ImageProviderId } from '../shared/settings-schema';

const STORAGE_KEY = 'settings';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function deepMergeDefaults<T>(base: T, patch: unknown): T {
  if (patch === undefined || patch === null) return base;
  if (typeof base !== 'object' || base === null) return patch as T;
  if (Array.isArray(base)) return patch as T;
  const out: Record<string, unknown> = { ...(base as object) };
  for (const [k, v] of Object.entries(patch as object)) {
    out[k] = deepMergeDefaults((base as Record<string, unknown>)[k], v);
  }
  return out as T;
}

async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(STORAGE_KEY);
  return deepMergeDefaults(DEFAULT_SETTINGS, r[STORAGE_KEY] ?? {});
}

async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: s });
}

function populate(s: Settings) {
  $<HTMLSelectElement>('webpage-provider').value = s.providers.webpage;
  $<HTMLSelectElement>('subtitle-provider').value = s.providers.subtitle;
  $<HTMLSelectElement>('image-provider').value = s.providers.image;
  $<HTMLSelectElement>('fallback-primary').value = s.freeEngineFallback.primary;
  $<HTMLSelectElement>('fallback-secondary').value = s.freeEngineFallback.secondary;
  $<HTMLInputElement>('key-deepseek').value = s.apiKeys.deepseek ?? '';
  $<HTMLInputElement>('key-kimi').value = s.apiKeys.kimi ?? '';
  $<HTMLInputElement>('key-deepseek-vl').value = s.apiKeys['deepseek-vl'] ?? '';
  $<HTMLInputElement>('key-kimi-vision').value = s.apiKeys['kimi-vision'] ?? '';
  $<HTMLSelectElement>('sub-fontsize').value = s.subtitleStyle.fontSize;
  $<HTMLSelectElement>('sub-position').value = s.subtitleStyle.position;
  $<HTMLInputElement>('sub-showoriginal').checked = s.subtitleStyle.showOriginal;
  $<HTMLInputElement>('cache-size').value = String(s.cache.maxSizeMB);
  $<HTMLInputElement>('ui-floating-enabled').checked = s.ui.floatingButton.enabled;
}

function collect(): Settings {
  return {
    providers: {
      webpage: $<HTMLSelectElement>('webpage-provider').value as TextProviderId,
      subtitle: $<HTMLSelectElement>('subtitle-provider').value as TextProviderId,
      image: $<HTMLSelectElement>('image-provider').value as ImageProviderId,
    },
    apiKeys: {
      deepseek: $<HTMLInputElement>('key-deepseek').value.trim() || undefined,
      kimi: $<HTMLInputElement>('key-kimi').value.trim() || undefined,
      'deepseek-vl': $<HTMLInputElement>('key-deepseek-vl').value.trim() || undefined,
      'kimi-vision': $<HTMLInputElement>('key-kimi-vision').value.trim() || undefined,
    },
    freeEngineFallback: {
      primary: $<HTMLSelectElement>('fallback-primary').value as 'bing' | 'google-free',
      secondary: $<HTMLSelectElement>('fallback-secondary').value as 'bing' | 'google-free',
    },
    subtitleStyle: {
      fontSize: $<HTMLSelectElement>('sub-fontsize').value as 'sm' | 'md' | 'lg',
      position: $<HTMLSelectElement>('sub-position').value as 'top' | 'bottom',
      showOriginal: $<HTMLInputElement>('sub-showoriginal').checked,
    },
    cache: { maxSizeMB: Number($<HTMLInputElement>('cache-size').value) },
    ui: {
      floatingButton: {
        enabled: $<HTMLInputElement>('ui-floating-enabled').checked,
        position: storedFloatingPosition,
      },
    },
  };
}

let storedFloatingPosition = DEFAULT_SETTINGS.ui.floatingButton.position;

(async () => {
  const initial = await loadSettings();
  storedFloatingPosition = initial.ui.floatingButton.position;
  populate(initial);

  $<HTMLButtonElement>('save').addEventListener('click', async () => {
    const fresh = await loadSettings();
    storedFloatingPosition = fresh.ui.floatingButton.position;
    const s = collect();
    await saveSettings(s);
    const status = $('status');
    status.textContent = '已保存';
    setTimeout(() => { status.textContent = ''; }, 1500);
  });

  $<HTMLButtonElement>('clear-cache').addEventListener('click', async () => {
    if (!confirm('确定清空所有翻译缓存？')) return;
    await new Promise<void>((resolve) => {
      const r = indexedDB.deleteDatabase('TranslationCache');
      r.onsuccess = () => resolve();
      r.onerror = () => resolve();
      r.onblocked = () => resolve();
    });
    const status = $('status');
    status.textContent = '缓存已清空';
    setTimeout(() => { status.textContent = ''; }, 1500);
  });
})();
