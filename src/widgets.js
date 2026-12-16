const { loadMathJax, renderMath, finishRenderMath } = require('obsidian');
const { StateField } = require('@codemirror/state');
const { Decoration, EditorView, WidgetType } = require('@codemirror/view');

const { DEFAULT_PATTERN_PRESETS } = require('./constants');
const { isLivePreview } = require('./utils');
const {
  findDisplayMathBlocks,
  findTableLineNumbers,
  findInlineDisplayMath,
  findNonTableInlineMath,
  findGuardedNonMathHints,
  detectLatexSyntaxError,
} = require('./scanner');

let mathJaxReadyPromise = null;

function ensureMathJaxLoaded() {
  if (typeof loadMathJax !== 'function') return Promise.resolve();
  if (!mathJaxReadyPromise) {
    mathJaxReadyPromise = Promise.resolve(loadMathJax()).catch(() => undefined);
  }
  return mathJaxReadyPromise;
}

function applyStaticSyntaxWarningIfNeeded(container, tex, formatSyntaxWarning = null) {
  if (!container) return;
  const hasMathJaxError = Boolean(
    container.querySelector?.('mjx-merror, .mjx-error, [data-mjx-error], merror'),
  );
  if (hasMathJaxError) {
    container.classList.remove('mpc-math-syntax-warning');
    return;
  }
  const err = detectLatexSyntaxError(tex);
  if (err) {
    container.classList.add('mpc-math-syntax-warning');
    const formatted = typeof formatSyntaxWarning === 'function' ? formatSyntaxWarning(err) : '';
    const hint =
      formatted ||
      (err.code === 'trailing-backslash'
        ? 'LaTeX syntax issue: trailing "\\" at end of expression'
        : err.code === 'unclosed-brace'
          ? 'LaTeX syntax issue: unclosed "{"'
          : err.code === 'extra-brace'
            ? 'LaTeX syntax issue: unexpected "}"'
            : 'LaTeX syntax issue: unmatched \\left / \\right');
    container.setAttribute('title', hint);
  } else {
    container.classList.remove('mpc-math-syntax-warning');
    container.removeAttribute('title');
  }
}

function resolveWidgetAnchorPos(view, container, fallbackPos) {
  let pos = fallbackPos;
  if (typeof view?.posAtDOM === 'function') {
    try {
      const domPos = view.posAtDOM(container);
      if (typeof domPos === 'number' && domPos >= 0) {
        pos = domPos;
      }
    } catch (_error) {
      // Fall back to stored pos if DOM lookup fails.
    }
  }
  return Math.min(Math.max(0, pos), view.state.doc.length);
}

class BlockMathWidget extends WidgetType {
  constructor(tex, pos, formatSyntaxWarning = null) {
    super();
    this.tex = tex;
    this.pos = pos;
    this.formatSyntaxWarning = formatSyntaxWarning;
  }

  eq(other) {
    return (
      other instanceof BlockMathWidget &&
      other.tex === this.tex &&
      other.formatSyntaxWarning === this.formatSyntaxWarning
    );
  }

  toDOM(view) {
    const container = document.createElement('div');
    container.className = 'mpc-block-math math math-block is-loaded';

    const renderIntoContainer = () => {
      try {
        if (typeof renderMath === 'function') {
          const rendered = renderMath(this.tex, true);
          container.textContent = '';
          container.appendChild(rendered);
          applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);
          if (typeof finishRenderMath === 'function') {
            void Promise.resolve(finishRenderMath()).then(() => {
              if (container.isConnected) {
                applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);
              }
            });
          }
          return true;
        }
      } catch (_error) {
        // Fall back to raw text if MathJax fails to render this block.
      }
      return false;
    };

    if (!renderIntoContainer()) {
      const fallback = document.createElement('div');
      fallback.className = 'mpc-block-math-fallback';
      fallback.textContent = `$$\n${this.tex}\n$$`;
      container.appendChild(fallback);
      applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);

      void ensureMathJaxLoaded().then(() => {
        if (container.isConnected) {
          renderIntoContainer();
        }
      });
    }

    container.addEventListener('mousedown', (event) => {
      event.preventDefault();
      try {
        const anchor = resolveWidgetAnchorPos(view, container, this.pos);
        view.dispatch({ selection: { anchor } });
        view.focus();
      } catch (_error) {
        // Ignore if the view is detaching.
      }
    });

    return container;
  }

  ignoreEvent() {
    return false;
  }
}

class InlineMathWidget extends WidgetType {
  constructor(tex, pos, display = false, formatSyntaxWarning = null) {
    super();
    this.tex = tex;
    this.pos = pos;
    this.display = Boolean(display);
    this.formatSyntaxWarning = formatSyntaxWarning;
  }

  eq(other) {
    return (
      other instanceof InlineMathWidget &&
      other.tex === this.tex &&
      other.display === this.display &&
      other.formatSyntaxWarning === this.formatSyntaxWarning
    );
  }

  toDOM(view) {
    const container = document.createElement('span');
    container.className = this.display
      ? 'mpc-inline-math math math-block is-loaded'
      : 'mpc-inline-math math math-inline is-loaded';

    const renderIntoContainer = () => {
      try {
        if (typeof renderMath === 'function') {
          const rendered = renderMath(this.tex, this.display);
          container.textContent = '';
          container.appendChild(rendered);
          applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);
          if (typeof finishRenderMath === 'function') {
            void Promise.resolve(finishRenderMath()).then(() => {
              if (container.isConnected) {
                applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);
              }
            });
          }
          return true;
        }
      } catch (_error) {
        // Fall back to raw text if MathJax fails to render.
      }
      return false;
    };

    if (!renderIntoContainer()) {
      container.textContent = this.display ? `$$${this.tex}$$` : `$${this.tex}$`;
      applyStaticSyntaxWarningIfNeeded(container, this.tex, this.formatSyntaxWarning);
      void ensureMathJaxLoaded().then(() => {
        if (container.isConnected) {
          renderIntoContainer();
        }
      });
    }

    container.addEventListener('mousedown', (event) => {
      event.preventDefault();
      try {
        const anchor = resolveWidgetAnchorPos(view, container, this.pos);
        view.dispatch({ selection: { anchor } });
        view.focus();
      } catch (_error) {
        // Ignore if the view is detaching.
      }
    });

    return container;
  }

  ignoreEvent() {
    return false;
  }
}

function createMathPreviewField(
  includeInline,
  useSmartFilter,
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
  formatSyntaxWarning = null,
) {
  const EMPTY_STATE = {
    livePreview: false,
    blocks: [],
    inlineDisplayMatches: [],
    inlineMatches: [],
    activeMaskKey: '',
    decorations: Decoration.none,
  };

  const scanDocument = (doc) => {
    const blocks = findDisplayMathBlocks(doc);
    const tableLines = findTableLineNumbers(doc);
    const inlineDisplayMatches = findInlineDisplayMath(doc, blocks, tableLines);
    const inlineMatches = includeInline
      ? findNonTableInlineMath(doc, blocks, useSmartFilter, customPatterns, presets, tableLines)
      : [];
    return { blocks, inlineDisplayMatches, inlineMatches };
  };

  const buildDecorationsFromScan = (scan, ranges, prevActiveMaskKey = null) => {
    const { blocks, inlineDisplayMatches, inlineMatches } = scan;
    if (!blocks.length && !inlineDisplayMatches.length && !inlineMatches.length) {
      return { activeMaskKey: '', decorations: Decoration.none };
    }

    const hiddenBlocks = [];
    const hiddenDisplays = [];
    const hiddenInlines = [];

    for (let i = 0; i < blocks.length; i += 1) {
      const block = blocks[i];
      if (ranges.some((range) => range.from <= block.to && range.to >= block.from)) {
        hiddenBlocks.push(i);
      }
    }
    for (let i = 0; i < inlineDisplayMatches.length; i += 1) {
      const item = inlineDisplayMatches[i];
      if (ranges.some((range) => range.from <= item.to && range.to >= item.from)) {
        hiddenDisplays.push(i);
      }
    }
    for (let i = 0; i < inlineMatches.length; i += 1) {
      const item = inlineMatches[i];
      if (ranges.some((range) => range.from <= item.to && range.to >= item.from)) {
        hiddenInlines.push(i);
      }
    }

    const activeMaskKey = `${hiddenBlocks.join(',')}|${hiddenDisplays.join(',')}|${hiddenInlines.join(',')}`;
    if (prevActiveMaskKey !== null && activeMaskKey === prevActiveMaskKey) {
      return null;
    }

    const hiddenBlockSet = hiddenBlocks.length ? new Set(hiddenBlocks) : null;
    const hiddenDisplaySet = hiddenDisplays.length ? new Set(hiddenDisplays) : null;
    const hiddenInlineSet = hiddenInlines.length ? new Set(hiddenInlines) : null;
    const decorations = [];

    for (let i = 0; i < blocks.length; i += 1) {
      if (hiddenBlockSet && hiddenBlockSet.has(i)) continue;
      const block = blocks[i];
      const replaceSpec = {
        widget: new BlockMathWidget(block.tex, block.from, formatSyntaxWarning),
      };
      if (!block.inBlockquote || block.isMultiline) {
        replaceSpec.block = true;
      }
      decorations.push(
        Decoration.replace(replaceSpec).range(block.from, block.to),
      );
    }

    for (let i = 0; i < inlineDisplayMatches.length; i += 1) {
      if (hiddenDisplaySet && hiddenDisplaySet.has(i)) continue;
      const item = inlineDisplayMatches[i];
      decorations.push(
        Decoration.replace({
          widget: new InlineMathWidget(item.tex, item.from, true, formatSyntaxWarning),
        }).range(item.from, item.to),
      );
    }

    for (let i = 0; i < inlineMatches.length; i += 1) {
      if (hiddenInlineSet && hiddenInlineSet.has(i)) continue;
      const item = inlineMatches[i];
      decorations.push(
        Decoration.replace({
          widget: new InlineMathWidget(item.tex, item.from, false, formatSyntaxWarning),
        }).range(item.from, item.to),
      );
    }

    return {
      activeMaskKey,
      decorations: Decoration.set(decorations, true),
    };
  };

  const createState = (state) => {
    if (!isLivePreview(state)) return EMPTY_STATE;
    const scan = scanDocument(state.doc);
    const built = buildDecorationsFromScan(scan, state.selection.ranges);
    return {
      livePreview: true,
      blocks: scan.blocks,
      inlineDisplayMatches: scan.inlineDisplayMatches,
      inlineMatches: scan.inlineMatches,
      activeMaskKey: built.activeMaskKey,
      decorations: built.decorations,
    };
  };

  return StateField.define({
    create: createState,
    update(value, tr) {
      const livePreview = isLivePreview(tr.state);
      if (!livePreview) {
        return value.livePreview ? EMPTY_STATE : value;
      }
      if (tr.docChanged || !value.livePreview) {
        return createState(tr.state);
      }
      if (tr.selection) {
        const rebuilt = buildDecorationsFromScan(
          value,
          tr.state.selection.ranges,
          value.activeMaskKey,
        );
        if (!rebuilt) return value;
        return {
          livePreview: true,
          blocks: value.blocks,
          inlineDisplayMatches: value.inlineDisplayMatches,
          inlineMatches: value.inlineMatches,
          activeMaskKey: rebuilt.activeMaskKey,
          decorations: rebuilt.decorations,
        };
      }
      return value;
    },
    provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
  });
}

function createSmartGuardHintsField(
  customPatterns = [],
  presets = DEFAULT_PATTERN_PRESETS,
  formatTooltip = null,
) {
  const build = (state) => {
    if (!isLivePreview(state)) return Decoration.none;
    const blocks = findDisplayMathBlocks(state.doc);
    const hints = findGuardedNonMathHints(state.doc, blocks, customPatterns, presets);
    if (!hints.length) return Decoration.none;

    const decorations = hints.map((hint) => {
      const title =
        typeof formatTooltip === 'function'
          ? formatTooltip(hint.reason)
          : `Smart Guard protected: ${hint.reason}`;
      return Decoration.mark({
        class: 'mpc-guard-hint',
        attributes: {
          'data-mpc-reason': hint.reason,
          title,
        },
      }).range(hint.from, hint.to);
    });

    return Decoration.set(decorations, true);
  };

  return StateField.define({
    create: build,
    update(decorations, tr) {
      if (
        tr.docChanged ||
        isLivePreview(tr.startState) !== isLivePreview(tr.state)
      ) {
        return build(tr.state);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

const blockMathPreviewField = createMathPreviewField(false, true);
const guardedMathPreviewFieldSmart = createMathPreviewField(true, true);
const guardedMathPreviewFieldBasic = createMathPreviewField(true, false);

module.exports = {
  ensureMathJaxLoaded,
  BlockMathWidget,
  InlineMathWidget,
  createMathPreviewField,
  createSmartGuardHintsField,
  blockMathPreviewField,
  guardedMathPreviewFieldSmart,
  guardedMathPreviewFieldBasic,
};
