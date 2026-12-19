# Changelog

## 1.7.3 - 2026-12-19

- Add **regular expression exception support (`/pattern/flags`)** to **Custom non-math `$` patterns** under **Settings → Smart Guard**, alongside existing `$` prefix matching (e.g. `$emit`, `$.`, `/\$[a-z]+_/i`, `/KRW\$\d+/i`):
  - Supports `i`, `m`, `s`, `u` flags (commas and spaces inside `/regex/` literals are preserved when adding patterns) and validates against invalid syntax, empty-string matches, and bare `$` patterns with immediate feedback in Settings.
  - Applies consistently across Live Preview inline math, Markdown table cells, Callouts, hover popovers, **Note `$` Audit**, **Safe Escape**, **Safe Copy**, **Smart Guard inline visual hints** (underlining the exact regex match span), and **JSON Export / Import**.
- Expand unit tests (`scripts/test-internals.mjs`) to 31 tests covering custom regex parsing, validation guardrails, and end-to-end scanner/hint/JSON integration.

## 1.7.2 - 2026-12-16

- Add automated GitHub Release workflow (`.github/workflows/release.yml`) so version tags automatically build and attach `main.js`, `manifest.json`, and `styles.css` as release assets.
- Re-release `1.7.1` improvements with all required Obsidian Community Plugin release assets attached automatically.

## 1.7.1 - 2026-12-16

- **Bug fixes**:
  - Resolve Live Preview math widget click positions dynamically via `view.posAtDOM()` so editing lines above a widget never moves the cursor to a stale offset.
  - Render mid-line display math (`$$...$$`) under Smart Math Guard and **Inline only** mode, including hover/cursor popover support.
  - Ignore fenced code blocks inside blockquotes and Callouts (`> \`\`\``) during table, inline math, inline display math, and Smart Guard hint scanning.
  - Prune temporary session overrides on `active-leaf-change` and `file-open` when **Revert when note tab closes** is active, including when navigating away within the same tab.
  - Preserve scroll position in the **Note `$` Audit** modal across re-renders, and reset the JSON file input in **Export / Import JSON** so the same file can be re-selected.
  - Replace deprecated `workspace.activeLeaf` with `workspace.getActiveViewOfType(MarkdownView)`, localize static LaTeX syntax warning tooltips on rendered widgets, and remove redundant settings tab re-renders.
- **Callout Smart Math Guard & large-document performance**:
  - Apply **Smart Pattern Filter** (including custom `$` prefixes and preset packs) consistently inside Live Preview **Callout widgets** (`.cm-callout`) in **On** and **Tables only** modes, and preserve document order for mid-line `$$...$$` inside Callouts.
  - Cache document math scans inside the CodeMirror 6 preview `StateField` so selection-only cursor movement performs zero full-document rescans and reuses existing decorations when the cursor stays outside math spans.
  - Eliminate duplicate table-line scans, optimize block-overlap checks from `O(N × B)` to `O(N + B)`, and add an `O(1)` non-`$` fast path for cursor guard-hint lookups.
- **Architecture, CI & tests**:
  - Extract the CodeMirror 6 controller (`src/controller.js`) and table/callout DOM synchronization (`src/dom-sync.js`) from `src/main.js`, update `CONTRIBUTING.md`, and add GitHub Actions CI (`.github/workflows/ci.yml`).
  - Expand unit tests (`scripts/test-internals.mjs`) to 29 tests covering all regression fixes, Callout Smart Guard, and scan caching.

## 1.7.0 - 2026-12-09

- Add **Settings Tab Rule Search, Mode Filter & Rule JSON Export/Import** under **Settings → Rules & Overrides**:
  - Search across tag rules, file/path pattern (Glob) rules, folder rules, and per-note overrides in real time, and filter by mode (**All**, **On**, **Off**, **Tables only**, **Inline only**) without losing search input focus.
  - Open **Export / Import JSON** to copy or download your rule set as `.json` (with an optional checkbox to also include Smart Guard exception patterns & presets, unchecked by default) and import via file picker or pasted JSON with live validation and **Merge (recommended)** or **Replace** mode.
- Add **Session-Only Temporary Toggle (`data.json` unsaved)** and **Rule Inheritance Chain + One-Click Revert**:
  - Toggle the current note temporarily without writing to `data.json` via the Command Palette (**Toggle Math Preview Temporarily for Current Note (Session Only)** / **Clear Temporary Session Override**) or the status bar / File Explorer **Math Preview** menu.
  - Configure **Temporary toggle lifetime** under **Settings → General**: **Revert when note tab closes (default)** or **Keep until Obsidian restarts**.
  - View the full **inheritance chain** (e.g., `temporary (session only) → folder rule: Daily → vault default`) in the note menu and tooltips, and revert temporary or per-note overrides to the inherited rule in one click.
- Add **File / Path Pattern (Glob) Rules** under **Settings → Rules & Overrides**:
  - Match notes by filename or path patterns without folders or tags (supports `*`, `**`, `?`; e.g., `Daily/*`, `*-changelog.md`, `Docs/**/*.md`). First matching rule wins.
  - Configure **Folder vs. file/path pattern priority** (`Folder rule wins` default or `File/path pattern wins`).
- Expand unit tests (`scripts/test-internals.mjs`) to cover Glob matching, JSON export/import validation and Merge/Replace strategies, and `resolveMathStateWithChain` inheritance precedence.

## 1.6.0 - 2026-12-04

- Add **Safe Copy for External Sharing** commands (zero note modification):
  - **Copy Selection with Safe-Escaped `$` (for GitHub / Notion)** and **Copy Current Note with Safe-Escaped `$` (for GitHub / Notion)** in the Command Palette, plus **Copy with safe-escaped `$` (note unchanged)** in the status bar right-click menu and File Explorer **Math Preview** submenu.
  - Escapes only unescaped non-math `$` characters to `\$` in the copied clipboard text—skipping frontmatter, code blocks, inline code, existing `\$`, and valid LaTeX—while leaving your Obsidian note completely untouched.
- Add **One-Click Non-Math `$` Preset Packs** under **Settings → Smart Guard**:
  - Individually toggle 5 curated exception packs (**Currency & multi-currency**, **Localization & format specifiers**, **Shell & infra variables**, **PHP & Perl variables**, and **Web frontend: Vue · Svelte · jQuery**) without writing custom regexes.
  - Enabled preset packs apply consistently across Live Preview, Markdown tables, hover popovers, Note `$` Audit, Safe Escape, and Safe Copy.
- Add opt-in **Smart Guard Inline Visual Hints** under **Settings → Smart Guard**:
  - When enabled, subtly underlines non-math `$` tokens protected by Smart Math Guard in Live Preview and displays the localized skip reason on hover.
  - Includes a configurable **Cursor reason floating chip** sub-option (`Mobile only` default / `Always` / `Off`) that shows a compact floating chip above the virtual keyboard when the cursor enters a protected `$` token (auto-hidden during text selection or scroll).
- Expand unit tests (`scripts/test-internals.mjs`) to cover preset pack normalization/toggling, safe copy with presets, and Smart Guard inline hint spans.

## 1.5.0 - 2026-12-03

- Add the integrated **Inspect & Safe-Escape `$` in Current Note** modal (Command Palette, status bar right-click menu, and File Explorer **Math Preview** submenu):
  - Scans every unescaped `$` in the current note (skipping frontmatter, code blocks, inline code, and already-escaped `\$`) with line numbers, table badges, and classification reasons (valid inline/display LaTeX vs. currency, prefixed currency, format specifier, shell variable, custom prefix, or unmatched `$`).
  - Filter by **All**, **Non-math**, or **Math**, click any line number badge (`L12`) to jump directly to that line, and selectively check/uncheck non-math `$` entries before escaping them in a **single undoable step (`Cmd/Ctrl+Z`)** for Reading view, PDF export, GitHub, and Notion compatibility.
- Upgrade the **Temporary Math Preview Popover**:
  - Add configurable **Hover popover delay** (`0 ms`, `150 ms` default, `300 ms`) under **Settings → Smart Guard** to prevent flicker while sweeping across the editor.
  - Add an interactive popover action bar with **Copy LaTeX** and one-click **Ignore `$prefix`** for non-math false-positive tokens.
  - Display inline **LaTeX syntax error hints** (MathJax parse errors, unclosed/extra braces, unmatched `\left`/`\right`, trailing `\`) directly inside the popover, and highlight static syntax issues (such as a trailing `\`) on rendered math widgets even when Math Preview is **On**.
  - Improve **mobile popover ergonomics** by respecting `visualViewport` above the virtual keyboard and automatically hiding the popover when a text range is selected so it never collides with the native selection toolbar.
- Sync Live Preview **Callout widgets** (`.cm-callout`) with the active math mode by extracting raw math directly from the document (`Off` displays raw source for both inline `$` and block `$$` inside Callouts; `Inline only` displays raw inline `$` while keeping `$$` blocks rendered).
- Align Settings cards (custom `$` prefixes, tag rules, folder rules, and per-note overrides) with Obsidian's native `.setting-item` card styling so corner radius, background, padding, and borders match built-in settings cards on both desktop and mobile.
- Refactor `src/main.js` into modular source files (`constants.js`, `i18n.js`, `utils.js`, `scanner.js`, `widgets.js`, `popover.js`, `modals.js`, `settings-tab.js`, `main.js`) bundled by `esbuild`, and expand `scripts/check.mjs` and `scripts/test-internals.mjs` accordingly.

## 1.4.0 - 2026-12-03

- Redesign the plugin settings UI with a **3-tab layout** (**General** · **Smart Guard** · **Rules & Overrides** with count badges), **integrated cards** nesting folder/note override lists inside their parent cards, and **chip lists** with one-click `×` removal for custom `$` prefixes and tag rules.
- Expand **Smart Pattern Filter** to recognize prefixed multi-currency notation (`US$`, `CA$`, `AU$`, `NZ$`, `HK$`, `NT$`, `TW$`, `SG$`, `MX$`, plus digit-followed `S$`, `R$`, `C$`, `A$`, `B$`, `Z$`) across body text and Live Preview table cells.
- Add **Custom non-math `$` prefixes** under Smart Math Guard: add tokens or prefixes (e.g. `$emit`, `$props`, `$state`, `$.`) via input + chip list to skip framework or domain-specific `$` patterns in Live Preview, tables, hover popovers, and the manual Safe Escape command.
- Add **`onExternalSettingsChange()`** plus `vault` `raw` events, focus/visibility/note-switch checks, and lightweight `adapter.stat` polling on mobile and while Settings is open so `data.json` changes synced across desktop and mobile devices (Obsidian Sync, iCloud Drive, Syncthing, Git, etc.) apply automatically without restarting Obsidian.
- Display the **active rule source** (e.g. `Active: folder rule: Dev/i18n`, `Active: this note override`) at the top of the status bar right-click menu and File Explorer **Math Preview** menu on both desktop and mobile.
- Refresh the plugin settings tab immediately when note overrides or folder rules change while settings are open.
- Add `CONTRIBUTING.md` and expand unit tests to cover prefixed currencies and custom non-math `$` prefixes.

## 1.3.0 - 2026-12-02

- Add optional **read-only Frontmatter property (`math-preview`)** support (disabled by default in settings): reads `on`/`enabled`/`true`, `off`/`disabled`/`false`, `tables-only`, or `inline-only` directly from note frontmatter without ever writing to your notes.
- Add manual **Escape Non-Math `$` in Selection** command: safely escapes only unescaped non-math `$` characters in the current selection (`\$`), skipping already-escaped `\$` (including at selection boundaries), frontmatter, fenced/inline code, and valid `$...$` / `$$...$$` math expressions in a single undoable edit.
- Add **status bar right-click menu** to pick any of the four Live Preview math modes (or reset a per-note override) directly without opening the File Explorer.
- Add explicit **Set Current Note to On** and **Set Current Note to Off** commands in the Command Palette.
- Show individual saved **per-note overrides** with per-item **Remove** buttons in plugin settings.
- Support `$$...$$` display math blocks inside **Obsidian Callouts and blockquotes** (`> $$...$$` and multiline `> $$ ... > $$`) when Smart Math Guard or Inline-only mode is active.
- Expand **Smart Pattern Filter** to cover PowerShell (`$env:PATH`), PHP (`$this->prop`), lowercase shell path variables (`$home/bin`), leading-underscore variables (`$_var`), regex capture groups (`$1`, `$2`), and currency ranges (`$5 ~ $10`, `$10 - $20`, `$19.99`).
- Add zero-dependency unit tests (`scripts/test-internals.mjs`) wired into `npm run check`.

## 1.2.1 - 2026-12-02

- Lower `minAppVersion` from `1.15.1` to `1.6.2` after verifying full compatibility on Obsidian 1.6.2.

## 1.2.0 - 2026-12-02

- Add **Smart Math Guard** (enabled by default, individually configurable in settings):
  - **Prevent single-`$` multiline bleed**: Requires inline `$...$` expressions to close on the same line so unclosed dollars (such as `%1$@`) never merge adjacent list items or break Markdown tables.
  - **Ignore non-math `$` patterns**: Automatically skips common false positives including currency (`$19/mo`, `$10 ~ $20`), positional format specifiers (`%1$@`, `%2$u`), and shell variables (`$HOME`, `${VAR}`), including inside Live Preview tables.
- Add **Hover / Cursor temporary math preview popover**: Hover over or place the cursor inside a valid LaTeX expression while Math Preview is disabled (`Off`, `Tables only`, or `Inline only`) to preview the rendered result in a lightweight floating popover (`Hover & cursor`, `Mouse hover only`, `Cursor position only`, or `Off`).

## 1.1.0 - 2026-12-01

- Add granular Live Preview math modes across notes, folders, tags, and vault default:
  - **On (default rendering)**
  - **Off (disable all)**
  - **Tables only** (disable math rendering only inside Live Preview Markdown tables)
  - **Inline only** (disable inline `$...$` while keeping `$$...$$` display math blocks rendered)
- Add configurable **Quick-toggle mode** so one-click toggles switch between **On** and your preferred off mode.
- Add an editor header action toggle button (`Mobile only` by default, with `Always` and `Hidden` options) for one-tap toggling on mobile.
- Update the File Explorer **Math Preview** submenu and Command Palette commands to support all four modes.

## 1.0.2 - 2026-12-01

- Remove the custom element type selector (`mjx-container`) from `styles.css` to resolve the CSS lint warning.

## 1.0.1 - 2026-12-01

- Remove vault-wide file enumeration (`vault.getMarkdownFiles()`) in favor of direct path lookups when cleaning up stale overrides.
- Remove `!important` from `styles.css` by increasing selector specificity.
- Preserve viewport scroll anchor when toggling Math Preview on or off in Live Preview.
- Update plugin description and documentation with `MathJax` search keywords and examples of preventing broken Live Preview tables and merged lines caused by unescaped `$` characters.

## 1.0.0 - 2026-12-01

- Initial release of **Math Preview Control** (`math-preview-control`).
- Disable or toggle dollar-delimited LaTeX (MathJax) previews (`$...$` and `$$...$$`) in Live Preview without modifying note content or frontmatter.
- Support raw LaTeX display inside both regular paragraphs/blocks and Live Preview Markdown tables.
- Add File Explorer right-click **Math Preview** submenu for Markdown notes and folders, with conflict confirmation when a folder contains existing child overrides.
- Add clickable bottom status bar indicator with rule-source tooltip and visibility toggle.
- Add folder rules (deepest match wins), tag rules (frontmatter and inline tags, including nested subtags), vault default, and bulk actions.
- Add automatic Obsidian interface language detection (`Auto`, `English`, `Korean`).
