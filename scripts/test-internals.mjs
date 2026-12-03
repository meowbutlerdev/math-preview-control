import assert from 'node:assert/strict';
import Module from 'node:module';
import { createRequire } from 'node:module';

// Minimal stubs for Obsidian & CodeMirror modules so we can test pure helper functions in Node.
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
      TFile: class TFile {},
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
const { _internals } = require('../src/main.js');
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

console.log(`All ${passed} unit tests passed.`);
