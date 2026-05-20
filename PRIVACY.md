# Translation Tool · Privacy Policy

Last updated: 2026-05-19

## What we collect

**Nothing on our servers.** This extension has no backend operated by the developer.

## What is sent off your device

When you translate content, the following is sent **only to the translation provider you configured**:

| Content type | Provider candidates |
|---|---|
| Webpage text | Bing, Google, DeepSeek, Kimi |
| YouTube subtitles | Bing, Google, DeepSeek, Kimi |
| Images | DeepSeek-VL, Kimi Vision |

The chosen provider sees the text or image you ask it to translate. Their data handling policies apply.

If you use the default Bing or Google free endpoints, no API key is sent; the endpoint is invoked anonymously.

## What stays on your device

- Translation cache (IndexedDB, up to 200 MB by default)
- API keys (chrome.storage.local — not synced to any cloud account)
- Settings

## What we never do

- We do not collect analytics or telemetry
- We do not operate any servers
- We do not transmit data to anyone other than your chosen translation provider
- We do not share your API keys

## Permissions explanation

- `storage` — save your settings and API keys locally
- `contextMenus` — add the "翻译此图" right-click option
- `activeTab` — read the current tab's URL when you click the toolbar icon
- `scripting` — backup channel to inject content scripts when the static manifest scripts aren't yet active
- `host_permissions: <all_urls>` — required to translate text on any webpage you visit

## Contact

This is a personal-use extension. For issues, file an issue at the repository.
