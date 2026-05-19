import { TranslationRouter } from './translation-router';
import { ProviderRegistry } from './providers/registry';
import { CacheManager } from './cache-manager';
import { SettingsStore } from './settings-store';
import { MessageBus } from './message-bus';
import { registerTranslationHandlers } from './handlers/translation-handlers';
import { BingFreeProvider } from './providers/bing-free';
import { GoogleFreeProvider } from './providers/google-free';
import { logger } from '../shared/logger';

logger.info('sw', 'Service Worker booted');

// These constructors are cheap; IndexedDB connection is opened lazily.
const settings = new SettingsStore();
const cache = new CacheManager({ maxSizeMB: 200 });
const registry = new ProviderRegistry();
const router = new TranslationRouter({ registry, cache, settings });

registry.register(new BingFreeProvider());
registry.register(new GoogleFreeProvider());

// Singleton message bus. Feature modules register their own handlers below
// and in later phases (YouTube cache in Phase 5, image fetch fallback in Phase 6).
export const bus = new MessageBus();
registerTranslationHandlers(bus, router);

bus.listen();

chrome.commands?.onCommand.addListener(async (command) => {
  if (command !== 'toggle-translate') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  await chrome.tabs.sendMessage(tab.id, { kind: 'toggle-translate-page' });
});

// Re-export shared singletons so feature modules added in later phases can attach
// their own handlers without importing the bus through a new transitive chain.
export const sharedSingletons = { settings, cache, registry, router };
