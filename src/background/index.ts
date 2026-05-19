import { TranslationRouter } from './translation-router';
import { ProviderRegistry } from './providers/registry';
import { CacheManager } from './cache-manager';
import { SettingsStore } from './settings-store';
import { MessageBus } from './message-bus';
import { registerTranslationHandlers } from './handlers/translation-handlers';
import { logger } from '../shared/logger';

logger.info('sw', 'Service Worker booted');

// These constructors are cheap; IndexedDB connection is opened lazily.
const settings = new SettingsStore();
const cache = new CacheManager({ maxSizeMB: 200 });
const registry = new ProviderRegistry();
const router = new TranslationRouter({ registry, cache, settings });

// Singleton message bus. Feature modules register their own handlers below
// and in later phases (YouTube cache in Phase 5, image fetch fallback in Phase 6).
export const bus = new MessageBus();
registerTranslationHandlers(bus, router);

// Providers are registered in Phase 3 (Bing) and Phase 4 (LLMs, VLMs).

bus.listen();

// Re-export shared singletons so feature modules added in later phases can attach
// their own handlers without importing the bus through a new transitive chain.
export const sharedSingletons = { settings, cache, registry, router };
