# Translation Tool

A Chrome (Manifest V3) extension that translates English → 简体中文 for:
- **Webpage text** — bilingual side-by-side on click
- **YouTube subtitles** — bilingual overlay synced with video, with caching
- **Images** — right-click → "翻译此图" → VLM identifies and translates text

Built for personal use, no telemetry, all data stays local.

## Features

- **Free out of the box** — Bing translate (with Google fallback) needs no API key
- **BYOK upgrades** — drop in DeepSeek / Kimi keys for higher quality on text and subtitles
- **Multimodal image translation** — DeepSeek-VL or Kimi Vision; one API call does both OCR and translation
- **IndexedDB cache** — 200 MB LRU, second viewing is instant and free
- **Privacy-respecting** — keys stored in chrome.storage.local; no sync to any server

## Install (Development)

```bash
pnpm install
pnpm dev        # builds to dist/ with hot reload
```

1. Open `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked" → select the `dist/` folder

## Configure

Right-click the extension icon → "Options". Configure:
- Provider per content type (webpage / subtitle / image)
- API keys for DeepSeek, Kimi, DeepSeek-VL, Kimi Vision
- Free-engine fallback order (Bing ↔ Google)
- YouTube subtitle style (font size, position, original visibility)
- Cache limit (MB)

For images, a VLM key is required (no free fallback).

## Usage

- **Webpage** — click toolbar icon or press `Alt+A`. Click again to revert.
- **YouTube** — open any video with English captions, click toolbar icon. The overlay rolls forward as you watch.
- **Image** — right-click any image → "翻译此图". A bubble appears in the image's top-right with the result.

## Architecture

Pure Chrome extension. Service Worker hosts the translation router, cache, and API calls. Content scripts handle DOM, YouTube, and image interactions.

See [docs/superpowers/specs/2026-05-19-translation-tool-design.md](docs/superpowers/specs/2026-05-19-translation-tool-design.md) for the full design, and [docs/superpowers/plans/2026-05-19-translation-tool.md](docs/superpowers/plans/2026-05-19-translation-tool.md) for the implementation plan.

## Privacy

- API keys: stored in `chrome.storage.local`, never synced
- Translated content: sent only to the provider you configured
- No analytics, no telemetry, no remote servers operated by this project
- Cache: stored in IndexedDB on your machine; cleared with the extension

## Development

```bash
pnpm test           # vitest unit tests
pnpm typecheck      # TypeScript type check
pnpm lint           # ESLint
pnpm build          # production build → dist/
```

## Project Structure

```
src/
├── background/     # Service Worker (router, cache, settings, providers)
├── content/        # Content scripts (DOM scanner, YouTube controller, image translator)
├── popup/          # Toolbar popup
├── options/        # Options page
└── shared/         # Cross-layer types and utilities
spikes/             # Throwaway investigations from Phase 1
tests/              # Unit tests (vitest)
docs/superpowers/   # Spec and plan documents
```

## Known Limitations

- Free Bing/Google endpoints are unofficial — may break if providers change them. Mitigation: fallback to BYOK LLM.
- Shadow-DOM-heavy SPAs (Reddit new, Twitter) may have partial coverage.
- YouTube videos without English captions get a "no captions" toast (we don't do ASR).
- PDF translation, manga, and DOM-less Flash content are not supported.

## License

MIT (personal use). See LICENSE.
