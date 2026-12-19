<div align="center">

# Math Preview Control

**English** · [한국어](./README.ko.md)

[![Obsidian Downloads](https://img.shields.io/badge/dynamic/json?style=for-the-badge&logo=obsidian&logoColor=white&color=483699&label=OBSIDIAN%20DOWNLOADS&query=%24%5B%22math-preview-control%22%5D.downloads&url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json)](https://obsidian.md/plugins?id=math-preview-control)

</div>

> **Thank you for using Math Preview Control.**  
> Every download and piece of feedback helps keep this plugin improving.

Disable or control dollar-delimited LaTeX (MathJax) previews (`$...$` and `$$...$$`) in **Live Preview** by note, folder, tag, or vault default without modifying your Markdown files or frontmatter.

## Why use Math Preview Control?

In Obsidian's default Live Preview, unescaped `$` characters—such as localization format specifiers (`%1$@`, `%2$u`), shell variables (`$HOME`), or prices (`$19`)—can trigger unintended math parsing that **merges adjacent lines/list items, breaks Markdown tables mid-row, or hides subsequent table rows**.

With Math Preview Control, you can keep non-math `$` patterns from breaking your layout automatically with **Smart Math Guard**, or turn off Live Preview math for affected notes, folders, or tags in one click—keeping tables intact, row heights stable, and raw LaTeX readable without manually escaping every `\$` in your notes.

| Before (Default Obsidian) | After (Math Preview Control) |
| --- | --- |
| ![Before: unescaped dollar signs merge list items and break a Live Preview table](./docs/assets/before-default-obsidian.png) | ![After: list items and table rows stay intact while valid LaTeX continues to render](./docs/assets/after-math-preview-control.png) |

<details>
<summary><strong>Watch demo GIFs</strong> (Mode switching · Smart Math Guard · Hover preview popover)</summary>

### Switch between 4 Live Preview modes

Toggle between **On**, **Off**, **Tables only**, and **Inline only** from the status bar, header action button, or note menu without modifying note content.

![Switching between On, Off, Tables only, and Inline only modes in Live Preview](./docs/assets/demo-modes.gif)

### Smart Math Guard

Prevent single-`$` multiline bleed and automatically skip non-math patterns (`%1$@`, `$19/mo`, `$HOME`) while valid LaTeX keeps rendering.

![Smart Math Guard preventing multiline bleed and non-math false positives](./docs/assets/demo-smart-guard.gif)

### Hover & cursor temporary preview popover

Even when Math Preview is turned off, hover over or place the cursor inside any valid LaTeX expression to inspect its rendered output in a floating popover.

![Temporary rendered math popover on hover and cursor inside raw LaTeX](./docs/assets/demo-hover-popover.gif)

</details>

## Features

- **Four Live Preview math modes**: Choose between **On** (default rendering), **Off** (disable all), **Tables only** (disable math only inside Live Preview Markdown tables), and **Inline only** (disable inline `$...$` while keeping `$$...$$` display math blocks—including inside Callouts and blockquotes—rendered).
- **Smart Math Guard & One-Click Preset Packs**: Even when Math Preview is **On**, prevents single-`$` multiline bleed (so unclosed `$` never merges list items or breaks tables) and lets you toggle 5 built-in non-math `$` preset packs (**Currency**, **Localization**, **Shell & infra**, **PHP & Perl**, and **Web frontend: Vue · Svelte · jQuery**) plus **custom non-math `$` patterns** supporting both prefixes (`$emit`, `$props`, `$state`, `$.`) and `/regex/flags` rules (`/\$[a-z]+_/i`, `/KRW\$\d+/i`). Enable optional **inline Smart Guard hints** to underline protected `$` tokens with a hover reason tooltip right inside Live Preview, along with a configurable **cursor reason floating chip** (`Mobile only` / `Always` / `Off`) for touch devices.
- **Hover / Cursor temporary math popover**: While Math Preview is disabled (`Off`, `Tables only`, or `Inline only`), hover over or place the cursor inside any valid LaTeX expression to inspect its rendered output in a floating popover—with configurable hover delay (`0` / `150` / `300 ms`), **Copy LaTeX**, one-click **Ignore `$prefix`** for false positives, inline **LaTeX syntax error hints**, and mobile keyboard/selection-toolbar collision avoidance.
- **Safe Copy for External Sharing (zero note modification)**: Run **Copy Selection / Current Note with Safe-Escaped `$`** (from the Command Palette or note menu) to copy Markdown with non-math `$` escaped to `\$` for GitHub, Notion, or Slack—without ever modifying your Obsidian note.
- **Integrated note `$` audit & safe escape (manual)**: Run **Inspect & Safe-Escape `$` in Current Note** (from the Command Palette, status bar right-click menu, or File Explorer submenu) to inspect every unescaped `$` with line numbers and classification reasons, jump to any line, and selectively escape non-math `$` characters to `\$` in a single undoable edit (`Cmd/Ctrl+Z`) for Reading view, PDF export, GitHub, and Notion compatibility. You can also run **Escape Non-Math `$` in Selection** for quick partial escapes.
- **Per-note quick toggle, session temporary toggle & inheritance chain**: Click the bottom status bar indicator (or mobile editor header button) to toggle between **On** and your preferred off mode, or **right-click the status bar** (or a note in the File Explorer) to inspect the active rule source and full inheritance chain, trigger a **session-only temporary toggle** (never saved to `data.json`; reverts when the note tab closes or on restart), or revert to the inherited rule in one click.
- **Optional read-only Frontmatter property**: Disabled by default. When enabled in settings, reads a user-authored `math-preview` property (`on`, `off`, `tables-only`, or `inline-only`) without ever writing to frontmatter.
- **Folder, file/path pattern (Glob) & tag rules**: Assign any mode to specific folders, match notes by filename/path Glob patterns (`Daily/*`, `*-changelog.md`, `Docs/**/*.md`) with configurable folder-vs-pattern priority, and configure tag rules (including nested subtags). When updating a folder rule that has existing child overrides, you can choose whether to overwrite them or keep them intact.
- **Rule search, mode filter & JSON backup/transfer**: Under **Settings → Rules & Overrides**, search rules by path, pattern, or tag, filter by mode, and export/import your rule set (with optional Smart Guard patterns & presets) as JSON using Merge or Replace mode.
- **Vault default, per-note list & bulk actions**: Set a vault-wide default mode (which also applies to newly created notes), inspect or remove individual per-note overrides in settings, or reset all overrides in one step.
- **Automatic external settings sync**: Automatically reloads synced `data.json` changes across desktop and mobile devices (Obsidian Sync, iCloud Drive, Syncthing, Git, etc.) without restarting Obsidian.
- **Automatic language detection**: Follows Obsidian's interface language by default (`Auto`), with manual options for English and Korean.
- **Zero automatic note modification**: Stores all rules and overrides in `.obsidian/plugins/math-preview-control/data.json`; never automatically edits note content or frontmatter.

## Rule priority

When multiple rules match a note, they are applied in this order:

1. **Session temporary toggle** (in-memory only, never written to `data.json`)
2. **Per-note override**
3. **Frontmatter `math-preview` property** (optional, read-only, off by default)
4. **Deepest matching folder rule** / **File or path pattern (Glob) rule** (folder wins by default; configurable in settings)
5. **Matching tag rule** (frontmatter `tags` or inline `#tags`, including nested subtags)
6. **Vault default**

## Scope

This plugin affects **Live Preview** only. It does not modify Markdown source files, and Reading view continues to render math as usual. Source mode continues to display raw Markdown.

Live Preview integration uses Obsidian's bundled HyperMD mode with `math: false` for editor tokenization, paired with a Live Preview widget synchronizer for unfocused table cells and Callout blocks. Because `hypermd` (`math: false`) is an internal integration rather than a public API, future Obsidian updates may affect its behavior.

## Installation

### Community Plugins

1. Open **Settings → Community plugins → Browse**.
2. Search for **Math Preview Control**.
3. Click **Install**, then **Enable**.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub Release.
2. Create `.obsidian/plugins/math-preview-control/` inside your vault.
3. Place all three files in that folder.
4. Reload Obsidian and enable **Math Preview Control** under **Settings → Community plugins**.

## Usage

- **Current note**: Click the status bar indicator (`Math: On` / `Math: Off`) to quick-toggle, **right-click** the status bar or File Explorer note (**Math Preview** submenu) to pick any mode, or use the Command Palette.
- **Safe copy & safe escape (manual)**: Run **Copy Selection / Current Note with Safe-Escaped $** to paste clean Markdown into GitHub, Notion, or Slack without modifying your note, or run **Inspect & Safe-Escape $ in Current Note** / **Escape Non-Math $ in Selection** to review and escape non-math `$` in one undoable step.
- **Frontmatter (optional)**: Enable **Read frontmatter property (`math-preview`)** in settings, then add `math-preview: off` (or `on`, `tables-only`, `inline-only`) to a note's frontmatter.
- **Smart Guard, preset packs & visual hints**: Toggle single-`$` multiline guard, one-click non-math `$` preset packs, inline Smart Guard hints and cursor floating chip (`Mobile only` / `Always` / `Off`), custom `$` prefixes and `/regex/` patterns, temporary popover mode, and hover delay (`0` / `150` / `300 ms`) under **Settings → Smart Guard**.
- **Folder, Glob pattern & tag rules**: Right-click any folder in the File Explorer (**Math Preview** submenu) or search, filter, manage tag chips, Glob patterns, folder rules, per-note overrides, and JSON export/import under **Settings → Rules & Overrides**.
- **Vault default & temporary toggle lifetime**: Set **Default Live Preview math mode**, temporary toggle lifetime (`tab close` / `restart`), and UI indicators under **Settings → General**.

## Data storage

All settings, folder rules, tag rules, and per-note overrides are stored locally in:

`.obsidian/plugins/math-preview-control/data.json`

Renaming or moving notes and folders within the same vault updates stored paths automatically, and deleting notes or folders removes their saved rules. No network requests or telemetry are used.

## Development

The plugin source is organized into modules under `src/` (entry point `src/main.js`) alongside `styles.css`. `esbuild.config.mjs` bundles `src/main.js` into `main.js`.

```bash
npm install
npm run check
npm run build
```

## License

[MIT](./LICENSE)
