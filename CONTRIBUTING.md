# Contributing to Math Preview Control

Thank you for your interest in contributing to **Math Preview Control**!

## Core design principles

Before submitting a change, please keep these project principles in mind:

- **Live Preview only**: Do not alter Reading view or Source mode rendering.
- **Zero automatic note modification**: All settings and rules live in `.obsidian/plugins/math-preview-control/data.json`. Never automatically modify user Markdown files or frontmatter.
- **Obsidian Community Plugin compliance**:
  - Do not enumerate the entire vault (`vault.getMarkdownFiles()` / `vault.getFiles()`).
  - Do not use `!important` or `mjx-container` selectors in `styles.css`.
  - Keep zero external runtime dependencies (`esbuild` is the only devDependency).
- **Bilingual UI & docs**: Keep `en` and `ko` strings in `src/i18n.js`, plus `README.md` and `README.ko.md`, synchronized.

## Local development

```bash
npm install
npm run check
npm run build
```

- Source files: `src/*.js` (entry point `src/main.js`), `styles.css`
- Unit tests: `scripts/test-internals.mjs` (`npm test`)
- Metadata checks: `scripts/check.mjs`
- Production bundle: `main.js` (generated via `npm run build`)

## Reporting issues & pull requests

- For bug reports, include your Obsidian version, plugin version, active mode, and a minimal Markdown snippet that reproduces the issue.
- For pull requests, make sure `npm run build` passes cleanly and include unit tests in `scripts/test-internals.mjs` for any parser or pattern-filter changes.
