const { loadMathJax, renderMath, finishRenderMath } = require('obsidian');
const { StateField } = require('@codemirror/state');
const { Decoration, EditorView, WidgetType } = require('@codemirror/view');

const { DEFAULT_PATTERN_PRESETS } = require('./constants');
const { isLivePreview } = require('./utils');
const {
  findDisplayMathBlocks,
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

function applyStaticSyntaxWarningIfNeeded(container, tex) {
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
    const hint =
      err.code === 'trailing-backslash'
        ? 'LaTeX syntax issue: trailing "\\" at end of expression'
        : err.code === 'unclosed-brace'
          ? 'LaTeX syntax issue: unclosed "{"'
          : err.code === 'extra-brace'
            ? 'LaTeX syntax issue: unexpected "}"'
            : 'LaTeX syntax issue: unmatched \\left / \\right';
    container.setAttribute('title', hint);
  } else {
    container.classList.remove('mpc-math-syntax-warning');
    container.removeAttribute('title');
  }
}

class BlockMathWidget extends WidgetType {
  constructor(tex, pos) {
    super();
    this.tex = tex;
    this.pos = pos;
  }

  eq(other) {
    return other instanceof BlockMathWidget && other.tex === this.tex;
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
          applyStaticSyntaxWarningIfNeeded(container, this.tex);
          if (typeof finishRenderMath === 'function') {
            void Promise.resolve(finishRenderMath()).then(() => {
              if (container.isConnected) {
                applyStaticSyntaxWarningIfNeeded(container, this.tex);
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
      applyStaticSyntaxWarningIfNeeded(container, this.tex);

      void ensureMathJaxLoaded().then(() => {
        if (container.isConnected) {
          renderIntoContainer();
        }
      });
    }

    container.addEventListener('mousedown', (event) => {
      event.preventDefault();
      try {
        const anchor = Math.min(Math.max(0, this.pos), view.state.doc.length);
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
  constructor(tex, pos) {
    super();
    this.tex = tex;
    this.pos = pos;
  }

  eq(other) {
    return other instanceof InlineMathWidget && other.tex === this.tex;
  }

  toDOM(view) {
    const container = document.createElement('span');
    container.className = 'mpc-inline-math math math-inline is-loaded';

    const renderIntoContainer = () => {
      try {
        if (typeof renderMath === 'function') {
          const rendered = renderMath(this.tex, false);
          container.textContent = '';
          container.appendChild(rendered);
          applyStaticSyntaxWarningIfNeeded(container, this.tex);
          if (typeof finishRenderMath === 'function') {
            void Promise.resolve(finishRenderMath()).then(() => {
              if (container.isConnected) {
                applyStaticSyntaxWarningIfNeeded(container, this.tex);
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
      container.textContent = `$${this.tex}$`;
      applyStaticSyntaxWarningIfNeeded(container, this.tex);
      void ensureMathJaxLoaded().then(() => {
        if (container.isConnected) {
          renderIntoContainer();
        }
      });
    }

    container.addEventListener('mousedown', (event) => {
      event.preventDefault();
      try {
        const anchor = Math.min(Math.max(0, this.pos), view.state.doc.length);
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
) {
  const build = (state) => {
    if (!isLivePreview(state)) return Decoration.none;
    const blocks = findDisplayMathBlocks(state.doc);
    const inlineMatches = includeInline
      ? findNonTableInlineMath(state.doc, blocks, useSmartFilter, customPatterns, presets)
      : [];

    if (!blocks.length && !inlineMatches.length) return Decoration.none;

    const ranges = state.selection.ranges;
    const decorations = [];

    for (const block of blocks) {
      const cursorInside = ranges.some(
        (range) => range.from <= block.to && range.to >= block.from,
      );
      if (cursorInside) continue;

      const replaceSpec = {
        widget: new BlockMathWidget(block.tex, block.from),
      };
      if (!block.inBlockquote || block.isMultiline) {
        replaceSpec.block = true;
      }
      decorations.push(
        Decoration.replace(replaceSpec).range(block.from, block.to),
      );
    }

    for (const item of inlineMatches) {
      const cursorInside = ranges.some(
        (range) => range.from <= item.to && range.to >= item.from,
      );
      if (cursorInside) continue;

      decorations.push(
        Decoration.replace({
          widget: new InlineMathWidget(item.tex, item.from),
        }).range(item.from, item.to),
      );
    }

    return Decoration.set(decorations, true);
  };

  return StateField.define({
    create: build,
    update(decorations, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        isLivePreview(tr.startState) !== isLivePreview(tr.state)
      ) {
        return build(tr.state);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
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
