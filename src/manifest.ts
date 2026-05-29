import { defineManifest } from '@crxjs/vite-plugin';
import pkg from '../package.json';

export default defineManifest({
  manifest_version: 3,
  name: 'Translation Tool',
  version: pkg.version,
  description: 'English → 简体中文 网页/图片/YouTube 字幕翻译',
  permissions: ['storage', 'contextMenus', 'activeTab', 'scripting'],
  host_permissions: ['<all_urls>'],
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['src/content/index.ts'],
      css: ['src/content/styles/webpage-bilingual.css'],
      run_at: 'document_idle',
    },
    {
      matches: ['*://*.youtube.com/*'],
      js: ['src/content/youtube/controller.ts'],
      css: ['src/content/styles/youtube-overlay.css'],
      run_at: 'document_idle',
    },
  ],
  action: {
    default_popup: 'src/popup/popup.html',
    default_icon: {
      '16': 'icons/16.png',
      '48': 'icons/48.png',
      '128': 'icons/128.png',
    },
  },
  options_page: 'src/options/options.html',
  icons: {
    '16': 'icons/16.png',
    '48': 'icons/48.png',
    '128': 'icons/128.png',
  },
  commands: {
    'toggle-translate': {
      suggested_key: { default: 'Alt+A' },
      description: '翻译/还原当前网页',
    },
  },
  web_accessible_resources: [
    {
      resources: ['icons/16.png', 'icons/48.png', 'icons/128.png'],
      matches: ['<all_urls>'],
    },
  ],
});
