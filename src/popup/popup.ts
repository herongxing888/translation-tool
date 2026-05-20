import { logger } from '../shared/logger';

const btn = document.getElementById('translate') as HTMLButtonElement;
const status = document.getElementById('status') as HTMLParagraphElement;
const optionsLink = document.getElementById('options') as HTMLAnchorElement;

btn.addEventListener('click', async () => {
  btn.disabled = true;
  status.textContent = '翻译中…';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      status.textContent = '没有可用的标签页';
      return;
    }
    const resp = await chrome.tabs.sendMessage(tab.id, { kind: 'toggle-translate-page' });
    status.textContent = resp?.state === 'observing' ? '翻译启动 — 滚动页面以继续翻译' : '已还原原文';
  } catch (e) {
    logger.error('popup', 'send failed', e);
    status.textContent = '失败：' + (e instanceof Error ? e.message : String(e));
  } finally {
    btn.disabled = false;
  }
});

optionsLink.addEventListener('click', (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});
