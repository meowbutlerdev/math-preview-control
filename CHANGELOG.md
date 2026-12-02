# Changelog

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
