import { TranslationRouter } from './translation-router';
import { ProviderRegistry } from './providers/registry';
import { CacheManager } from './cache-manager';
import { SettingsStore } from './settings-store';
import { MessageBus } from './message-bus';
import { registerTranslationHandlers } from './handlers/translation-handlers';
import { registerYouTubeCacheHandlers } from './handlers/youtube-cache-handler';
import { registerImageFetchHandler } from './handlers/image-fetch-handler';
import { registerContextMenus } from './context-menus';
import { BingFreeProvider } from './providers/bing-free';
import { GoogleFreeProvider } from './providers/google-free';
import { DeepSeekProvider } from './providers/deepseek';
import { KimiProvider } from './providers/kimi';
import { DeepSeekVLProvider } from './providers/deepseek-vl';
import { KimiVisionProvider } from './providers/kimi-vision';
import { logger } from '../shared/logger';

logger.info('sw', 'Service Worker booted');

// These constructors are cheap; IndexedDB connection is opened lazily.
const settings = new SettingsStore();
const cache = new CacheManager({ maxSizeMB: 200 });
const registry = new ProviderRegistry();
const router = new TranslationRouter({ registry, cache, settings });

async function reregisterProviders() {
  const s = await settings.get();
  // Free engines: always available, no key needed
  registry.register(new BingFreeProvider());
  registry.register(new GoogleFreeProvider());
  // LLM providers: only if key is set
  if (s.apiKeys.deepseek) registry.register(new DeepSeekProvider(s.apiKeys.deepseek));
  if (s.apiKeys.kimi) registry.register(new KimiProvider(s.apiKeys.kimi));
  if (s.apiKeys['deepseek-vl']) registry.register(new DeepSeekVLProvider(s.apiKeys['deepseek-vl']));
  if (s.apiKeys['kimi-vision']) registry.register(new KimiVisionProvider(s.apiKeys['kimi-vision']));
}

// Singleton message bus. Feature modules register their own handlers below
// and in later phases (YouTube cache in Phase 5, image fetch fallback in Phase 6).
export const bus = new MessageBus();

chrome.runtime.onInstalled.addListener(registerContextMenus);
chrome.runtime.onStartup.addListener(registerContextMenus);
// Also call once at SW boot in case neither fires (e.g., dev reload).
registerContextMenus();

reregisterProviders().then(() => {
  settings.subscribe((next, prev) => {
    const keysChanged =
      next.apiKeys.deepseek !== prev.apiKeys.deepseek ||
      next.apiKeys.kimi !== prev.apiKeys.kimi ||
      next.apiKeys['deepseek-vl'] !== prev.apiKeys['deepseek-vl'] ||
      next.apiKeys['kimi-vision'] !== prev.apiKeys['kimi-vision'];
    if (keysChanged) {
      reregisterProviders().catch((e) => logger.error('sw', 'reregister failed', e));
    }
  });

  registerTranslationHandlers(bus, router);
  registerYouTubeCacheHandlers(bus, cache);
  registerImageFetchHandler(bus);
  bus.listen();
}).catch((e) => {
  logger.error('sw', 'boot failed', e);
  // Belt-and-suspenders: also print raw so DevTools shows the actual stack
  // even if the logger's redact path strips something. The next test run will
  // confirm the real cause.
  // eslint-disable-next-line no-console
  console.error('[TT:sw] RAW boot error:', e);
});

chrome.commands?.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translate') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  await chrome.tabs.sendMessage(tab.id, { kind: 'toggle-translate-page' });
});

// Re-export shared singletons so feature modules added in later phases can attach
// their own handlers without importing the bus through a new transitive chain.
export const sharedSingletons = { settings, cache, registry, router };
