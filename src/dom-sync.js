const {
  extractMathSpanDetailsFromCell,
  findMarkdownTableNearLine,
  findCalloutMathNearLine,
  extractMathFallback,
} = require('./scanner');

function applyRawMathOverlay(mathEl, rawText) {
  mathEl.classList.add('mpc-raw-math-active');
  let sourceEl = mathEl.querySelector(':scope > .mpc-raw-math-source');
  if (!sourceEl) {
    sourceEl = document.createElement('span');
    sourceEl.className = 'mpc-raw-math-source';
    mathEl.appendChild(sourceEl);
  }
  if (sourceEl.textContent !== rawText) {
    sourceEl.textContent = rawText;
  }
}

function clearRawMathOverlay(mathEl) {
  if (!mathEl.classList.contains('mpc-raw-math-active')) return;
  mathEl.classList.remove('mpc-raw-math-active');
  const sourceEl = mathEl.querySelector(':scope > .mpc-raw-math-source');
  if (sourceEl) sourceEl.remove();
}

function syncTableAndCalloutWidgets(view, options) {
  if (!view?.contentDOM) return;
  const widgets = view.contentDOM.querySelectorAll('.cm-table-widget');
  const callouts = view.contentDOM.querySelectorAll('.cm-callout');
  if (!widgets.length && !callouts.length) return;

  const {
    appliedMode,
    smartPatternFilter,
    customPatterns,
    activePresets,
  } = options;

  const disableAllInTables = appliedMode !== 'enabled';
  const filterFalsePositivesOnly =
    appliedMode === 'enabled' && Boolean(smartPatternFilter);
  const doc = view.state.doc;

  if (widgets.length && (disableAllInTables || filterFalsePositivesOnly)) {
    for (const widgetEl of widgets) {
      const tableEl = widgetEl.querySelector('table');
      if (!tableEl) continue;

      let parsedRows = null;
      try {
        const pos = view.posAtDOM(widgetEl);
        if (typeof pos === 'number' && pos >= 0 && pos <= doc.length) {
          const lineNo = doc.lineAt(pos).number;
          parsedRows = findMarkdownTableNearLine(doc, lineNo);
        }
      } catch (_error) {
        parsedRows = null;
      }

      const domRows = tableEl.querySelectorAll('tr');
      domRows.forEach((tr, rowIndex) => {
        const domCells = tr.querySelectorAll('th, td');
        const mdRow = parsedRows && parsedRows[rowIndex] ? parsedRows[rowIndex] : null;

        domCells.forEach((cellEl, colIndex) => {
          if (cellEl.querySelector('.cm-editor')) return;

          const mathElements = cellEl.querySelectorAll('.math.math-inline, .math.math-block');
          if (!mathElements.length) return;

          const mdCell = mdRow && typeof mdRow[colIndex] === 'string' ? mdRow[colIndex] : null;
          const spanDetails = mdCell
            ? extractMathSpanDetailsFromCell(mdCell, customPatterns, activePresets)
            : [];

          mathElements.forEach((mathEl, mathIndex) => {
            const detail = spanDetails[mathIndex] || null;
            const rawText = detail ? detail.raw : extractMathFallback(mathEl);

            const shouldShowRaw = disableAllInTables
              ? Boolean(rawText)
              : Boolean(detail && detail.isFalsePositive && rawText);

            if (shouldShowRaw) {
              applyRawMathOverlay(mathEl, rawText);
            } else {
              clearRawMathOverlay(mathEl);
            }
          });
        });
      });
    }
  }

  // Sync Callout widgets (.cm-callout) in Live Preview:
  // - disabled: show raw source for both inline and block math
  // - inline-only: show raw source for inline math, keep block $$ rendered
  // - enabled / tables-only with Smart Pattern Filter: show raw source for false-positive inline $
  if (callouts.length) {
    const disableCalloutBlocks = appliedMode === 'disabled';
    const disableCalloutInline =
      appliedMode === 'disabled' || appliedMode === 'inline-only';
    const filterCalloutFalsePositivesOnly =
      !disableCalloutInline && Boolean(smartPatternFilter);

    for (const calloutEl of callouts) {
      const mathElements = calloutEl.querySelectorAll('.math.math-inline, .math.math-block');
      if (!mathElements.length) continue;

      let parsedCallout = null;
      try {
        const pos = view.posAtDOM(calloutEl);
        if (typeof pos === 'number' && pos >= 0 && pos <= doc.length) {
          const lineNo = doc.lineAt(pos).number;
          parsedCallout = findCalloutMathNearLine(doc, lineNo, customPatterns, activePresets);
        }
      } catch (_error) {
        parsedCallout = null;
      }

      let blockIdx = 0;
      let inlineIdx = 0;

      for (const mathEl of mathElements) {
        if (mathEl.closest('.cm-table-widget')) continue;
        const isBlock = mathEl.classList.contains('math-block');

        if (isBlock) {
          const docRaw = parsedCallout?.blocks?.[blockIdx];
          blockIdx += 1;
          const rawText = disableCalloutBlocks ? (docRaw || extractMathFallback(mathEl)) : null;
          if (disableCalloutBlocks && rawText) {
            applyRawMathOverlay(mathEl, rawText);
          } else {
            clearRawMathOverlay(mathEl);
          }
          continue;
        }

        const detail = parsedCallout?.inlineDetails?.[inlineIdx] || null;
        const docRaw = detail ? detail.raw : parsedCallout?.inlines?.[inlineIdx];
        inlineIdx += 1;

        let shouldShowRaw = false;
        let rawText = null;
        if (disableCalloutInline) {
          rawText = docRaw || extractMathFallback(mathEl);
          shouldShowRaw = Boolean(rawText);
        } else if (filterCalloutFalsePositivesOnly) {
          rawText = detail ? detail.raw : null;
          shouldShowRaw = Boolean(detail && detail.isFalsePositive && rawText);
        }

        if (shouldShowRaw && rawText) {
          applyRawMathOverlay(mathEl, rawText);
        } else {
          clearRawMathOverlay(mathEl);
        }
      }
    }
  }
}

function restoreRawMathWidgets(view) {
  if (!view?.contentDOM) return;
  const activeNodes = view.contentDOM.querySelectorAll('.math.mpc-raw-math-active');
  for (const mathEl of activeNodes) {
    clearRawMathOverlay(mathEl);
  }
}

module.exports = {
  syncTableAndCalloutWidgets,
  restoreRawMathWidgets,
};
