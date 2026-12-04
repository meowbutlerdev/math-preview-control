## Summary

- What changed and why:

## How to test

- Steps verified in Obsidian Live Preview (desktop / mobile):

## Checklist

- [ ] `npm run build` passes cleanly (`scripts/check.mjs`, `scripts/test-internals.mjs`, and `esbuild`)
- [ ] Added or updated unit tests in `scripts/test-internals.mjs` (if parser/guard/utility logic changed)
- [ ] Updated both `en` and `ko` strings in `src/i18n.js` (if UI text changed)
- [ ] Updated `README.md` / `README.ko.md` / `CHANGELOG.md` (if user-facing behavior changed)
- [ ] Followed plugin guidelines (no automatic note modification, no vault-wide file enumeration, no `!important` in `styles.css`)
