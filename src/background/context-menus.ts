import { logger } from '../shared/logger';

// Register click listener ONCE at module load (SW gives us one shot at module-level code per lifetime).
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== 'tt-translate-image' || !tab?.id || !info.srcUrl) return;
  chrome.tabs.sendMessage(tab.id, { kind: 'context-menu-translate-image', srcUrl: info.srcUrl })
    .catch((e) => logger.warn('menu', 'sendMessage to content failed', e));
});

export function registerContextMenus(): void {
  // chrome.contextMenus.create can throw on duplicate id; wrap to ignore.
  try {
    chrome.contextMenus.create({
      id: 'tt-translate-image',
      title: '翻译此图',
      contexts: ['image'],
    });
  } catch (e) { logger.debug('menu', 'create threw (likely already exists)', e); }
}
