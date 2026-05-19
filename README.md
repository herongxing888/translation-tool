# Translation Tool

Chrome extension: English → 简体中文 translation for webpages, images, and YouTube subtitles.

## Development

```bash
pnpm install
pnpm dev      # builds to dist/ with HMR
pnpm test     # vitest
pnpm build    # production build
```

Load the extension from `dist/` via `chrome://extensions` (Developer mode → Load unpacked).

See `docs/superpowers/specs/` for design and `docs/superpowers/plans/` for implementation plans.
