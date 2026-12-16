# Contributing to Math Preview Control

Thank you for your interest in contributing to **Math Preview Control**! Bug reports, feature suggestions, false-positive pattern examples, translations, and pull requests are all welcome.

## Ways to contribute

- **Report a bug**: Open a GitHub Issue with your Obsidian version, platform (desktop/mobile), plugin version, active math mode, and a minimal Markdown snippet that reproduces the issue.
- **Suggest a feature or `$` pattern**: Share real-world Markdown examples (e.g., currency formats, framework tokens, or broken tables) in an Issue before writing large changes so we can align on the design.
- **Submit a translation**: Help expand UI strings in `src/i18n.js` or localize documentation (`README.<lang>.md`).
- **Submit a pull request**: Fix bugs, improve tests, or implement agreed-upon features.

## Core design principles

Before submitting code, please keep these project principles in mind:

- **Live Preview only**: Do not alter Reading view or Source mode rendering unless explicitly scoped as an opt-in feature.
- **Zero automatic note modification**: All settings and rules live in `.obsidian/plugins/math-preview-control/data.json`. Never automatically edit user Markdown files or frontmatter; any note edits (such as Safe Escape) must be explicitly triggered by the user and undoable in a single step (`Cmd/Ctrl+Z`).
- **Obsidian Community Plugin compliance**:
  - Do not enumerate the entire vault (`vault.getMarkdownFiles()` / `vault.getFiles()`).
  - Do not use `!important` or custom element type selectors (such as `mjx-container`) in `styles.css`.
  - Keep zero external runtime dependencies (`esbuild` is the only devDependency) and zero telemetry or network requests.
- **Bilingual UI & docs**: Keep `en` and `ko` strings in `src/i18n.js`, plus `README.md` and `README.ko.md`, synchronized whenever user-facing text changes.

## Project structure

```text
src/
  constants.js     # Modes, preset packs, options, and default settings
  i18n.js          # Localized UI strings (en / ko) and language detection
  utils.js         # Path, tag, mode, preset, and CodeMirror editor helpers
  scanner.js       # Smart Math Guard, table/callout parsing, hints, audit & safe escape/copy
  widgets.js       # MathJax widgets and guarded Live Preview decorations
  dom-sync.js      # Table/callout raw-math overlay and DOM widget synchronization
  controller.js    # CodeMirror 6 editor extension factory and per-editor controller
  popover.js       # Temporary math preview popover and cursor GuardHintChip
  modals.js        # Confirmation modals and integrated Note $ Audit modal
  settings-tab.js  # Plugin settings UI (General / Smart Guard / Rules & Overrides)
  main.js          # Plugin lifecycle, settings persistence, commands, menus, and status bar
styles.css         # Plugin styles (no !important, mobile/desktop native card support)
scripts/
  check.mjs        # Metadata consistency and syntax checks for all src/*.js modules
  test-internals.mjs # Zero-dependency unit tests for parser/guard/audit logic
esbuild.config.mjs # Production/dev bundler (outputs main.js)
```

## Local development & testing

1. Fork and clone the repository, then install `esbuild`:

```bash
npm install
```

2. Run checks and unit tests:

```bash
npm run check
npm test
```

3. Build the production bundle (`main.js`):

```bash
npm run build
```

4. Test inside a local Obsidian vault:
   - Copy `main.js`, `manifest.json`, and `styles.css` into `<your-vault>/.obsidian/plugins/math-preview-control/` (or symlink the folder during development with `npm run dev`).
   - Reload Obsidian (or disable and re-enable the plugin) and verify behavior in Live Preview on desktop and, if applicable, mobile.

## Pull request guidelines

- Keep pull requests focused on a single bug fix or feature.
- Add or update unit tests in `scripts/test-internals.mjs` for any changes to `src/scanner.js` or `src/utils.js`.
- Update `src/i18n.js` (`en` and `ko`) and `README.md` / `README.ko.md` if you add or change user-facing options or commands.
- Make sure `npm run build` passes cleanly before opening the PR.
- In your PR description, briefly explain **what** changed, **why**, and **how you tested it**.

## Community guidelines

Please be respectful, constructive, and patient in issues and pull requests. We are all here to make working with Markdown and LaTeX in Obsidian smoother.
