# Math Preview Control

[한국어 안내는 README.ko.md에서 볼 수 있습니다.](./README.ko.md)

Disable or control dollar-delimited LaTeX (MathJax) previews (`$...$` and `$$...$$`) in **Live Preview** by note, folder, tag, or vault default without modifying your Markdown files or frontmatter.

## Why use Math Preview Control?

In Obsidian's default Live Preview, unescaped `$` characters—such as localization format specifiers (`%1$@`, `%2$u`), shell variables (`$HOME`), or prices (`$19`)—can trigger unintended math parsing that **merges adjacent lines/list items, breaks Markdown tables mid-row, or hides subsequent table rows**.

With Math Preview Control, you can turn off Live Preview math for affected notes, folders, or tags in one click—keeping tables intact, row heights stable, and raw LaTeX readable without manually escaping every `\$` in your notes.

## Features

- **Four Live Preview math modes**: Choose between **On** (default rendering), **Off** (disable all), **Tables only** (disable math only inside Live Preview Markdown tables), and **Inline only** (disable inline `$...$` while keeping `$$...$$` display math blocks rendered).
- **Smart Math Guard**: Even when Math Preview is **On**, prevents single-`$` multiline bleed (so unclosed `$` never merges list items or breaks tables) and automatically skips common non-math `$` patterns such as currency (`$19/mo`, `$10 ~ $20`), format specifiers (`%1$@`, `%2$u`), and shell variables (`$HOME`, `${VAR}`). Both guards can be toggled independently in settings.
- **Hover / Cursor temporary math popover**: While Math Preview is disabled (`Off`, `Tables only`, or `Inline only`), hover over or place the cursor inside any valid LaTeX expression to inspect its rendered output in a floating popover.
- **Per-note quick toggle**: Toggle between **On** and your preferred off mode from the Command Palette, the bottom status bar indicator, the mobile editor header action button, or select any of the four modes from the **Math Preview** File Explorer right-click submenu.
- **Mobile header button**: Displays a quick-toggle icon in the note header action bar on mobile by default (configurable to `Mobile only`, `Always`, or `Hidden`).
- **Folder & tag rules**: Assign any mode to specific folders—via the File Explorer right-click submenu or plugin settings—and configure a tag rule mode for notes matching specified tags (including nested subtags). When updating a folder rule that has existing child overrides, you can choose whether to overwrite them or keep them intact.
- **Vault default & bulk actions**: Set a vault-wide default mode (which also applies to newly created notes) and reset per-note overrides in one step.
- **Automatic language detection**: Follows Obsidian's interface language by default (`Auto`), with manual options for English and Korean.
- **Zero note modification**: Stores all rules and overrides in `.obsidian/plugins/math-preview-control/data.json`; never edits note content or frontmatter.

## Rule priority

When multiple rules match a note, they are applied in this order:

1. **Per-note override** (highest priority)
2. **Deepest matching folder rule** (for example, `Dev/Math` overrides `Dev`)
3. **Matching tag rule** (frontmatter `tags` or inline `#tags`, including nested subtags)
4. **Vault default**

## Scope

This plugin affects **Live Preview** only. It does not modify Markdown source files, and Reading view continues to render math as usual. Source mode continues to display raw Markdown.

Live Preview integration uses Obsidian's bundled HyperMD mode with `math: false` for editor tokenization, paired with a Live Preview table-widget synchronizer for unfocused table cells. Because `hypermd` (`math: false`) is an internal integration rather than a public API, future Obsidian updates may affect its behavior.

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

- **Current note**: Click the status bar indicator (`Math: On` / `Math: Off`), right-click the note in the File Explorer (**Math Preview** submenu), or run **Toggle Math Preview for Current Note** from the Command Palette.
- **Folder rule**: Right-click any folder in the File Explorer (**Math Preview** submenu) to disable, enable, or clear a folder rule, or manage rules in plugin settings.
- **Tag rule**: Enter comma-separated tags (for example `no-math, i18n`) in plugin settings.
- **Vault default & bulk actions**: Toggle **Disable Math Preview by default** or use the bulk action buttons in plugin settings.

## Data storage

All settings, folder rules, tag rules, and per-note overrides are stored locally in:

`.obsidian/plugins/math-preview-control/data.json`

Renaming or moving notes and folders within the same vault updates stored paths automatically, and deleting notes or folders removes their saved rules. No network requests or telemetry are used.

## Development

The plugin source is in `src/main.js` and `styles.css`. `esbuild.config.mjs` bundles `src/main.js` into `main.js`.

```bash
npm install
npm run check
npm run build
```

## License

[MIT](./LICENSE)
