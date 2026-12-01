# Changelog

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
