import { logger } from '../shared/logger';

// Register click listener ONCE at module load (SW gives us one shot at module-level code per lifetime).
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'tt-translate-image' || !tab?.id || !info.srcUrl) return;
  chrome.tabs.sendMessage(tab.id, { kind: 'context-menu-translate-image', srcUrl: info.srcUrl })
    .catch((e) => logger.warn('menu', 'sendMessage to content failed', e));
});

export function registerContextMenus(): void {
  // Idempotent: removeAll → create. chrome.contextMenus.create reports errors
  // via chrome.runtime.lastError (NOT a thrown exception), so the previous
  // try/catch did nothing. removeAll wipes any prior registration so we can
  // safely call create multiple times (onInstalled + onStartup + module init).
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: 'tt-translate-image',
        title: '翻译此图',
        contexts: ['image'],
      },
      () => {
        if (chrome.runtime.lastError) {
          logger.warn('menu', 'create failed', chrome.runtime.lastError.message);
        }
      },
    );
  });
}
