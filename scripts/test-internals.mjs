import assert from 'node:assert/strict';
import Module from 'node:module';
import { createRequire } from 'node:module';

// Minimal stubs for Obsidian & CodeMirror modules so we can test pure helper functions in Node.
class StubTFile {
  constructor(path) {
    this.path = path;
    this.extension = path.split('.').pop() || '';
    this.basename = path.split('/').pop()?.replace(/\.md$/i, '') || path;
  }
}
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'obsidian') {
    return {
      Plugin: class Plugin {},
      PluginSettingTab: class PluginSettingTab {},
      Setting: class Setting {},
      Notice: class Notice {},
      Modal: class Modal {},
      Menu: class Menu {},
      MarkdownView: class MarkdownView {},
      TFile: StubTFile,
      TFolder: class TFolder {},
      Platform: { isMobile: false },
      normalizePath: (p) => String(p).replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '') || '.',
      setIcon: () => {},
      loadMathJax: async () => {},
      renderMath: () => ({}),
      finishRenderMath: async () => {},
      editorInfoField: {},
      editorLivePreviewField: {},
    };
  }
  if (request === '@codemirror/state') {
    return {
      Compartment: class Compartment { of(x) { return x; } },
      Prec: { high: (x) => x },
      StateField: { define: (spec) => spec },
    };
  }
  if (request === '@codemirror/language') {
    return {
      StreamLanguage: { define: (mode) => mode },
      ensureSyntaxTree: () => null,
    };
  }
  if (request === '@codemirror/view') {
    return {
      Decoration: { none: [], replace: () => ({ range: () => ({}) }), set: (d) => d },
      EditorView: { decorations: { from: () => ({}) } },
      ViewPlugin: { fromClass: (cls) => cls },
      WidgetType: class WidgetType {},
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const require = createRequire(import.meta.url);
const MathPreviewControlPlugin = require('../src/main.js');
const { createMathPreviewField } = require('../src/widgets.js');
const { _internals } = MathPreviewControlPlugin;
Module._load = originalLoad;

function makeDoc(text) {
  const lines = text.split('\n');
  let offset = 0;
  const lineObjs = lines.map((lineText, idx) => {
    const obj = { number: idx + 1, from: offset, to: offset + lineText.length, text: lineText };
    offset += lineText.length + 1;
    return obj;
  });
  return {
    length: text.length,
    lines: lineObjs.length,
    line(n) {
      return lineObjs[n - 1];
    },
    lineAt(pos) {
      for (const l of lineObjs) {
        if (pos >= l.from && pos <= l.to) return l;
      }
      return lineObjs[lineObjs.length - 1];
    },
  };
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

// 1. Frontmatter math-preview parsing
test('parseFrontmatterMathMode handles booleans, aliases, and invalid values', () => {
  assert.equal(_internals.parseFrontmatterMathMode(true), 'enabled');
  assert.equal(_internals.parseFrontmatterMathMode(false), 'disabled');
  assert.equal(_internals.parseFrontmatterMathMode('on'), 'enabled');
  assert.equal(_internals.parseFrontmatterMathMode('Enabled'), 'enabled');
  assert.equal(_internals.parseFrontmatterMathMode('off'), 'disabled');
  assert.equal(_internals.parseFrontmatterMathMode('  DISABLED '), 'disabled');
  assert.equal(_internals.parseFrontmatterMathMode('tables-only'), 'tables-only');
  assert.equal(_internals.parseFrontmatterMathMode('tables'), 'tables-only');
  assert.equal(_internals.parseFrontmatterMathMode('inline-only'), 'inline-only');
  assert.equal(_internals.parseFrontmatterMathMode('inline'), 'inline-only');
  assert.equal(_internals.parseFrontmatterMathMode('unknown'), null);
  assert.equal(_internals.parseFrontmatterMathMode(123), null);
  assert.equal(_internals.parseFrontmatterMathMode(null), null);
});

// 2. Callout / Blockquote display math blocks
test('findDisplayMathBlocks parses top-level and callout/blockquote $$ blocks', () => {
  const md = [
    '> [!note] Formula',
    '> $$E = mc^2$$',
    '>',
    '> $$',
    '> a^2 + b^2',
    '> = c^2',
    '> $$',
    '',
    '$$',
    '\\sum_{i=1}^n i',
    '$$',
  ].join('\n');
  const blocks = _internals.findDisplayMathBlocks(makeDoc(md));
  assert.equal(blocks.length, 3);

  assert.equal(blocks[0].tex, 'E = mc^2');
  assert.equal(blocks[0].inBlockquote, true);
  assert.equal(blocks[0].isMultiline, false);
  assert.equal(md.slice(blocks[0].from, blocks[0].to), '$$E = mc^2$$');

  assert.equal(blocks[1].tex, 'a^2 + b^2\n= c^2');
  assert.equal(blocks[1].inBlockquote, true);
  assert.equal(blocks[1].isMultiline, true);

  assert.equal(blocks[2].tex, '\\sum_{i=1}^n i');
  assert.equal(blocks[2].inBlockquote, false);
  assert.equal(blocks[2].isMultiline, true);
});

test('findDisplayMathBlocks does not swallow text outside blockquote when unclosed', () => {
  const md = [
    '> $$',
    '> x + y',
    '',
    'Normal paragraph',
    '$$',
  ].join('\n');
  const blocks = _internals.findDisplayMathBlocks(makeDoc(md));
  assert.equal(blocks.length, 0);
});

// 3. Smart Pattern Filter enhancements
test('findInlineMathInLine skips expanded non-math patterns while keeping valid LaTeX', () => {
  const cases = [
    ['Price is $5 ~ $10 and formula is $x^2$.', ['x^2']],
    ['Range $10 - $20 or $19.99 plus $a + b$.', ['a + b']],
    ['Use $env:PATH, $this->id, $home/bin, $_tmp with $\\alpha$.', ['\\alpha']],
    ['Regex replace ($1) and $2, then compute $1 + 2$.', ['1 + 2']],
    ['Format %1$@ and %2$u stay literal.', []],
    ['Valid math $x$, $x_1$, $sin(x)$, $1 + 2$ all render.', ['x', 'x_1', 'sin(x)', '1 + 2']],
  ];

  for (const [line, expectedTex] of cases) {
    const matches = _internals.findInlineMathInLine(line, 0, true).map((m) => m.tex);
    assert.deepEqual(matches, expectedTex, `Failed on line: ${line}`);
  }
});

// 4. Safe Escape Selection command
test('escapeNonMathDollarsInSelection escapes non-math $ and never double-escapes \\$', () => {
  const line = 'Price is \\$10, plan is $19/mo, env $HOME, format %1$@, math $x^2$.';
  const res = _internals.escapeNonMathDollarsInSelection(line, 0, line.length);
  assert.equal(res.count, 3);
  assert.equal(
    res.text,
    'Price is \\$10, plan is \\$19/mo, env \\$HOME, format %1\\$@, math $x^2$.',
  );
});

test('escapeNonMathDollarsInSelection respects backslash before selection start boundary', () => {
  const line = 'Already escaped \\$10 here';
  const dollarIdx = line.indexOf('$');
  const res = _internals.escapeNonMathDollarsInSelection(line, dollarIdx, line.length);
  assert.equal(res.count, 0);
  assert.equal(res.text, '$10 here');
});

test('escapeNonMathDollarsInSelection handles even backslashes (\\\\$)', () => {
  const line = 'Literal backslash \\\\$20/mo';
  const res = _internals.escapeNonMathDollarsInSelection(line, 0, line.length);
  assert.equal(res.count, 1);
  assert.equal(res.text, 'Literal backslash \\\\\\$20/mo');
});

test('escapeNonMathDollarsInSelection protects frontmatter, code, and display/inline math', () => {
  const doc = [
    '---',
    'title: $100 note',
    '---',
    'Inline code `$HOME` and raw $HOME and valid $x^2$ and $$a+b$$.',
    '```sh',
    'echo $HOME',
    '```',
    '> $$',
    '> y = mx + b',
    '> $$',
    'Costs $5 ~ $10 total.',
  ].join('\n');

  const res = _internals.escapeNonMathDollarsInSelection(doc, 0, doc.length);
  assert.equal(res.count, 3);
  assert.equal(
    res.text,
    [
      '---',
      'title: $100 note',
      '---',
      'Inline code `$HOME` and raw \\$HOME and valid $x^2$ and $$a+b$$.',
      '```sh',
      'echo $HOME',
      '```',
      '> $$',
      '> y = mx + b',
      '> $$',
      'Costs \\$5 ~ \\$10 total.',
    ].join('\n'),
  );
});

// 5. v1.4.0 Prefixed currency & custom non-math $ prefixes
test('parseCustomIgnorePatterns normalizes prefixes and rejects bare $ delimiters', () => {
  assert.deepEqual(
    _internals.parseCustomIgnorePatterns('emit, $props, $, $$, $., $emit,  state '),
    ['$.', '$emit', '$props', '$state'],
  );
  assert.deepEqual(_internals.parseCustomIgnorePatterns([]), []);
});

test('findInlineMathInLine and table cells skip prefixed currencies while preserving math', () => {
  const bodyCases = [
    ['환율 표기: US$와 HK$를 함께 사용', []],
    ['가격 비교: US$100 기준과 CA$ 환율', []],
    ['Singapore S$30 and Brazil R$50 plus $x + S$', ['x + S']],
    ['Valid math $A + B$ and $S$ still render.', ['A + B', 'S']],
  ];
  for (const [line, expectedTex] of bodyCases) {
    const matches = _internals.findInlineMathInLine(line, 0, true).map((m) => m.tex);
    assert.deepEqual(matches, expectedTex, `Failed prefixed currency line: ${line}`);
  }

  const cellDetails = _internals.extractMathSpanDetailsFromCell('US$100/HK$500 and $x^2$');
  assert.equal(cellDetails.length, 2);
  assert.equal(cellDetails[0].isFalsePositive, true);
  assert.equal(cellDetails[1].isFalsePositive, false);
});

test('custom non-math $ prefixes work across inline math, tables, and safe escape', () => {
  const custom = _internals.parseCustomIgnorePatterns('$emit, $props, $state, $derived, $.');

  assert.deepEqual(
    _internals.findInlineMathInLine('Vue의 $emit/$props 전달 방식과 $x^2$', 0, true, custom).map((m) => m.tex),
    ['x^2'],
  );
  assert.deepEqual(
    _internals.findInlineMathInLine('Svelte 5의 $state·$derived 비교', 0, true, custom).map((m) => m.tex),
    [],
  );
  assert.deepEqual(
    _internals.findInlineMathInLine('jQuery 메서드: $.ajax/$.get/$.post', 0, true, custom).map((m) => m.tex),
    [],
  );

  const tableDetails = _internals.extractMathSpanDetailsFromCell('$emit/$props', custom);
  assert.equal(tableDetails.length, 1);
  assert.equal(tableDetails[0].isFalsePositive, true);

  const escaped = _internals.escapeNonMathDollarsInSelection(
    'Use $emit/$props and $.ajax/$.get with $E=mc^2$',
    0,
    47,
    custom,
  );
  assert.equal(escaped.count, 4);
  assert.equal(escaped.text, 'Use \\$emit/\\$props and \\$.ajax/\\$.get with $E=mc^2$');
});

// 6. v1.5.0 Integrated Note $ Audit & Selective Safe Escape
test('inspectNoteDollars classifies math, non-math reasons, tables, and skips code/frontmatter/escaped', () => {
  const doc = [
    '---',
    'price: $100',
    '---',
    'Code `$HOME` and already escaped \\$20 stay skipped.',
    'Cost is $19/mo and US$100, format %1$@, env $HOME, custom $emit.',
    '| Col | Val |',
    '| --- | --- |',
    '| Price | $5 ~ $10 |',
    'Valid inline $x^2$ and display:',
    '$$',
    'E = mc^2',
    '$$',
  ].join('\n');

  const custom = _internals.parseCustomIgnorePatterns('$emit');
  const report = _internals.inspectNoteDollars(doc, custom);

  assert.equal(report.inlineMathCount, 1);
  assert.equal(report.displayMathCount, 1);
  assert.equal(report.nonMathCount, 7);
  assert.equal(report.total, 9);

  const nonMathItems = report.items.filter((i) => i.kind === 'non-math');
  assert.deepEqual(
    nonMathItems.map((i) => i.reason),
    [
      'currency',
      'prefixed-currency',
      'format-specifier',
      'shell-variable',
      'custom-prefix',
      'currency',
      'currency',
    ],
  );
  assert.equal(nonMathItems[5].inTable, true);
  assert.equal(nonMathItems[6].inTable, true);
  assert.equal(nonMathItems[0].inTable, false);
});

test('applyEscapePositions selectively escapes only chosen offsets and returns minimal single-edit range', () => {
  const doc = 'A $19/mo B $HOME C %1$@ D $x^2$';
  const report = _internals.inspectNoteDollars(doc, []);
  const nonMath = report.items.filter((i) => i.kind === 'non-math');
  assert.equal(nonMath.length, 3);

  // Escape only the 1st and 3rd non-math $, leaving $HOME unescaped.
  const applied = _internals.applyEscapePositions(doc, [nonMath[2].escapePos, nonMath[0].escapePos]);
  assert.equal(applied.count, 2);
  assert.equal(applied.text, 'A \\$19/mo B $HOME C %1\\$@ D $x^2$');
  assert.equal(
    doc.slice(0, applied.rangeFrom) + applied.replacement + doc.slice(applied.rangeTo),
    applied.text,
  );
});

// 7. v1.5.0 Popover UX helpers (hover delay, custom prefix candidate, LaTeX syntax error hints)
test('normalizeHoverDelay validates 0/150/300 options and falls back to 150', () => {
  assert.equal(_internals.normalizeHoverDelay(0), 0);
  assert.equal(_internals.normalizeHoverDelay('0'), 0);
  assert.equal(_internals.normalizeHoverDelay(150), 150);
  assert.equal(_internals.normalizeHoverDelay('300'), 300);
  assert.equal(_internals.normalizeHoverDelay(999), 150);
  assert.equal(_internals.normalizeHoverDelay(null), 150);
});

test('extractCustomPrefixCandidate suggests framework tokens while skipping valid math', () => {
  assert.equal(_internals.extractCustomPrefixCandidate('emit("click")'), '$emit');
  assert.equal(_internals.extractCustomPrefixCandidate('.ajax(url)'), '$.');
  assert.equal(_internals.extractCustomPrefixCandidate('store.count 와 $store.total'), '$store');
  assert.equal(_internals.extractCustomPrefixCandidate('store[0]'), '$store');
  assert.equal(_internals.extractCustomPrefixCandidate('store와'), '$store');
  assert.equal(_internals.extractCustomPrefixCandidate('emit("click")', ['$emit']), null);
  assert.equal(_internals.extractCustomPrefixCandidate('x^2 + y^2'), null);
  assert.equal(_internals.extractCustomPrefixCandidate('\\frac{1}{2}'), null);
  assert.equal(_internals.extractCustomPrefixCandidate('sin(x)'), null);
});

test('detectLatexSyntaxError catches brace, left/right, and trailing backslash errors without false positives', () => {
  assert.equal(_internals.detectLatexSyntaxError('\\frac{1}{2} + \\left(x\\right)'), null);
  assert.equal(_internals.detectLatexSyntaxError('\\{a, b\\} \\\\ c'), null);
  assert.equal(_internals.detectLatexSyntaxError('\\frac{1}{2')?.code, 'unclosed-brace');
  assert.equal(_internals.detectLatexSyntaxError('x + y}')?.code, 'extra-brace');
  assert.equal(_internals.detectLatexSyntaxError('\\left( x + y )')?.code, 'left-right-mismatch');
  assert.equal(_internals.detectLatexSyntaxError('x + \\')?.code, 'trailing-backslash');
});

test('findCalloutMathNearLine extracts block and inline raw math from Live Preview callouts', () => {
  const md = [
    'Intro paragraph',
    '',
    '> [!note] Callout Formula',
    '> Inline $a + b$ here',
    '> $$E = mc^2$$',
    '> $$',
    '> x^2 + y^2',
    '> $$',
    '',
    'After callout',
  ].join('\n');
  const parsed = _internals.findCalloutMathNearLine(makeDoc(md), 3);
  assert.ok(parsed);
  assert.deepEqual(parsed.inlines, ['$a + b$']);
  assert.deepEqual(parsed.blocks, ['$$E = mc^2$$', '$$\nx^2 + y^2\n$$']);
});

// 8. v1.6.0 Preset Packs, Safe Copy with Presets, and Smart Guard Inline Visual Hints
test('normalizePatternPresets and getEffectiveCustomPatterns expand enabled preset packs', () => {
  const defaults = _internals.normalizePatternPresets({});
  assert.deepEqual(defaults, {
    currency: true,
    localization: true,
    shell: true,
    phpPerl: true,
    frontend: false,
  });

  const withFrontend = _internals.getEffectiveCustomPatterns([], { ...defaults, frontend: true });
  assert.ok(withFrontend.includes('$emit'));
  assert.ok(withFrontend.includes('$state'));
  assert.ok(withFrontend.includes('$.'));
  assert.ok(withFrontend.includes('$_GET'));

  const withoutPhp = _internals.getEffectiveCustomPatterns([], { ...defaults, phpPerl: false });
  assert.ok(!withoutPhp.includes('$_GET'));
});

test('toggling preset packs controls non-math filtering across inline math and safe escape/copy', () => {
  const line = 'Use $emit/$props and $.ajax/$.get with $x^2$';
  // Frontend preset OFF by default: $emit/$props is treated as inline math.
  assert.equal(_internals.findInlineMathInLine(line, 0, true, [], { frontend: false }).length, 3);
  // Frontend preset ON: only $x^2$ stays inline math, and safe escape/copy escapes all 4 framework $.
  assert.deepEqual(
    _internals.findInlineMathInLine(line, 0, true, [], { frontend: true }).map((m) => m.tex),
    ['x^2'],
  );
  const safeCopy = _internals.escapeNonMathDollarsInSelection(
    line,
    0,
    line.length,
    [],
    { frontend: true },
  );
  assert.equal(safeCopy.count, 4);
  assert.equal(safeCopy.text, 'Use \\$emit/\\$props and \\$.ajax/\\$.get with $x^2$');

  // Disabling currency preset lets currency-like spans be treated without currency skip.
  const priceLine = 'Compare US$100/HK$ today';
  assert.deepEqual(
    _internals.findInlineMathInLine(priceLine, 0, true, [], { currency: true }),
    [],
  );
  assert.equal(
    _internals.findInlineMathInLine(priceLine, 0, true, [], { currency: false }).length,
    1,
  );
});

test('findGuardedNonMathHints returns exact spans and reasons while skipping frontmatter, code, tables, and math', () => {
  const md = [
    '---',
    'budget: $100',
    '---',
    'Code `$HOME` and escaped \\$20 are ignored.',
    'Cost $19/mo, US$100, %1$@, $HOME, $emit, and valid $x^2$.',
    '| Col | Val |',
    '| --- | --- |',
    '| Cell | $19/mo |',
    '```sh',
    'echo $HOME',
    '```',
  ].join('\n');

  const doc = makeDoc(md);
  const blocks = _internals.findDisplayMathBlocks(doc);
  const hints = _internals.findGuardedNonMathHints(doc, blocks, [], { frontend: true });

  assert.equal(hints.length, 5);
  assert.deepEqual(
    hints.map((h) => [md.slice(h.from, h.to), h.reason]),
    [
      ['$19/mo', 'currency'],
      ['US$100', 'prefixed-currency'],
      ['%1$@', 'format-specifier'],
      ['$HOME', 'shell-variable'],
      ['$emit', 'custom-prefix'],
    ],
  );

  // Cursor inside $19/mo and %1$@ finds the exact hint; cursor inside $x^2$ returns null.
  const hitCurrency = _internals.findGuardedNonMathHintAtPosition(
    doc,
    md.indexOf('$19/mo') + 2,
    [],
    { frontend: true },
  );
  assert.equal(hitCurrency?.reason, 'currency');

  const hitFormat = _internals.findGuardedNonMathHintAtPosition(
    doc,
    md.indexOf('%1$@') + 2,
    [],
    { frontend: true },
  );
  assert.equal(hitFormat?.reason, 'format-specifier');

  const hitMath = _internals.findGuardedNonMathHintAtPosition(
    doc,
    md.indexOf('$x^2$') + 2,
    [],
    { frontend: true },
  );
  assert.equal(hitMath, null);
});

// 9. v1.7.0 Glob pattern rules, JSON Export/Import, and Rule Inheritance Chain
test('normalizeGlobPattern, normalizeGlobRules, matchGlobPattern, and findMatchingGlobRule handle glob patterns accurately', () => {
  assert.equal(_internals.normalizeGlobPattern('  /Daily\\*.md  '), 'Daily/*.md');
  assert.equal(_internals.normalizeGlobPattern('  '), '');

  const rules = _internals.normalizeGlobRules([
    { pattern: 'Daily/*', mode: 'disabled' },
    { pattern: 'daily/*', mode: 'tables-only' },
    { pattern: '*-changelog.md', mode: 'tables-only' },
    { pattern: 'Docs/**/*.md', mode: 'inline-only' },
    { pattern: 'Notes/202?-summary.md', mode: 'disabled' },
    { pattern: '', mode: 'disabled' },
    { pattern: 'Bad/*', mode: 'invalid-mode' },
  ]);
  assert.equal(rules.length, 4);

  assert.equal(_internals.matchGlobPattern('Daily/2026-12-09.md', 'Daily/*'), true);
  assert.equal(_internals.matchGlobPattern('Daily/sub/2026-12-09.md', 'Daily/*'), false);
  assert.equal(_internals.matchGlobPattern('Docs/a.md', 'Docs/**/*.md'), true);
  assert.equal(_internals.matchGlobPattern('Docs/sub/deep/a.md', 'Docs/**/*.md'), true);
  assert.equal(_internals.matchGlobPattern('Other/Docs/a.md', 'Docs/**/*.md'), false);

  assert.equal(_internals.matchGlobPattern('2026-CHANGELOG.md', '*-changelog.md'), true);
  assert.equal(_internals.matchGlobPattern('Releases/v1.7-changelog.md', '*-changelog.md'), true);
  assert.equal(_internals.matchGlobPattern('Releases/changelog.md', '*-changelog.md'), false);

  assert.equal(_internals.matchGlobPattern('Notes/2026-summary.md', 'Notes/202?-summary.md'), true);
  assert.equal(_internals.matchGlobPattern('Notes/20260-summary.md', 'Notes/202?-summary.md'), false);
  assert.equal(_internals.matchGlobPattern('Price (USD)+1.md', 'Price (USD)+1.md'), true);

  const firstMatch = _internals.findMatchingGlobRule('Daily/2026-changelog.md', rules);
  assert.equal(firstMatch?.pattern, 'daily/*');
  assert.equal(firstMatch?.mode, 'tables-only');
});

test('buildRuleExportPayload, parseRuleImportPayload, and applyImportedRules support Merge/Replace and optional Smart Guard', () => {
  const sourceSettings = {
    defaultMode: 'enabled',
    globRulePrecedence: 'before-folder',
    tagMode: 'tables-only',
    disabledTags: ['i18n', 'no-math'],
    globRules: [{ pattern: 'Daily/*', mode: 'disabled' }],
    folderRules: { 'Dev/i18n': 'disabled' },
    noteOverrides: { 'Notes/spec.md': 'inline-only' },
    smartPatternFilter: true,
    guardSingleLineMath: true,
    customIgnorePatterns: ['$emit', '$.'],
    patternPresets: { currency: true, localization: true, shell: true, phpPerl: true, frontend: true },
  };

  const rulesOnly = _internals.buildRuleExportPayload(sourceSettings, { includeSmartGuard: false });
  assert.equal(rulesOnly.schemaVersion, 1);
  assert.equal(rulesOnly.smartGuard, undefined);

  const parsedRulesOnly = _internals.parseRuleImportPayload(JSON.stringify(rulesOnly));
  assert.equal(parsedRulesOnly.ok, true);
  assert.equal(parsedRulesOnly.hasSmartGuard, false);
  assert.deepEqual(parsedRulesOnly.counts, { folders: 1, globs: 1, tags: 2, notes: 1, customPatterns: 0 });

  const withSmart = _internals.buildRuleExportPayload(sourceSettings, { includeSmartGuard: true });
  assert.ok(withSmart.smartGuard);
  const parsedWithSmart = _internals.parseRuleImportPayload(JSON.stringify(withSmart));
  assert.equal(parsedWithSmart.ok, true);
  assert.equal(parsedWithSmart.hasSmartGuard, true);

  assert.equal(_internals.parseRuleImportPayload('{bad json').errorCode, 'invalid-json');
  assert.equal(_internals.parseRuleImportPayload('{}').errorCode, 'invalid-format');
  assert.equal(
    _internals.parseRuleImportPayload(JSON.stringify({ schemaVersion: 99, rules: {} })).errorCode,
    'unsupported-version',
  );

  const rawCompat = _internals.parseRuleImportPayload(JSON.stringify({
    folderRules: { Work: 'tables-only' },
    disabledTags: ['finance'],
  }));
  assert.equal(rawCompat.ok, true);
  assert.equal(rawCompat.counts.folders, 1);
  assert.equal(rawCompat.counts.tags, 1);

  const targetSettings = {
    defaultMode: 'enabled',
    globRulePrecedence: 'after-folder',
    tagMode: 'disabled',
    disabledTags: ['existing'],
    globRules: [{ pattern: '*-log.md', mode: 'tables-only' }],
    folderRules: { Existing: 'disabled' },
    noteOverrides: { 'Existing/a.md': 'disabled' },
    smartPatternFilter: true,
    guardSingleLineMath: true,
    customIgnorePatterns: ['$old'],
    patternPresets: { currency: true, localization: true, shell: true, phpPerl: true, frontend: false },
  };

  const mergedNoSmart = _internals.applyImportedRules(targetSettings, parsedWithSmart, {
    strategy: 'merge',
    includeSmartGuard: false,
  });
  assert.ok(mergedNoSmart.folderRules.Existing);
  assert.ok(mergedNoSmart.folderRules['Dev/i18n']);
  assert.equal(mergedNoSmart.globRules.length, 2);
  assert.deepEqual(mergedNoSmart.disabledTags, ['existing', 'i18n', 'no-math']);
  assert.deepEqual(mergedNoSmart.customIgnorePatterns, ['$old']);
  assert.equal(mergedNoSmart.patternPresets.frontend, false);

  const mergedWithSmart = _internals.applyImportedRules(targetSettings, parsedWithSmart, {
    strategy: 'merge',
    includeSmartGuard: true,
  });
  assert.deepEqual(mergedWithSmart.customIgnorePatterns, ['$.', '$emit', '$old']);
  assert.equal(mergedWithSmart.patternPresets.frontend, true);

  const replaced = _internals.applyImportedRules(targetSettings, parsedWithSmart, {
    strategy: 'replace',
    includeSmartGuard: true,
  });
  assert.equal(Object.keys(replaced.folderRules).length, 1);
  assert.equal(replaced.folderRules.Existing, undefined);
  assert.equal(replaced.globRules.length, 1);
  assert.deepEqual(replaced.customIgnorePatterns, ['$.', '$emit']);
});

test('resolveMathStateWithChain honors session, note, frontmatter, configurable folder/glob priority, tag, and default', () => {
  const plugin = Object.create(MathPreviewControlPlugin.prototype);
  plugin.sessionOverrides = new Map();
  plugin.settings = {
    defaultMode: 'enabled',
    readFrontmatterProperty: true,
    globRulePrecedence: 'after-folder',
    globRules: [{ pattern: 'Daily/*', mode: 'inline-only' }],
    folderRules: { Daily: 'tables-only' },
    disabledTags: ['no-math'],
    tagMode: 'disabled',
    noteOverrides: {},
  };
  plugin.app = {
    metadataCache: {
      getFileCache: () => ({
        frontmatter: { 'math-preview': 'off' },
        tags: [{ tag: '#no-math' }],
      }),
    },
  };

  const file = new StubTFile('Daily/2026-12-09.md');

  // Default precedence: folder before glob
  const res1 = plugin.resolveMathStateWithChain(file);
  assert.equal(res1.source, 'frontmatter');
  assert.deepEqual(
    res1.chain.map((c) => c.source),
    ['frontmatter', 'folder', 'glob', 'tag', 'default'],
  );
  assert.equal(res1.inherited.source, 'folder');

  // Configurable precedence: glob before folder
  plugin.settings.globRulePrecedence = 'before-folder';
  plugin.settings.readFrontmatterProperty = false;
  const res2 = plugin.resolveMathStateWithChain(file);
  assert.equal(res2.source, 'glob');
  assert.equal(res2.mode, 'inline-only');
  assert.deepEqual(
    res2.chain.map((c) => c.source),
    ['glob', 'folder', 'tag', 'default'],
  );
  assert.equal(res2.inherited.source, 'folder');

  // Session temporary override beats per-note override without mutating settings
  plugin.settings.noteOverrides[file.path] = 'disabled';
  plugin.sessionOverrides.set(file.path, 'enabled');
  const res3 = plugin.resolveMathStateWithChain(file);
  assert.equal(res3.source, 'session');
  assert.equal(res3.mode, 'enabled');
  assert.equal(res3.inherited.source, 'note');
  assert.deepEqual(
    res3.chain.map((c) => c.source),
    ['session', 'note', 'glob', 'folder', 'tag', 'default'],
  );
});

// 10. Bug-fix regression tests (inline $$...$$, blockquote code fences, session pruning)
test('findInlineDisplayMath and findMathAtPosition support mid-line $$...$$ while skipping code spans and standalone blocks', () => {
  const md = [
    'Inline display $$E = mc^2$$ and `$$not_math$$` and $$a + b$$.',
    '$$x^2 + y^2$$',
    '```tex',
    'Mid $$ignored$$ in fence',
    '```',
  ].join('\n');
  const doc = makeDoc(md);
  const blocks = _internals.findDisplayMathBlocks(doc);
  assert.equal(blocks.length, 1);

  const inlineDisplays = _internals.findInlineDisplayMath(doc, blocks);
  assert.deepEqual(
    inlineDisplays.map((m) => m.tex),
    ['E = mc^2', 'a + b'],
  );
  assert.equal(inlineDisplays[0].display, true);
  assert.equal(inlineDisplays[0].isInlineDisplay, true);

  const hit = _internals.findMathAtPosition(doc, md.indexOf('E = mc^2') + 2, {
    allowBlock: true,
    allowInline: false,
  });
  assert.equal(hit?.tex, 'E = mc^2');
  assert.equal(hit?.display, true);
});

test('findNonTableInlineMath, findInlineDisplayMath, and findGuardedNonMathHints ignore fenced code inside blockquotes/callouts', () => {
  const md = [
    '> [!tip] Shell example',
    '> ```sh',
    '> echo $HOME and $x^2$ and $$a+b$$',
    '> ```',
    '> Outside fence: $y^2$ and $19/mo',
  ].join('\n');
  const doc = makeDoc(md);
  const blocks = _internals.findDisplayMathBlocks(doc);

  const inlineMath = _internals.findNonTableInlineMath(doc, blocks, true);
  assert.deepEqual(
    inlineMath.map((m) => m.tex),
    ['y^2'],
  );

  const inlineDisplays = _internals.findInlineDisplayMath(doc, blocks);
  assert.equal(inlineDisplays.length, 0);

  const hints = _internals.findGuardedNonMathHints(doc, blocks);
  assert.deepEqual(
    hints.map((h) => [md.slice(h.from, h.to), h.reason]),
    [['$19/mo', 'currency']],
  );
});

test('pruneClosedSessionOverrides removes navigated-away notes under until-tab-close and preserves under until-restart', () => {
  const plugin = Object.create(MathPreviewControlPlugin.prototype);
  plugin.sessionOverrides = new Map([
    ['NoteA.md', 'disabled'],
    ['NoteB.md', 'tables-only'],
  ]);
  plugin.settings = { sessionOverrideLifetime: 'until-tab-close' };
  plugin.updateUiIndicators = () => {};
  plugin.app = {
    workspace: {
      getLeavesOfType: () => [{ view: { file: { path: 'NoteB.md' } } }],
    },
  };

  plugin.pruneClosedSessionOverrides();
  assert.equal(plugin.sessionOverrides.has('NoteA.md'), false);
  assert.equal(plugin.sessionOverrides.has('NoteB.md'), true);

  plugin.sessionOverrides.set('NoteA.md', 'disabled');
  plugin.settings.sessionOverrideLifetime = 'until-restart';
  plugin.pruneClosedSessionOverrides();
  assert.equal(plugin.sessionOverrides.has('NoteA.md'), true);
});

// 11. Step 3 tests: Callout Smart Math Guard & large-document scan caching
test('findCalloutMathNearLine classifies false-positive inline $ and preserves inline $$ order', () => {
  const md = [
    '> [!info] Pricing & Formulas',
    '> Costs $10~$20 per seat.',
    '> Custom $emit/$props plus $x^2$.',
    '> Inline display $$a + b$$ before block:',
    '> $$',
    '> c^2 = a^2 + b^2',
    '> $$',
  ].join('\n');
  const parsed = _internals.findCalloutMathNearLine(makeDoc(md), 2, ['$emit', '$props']);
  assert.ok(parsed);
  assert.deepEqual(parsed.blocks, ['$$a + b$$', '$$\nc^2 = a^2 + b^2\n$$']);
  assert.equal(parsed.inlineDetails.length, 3);
  assert.equal(parsed.inlineDetails[0].isFalsePositive, true);
  assert.equal(parsed.inlineDetails[1].isFalsePositive, true);
  assert.equal(parsed.inlineDetails[2].raw, '$x^2$');
  assert.equal(parsed.inlineDetails[2].isFalsePositive, false);
});

test('createMathPreviewField caches document scan across selection-only updates', () => {
  const md = 'Intro text without math.\nFormula $x^2$ and block:\n$$E = mc^2$$';
  const baseDoc = makeDoc(md);
  let lineReadCount = 0;
  const instrumentedDoc = {
    length: baseDoc.length,
    lines: baseDoc.lines,
    line(n) {
      lineReadCount += 1;
      return baseDoc.line(n);
    },
    lineAt(pos) {
      return baseDoc.lineAt(pos);
    },
  };

  const fieldSpec = createMathPreviewField(true, true);
  const makeState = (pos) => ({
    doc: instrumentedDoc,
    selection: { ranges: [{ from: pos, to: pos }] },
    field: () => true,
  });

  const s0 = makeState(0);
  const v0 = fieldSpec.create(s0);
  assert.ok(lineReadCount > 0);
  const readsAfterCreate = lineReadCount;
  assert.equal(v0.decorations.length, 2);

  // Moving cursor on plain text: zero doc scans AND exact same decorations reference.
  const s1 = makeState(5);
  const v1 = fieldSpec.update(v0, { docChanged: false, selection: s1.selection, startState: s0, state: s1 });
  assert.equal(lineReadCount, readsAfterCreate);
  assert.equal(v1, v0);

  // Moving cursor into $x^2$: zero doc scans, decorations drop from 2 to 1.
  const mathPos = md.indexOf('$x^2$') + 2;
  const s2 = makeState(mathPos);
  const v2 = fieldSpec.update(v1, { docChanged: false, selection: s2.selection, startState: s1, state: s2 });
  assert.equal(lineReadCount, readsAfterCreate);
  assert.equal(v2.decorations.length, 1);

  // Document change triggers a fresh scan.
  const v3 = fieldSpec.update(v2, { docChanged: true, selection: s2.selection, startState: s2, state: s2 });
  assert.ok(lineReadCount > readsAfterCreate);
  assert.equal(v3.decorations.length, 1);
});

test('findGuardedNonMathHintAtPosition fast-paths non-dollar lines and skips fenced/table/block contexts', () => {
  const md = [
    '---',
    'cost: $99/mo',
    '---',
    'Plain line without any dollar sign.',
    '```sh',
    'echo $HOME',
    '```',
    '| Col | Val |',
    '| --- | --- |',
    '| Price | $19/mo |',
    '$$',
    'x + $1',
    '$$',
    'Real hint: $19/mo and valid $x^2$.',
  ].join('\n');
  const doc = makeDoc(md);

  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('Plain line') + 3), null);
  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('$99/mo') + 2), null);
  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('$HOME') + 2), null);
  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('| $19/mo') + 4), null);
  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('$1') + 1), null);
  assert.equal(_internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('$x^2$') + 2), null);

  const hit = _internals.findGuardedNonMathHintAtPosition(doc, md.indexOf('Real hint: $19/mo') + 13);
  assert.equal(hit?.reason, 'currency');
});

// 12. v1.7.3 Custom non-math $ regex exception patterns
test('parseCustomIgnorePatternsDetailed supports /regex/flags alongside $ prefixes and rejects unsafe/invalid regexes', () => {
  const input = '$emit, /\\$\\d{1,3}원/, /KRW\\$\\d+/ig, /[unclosed/, /.*/, /\\$/, /\\$foo/z, $.';
  const detailed = _internals.parseCustomIgnorePatternsDetailed(input);

  assert.deepEqual(detailed.patterns, ['$.', '$emit', '/KRW\\$\\d+/i', '/\\$\\d{1,3}원/']);
  assert.deepEqual(detailed.invalidRegexes, ['/[unclosed/', '/.*/', '/\\$/', '/\\$foo/z']);

  assert.equal(_internals.parseCustomRegexToken('/\\$[a-z]+_/iu')?.normalized, '/\\$[a-z]+_/iu');
  assert.equal(_internals.parseCustomRegexToken('/^\\$$/')?.ok, false);
  assert.equal(_internals.parseCustomRegexToken('/\\$?/')?.ok, false);
});

test('custom /regex/ patterns work across inline math, tables, callouts, safe escape/copy, audit, hints, and JSON import/export', () => {
  const custom = _internals.parseCustomIgnorePatterns([
    '/KRW\\$\\d+/i',
    '/\\$[a-z]+_\\d+/i',
  ]);

  // 1. Inline math & Safe Escape / Safe Copy
  const line = 'Price krw$500 and token $item_1/$item_2 plus valid $x^2$.';
  assert.deepEqual(
    _internals.findInlineMathInLine(line, 0, true, custom).map((m) => m.tex),
    ['x^2'],
  );
  const escaped = _internals.escapeNonMathDollarsInSelection(line, 0, line.length, custom);
  assert.equal(escaped.count, 3);
  assert.equal(escaped.text, 'Price krw\\$500 and token \\$item_1/\\$item_2 plus valid $x^2$.');

  // 2. Table cells & Callouts
  const cellDetails = _internals.extractMathSpanDetailsFromCell('KRW$100/$item_1 and $a+b$', custom);
  assert.equal(cellDetails.length, 2);
  assert.equal(cellDetails[0].isFalsePositive, true);
  assert.equal(cellDetails[1].isFalsePositive, false);

  const calloutMd = '> [!note]\n> Paid KRW$200 for $item_1/$item_2 and $y^2$';
  const calloutParsed = _internals.findCalloutMathNearLine(makeDoc(calloutMd), 2, custom);
  assert.equal(calloutParsed.inlineDetails.length, 2);
  assert.equal(calloutParsed.inlineDetails[0].isFalsePositive, true);
  assert.equal(calloutParsed.inlineDetails[1].isFalsePositive, false);

  // 3. Note $ Audit & Smart Guard Inline Visual Hints (exact regex match span)
  const audit = _internals.inspectNoteDollars(line, custom);
  assert.equal(audit.inlineMathCount, 1);
  assert.equal(audit.nonMathCount, 3);
  assert.deepEqual(
    audit.items.filter((i) => i.kind === 'non-math').map((i) => i.reason),
    ['custom-prefix', 'custom-prefix', 'custom-prefix'],
  );

  const doc = makeDoc(line);
  const hints = _internals.findGuardedNonMathHints(doc, [], custom);
  assert.deepEqual(
    hints.map((h) => [line.slice(h.from, h.to), h.reason]),
    [
      ['krw$500', 'custom-prefix'],
      ['$item_1', 'custom-prefix'],
      ['$item_2', 'custom-prefix'],
    ],
  );

  // 4. JSON Export / Import preserves regex patterns
  const exported = _internals.buildRuleExportPayload(
    { defaultMode: 'enabled', customIgnorePatterns: custom },
    { includeSmartGuard: true },
  );
  const imported = _internals.parseRuleImportPayload(JSON.stringify(exported));
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.smartGuard.customIgnorePatterns, custom);
});

console.log(`All ${passed} unit tests passed.`);
