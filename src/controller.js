const { Platform } = require('obsidian');
const { Compartment, Prec } = require('@codemirror/state');
const { StreamLanguage, ensureSyntaxTree } = require('@codemirror/language');
const { ViewPlugin } = require('@codemirror/view');

const {
  normalizeHoverDelay,
  getEditorFile,
  isLivePreview,
  isInLivePreview,
  isNestedTableCellEditor,
} = require('./utils');
const {
  isStreamTableLine,
  findGuardedNonMathHintAtPosition,
  findMathAtPosition,
  parseRawMathString,
} = require('./scanner');
const {
  syncTableAndCalloutWidgets,
  restoreRawMathWidgets,
} = require('./dom-sync');

function createEditorExtensions() {
  const codeMirror = window.CodeMirror;
  if (!codeMirror || typeof codeMirror.getMode !== 'function') {
    throw new Error('window.CodeMirror.getMode is unavailable');
  }

  const noMathMode = codeMirror.getMode({}, {
    name: 'hypermd',
    math: false,
  });
  if (!noMathMode || typeof noMathMode.token !== 'function') {
    throw new Error('The HyperMD no-math mode could not be created');
  }

  const mathMode = codeMirror.getMode({}, {
    name: 'hypermd',
    math: true,
  });
  if (!mathMode || typeof mathMode.token !== 'function') {
    throw new Error('The HyperMD math mode could not be created');
  }

  const noMathExtension = StreamLanguage.define(noMathMode);

  const tableOnlyMode = {
    name: 'hypermd-table-no-math',
    startState() {
      return {
        math: mathMode.startState(),
        noMath: noMathMode.startState(),
        useNoMath: false,
      };
    },
    copyState(state) {
      return {
        math: codeMirror.copyState(mathMode, state.math),
        noMath: codeMirror.copyState(noMathMode, state.noMath),
        useNoMath: state.useNoMath,
      };
    },
    blankLine(state) {
      state.useNoMath = false;
      if (typeof mathMode.blankLine === 'function') mathMode.blankLine(state.math);
      if (typeof noMathMode.blankLine === 'function') noMathMode.blankLine(state.noMath);
    },
    token(stream, state) {
      if (stream.sol()) {
        state.useNoMath = isStreamTableLine(stream.string);
      }
      return state.useNoMath
        ? noMathMode.token(stream, state.noMath)
        : mathMode.token(stream, state.math);
    },
    indent(state, textAfter, line) {
      if (state.useNoMath && typeof noMathMode.indent === 'function') {
        return noMathMode.indent(state.noMath, textAfter, line);
      }
      if (typeof mathMode.indent === 'function') {
        return mathMode.indent(state.math, textAfter, line);
      }
      return null;
    },
  };

  const tableNoMathExtension = StreamLanguage.define(tableOnlyMode);
  return { noMathExtension, tableNoMathExtension };
}

function createPerEditorExtensions(plugin, { noMathExtension, tableNoMathExtension }) {
  const mathCompartment = new Compartment();
  const widgetCompartment = new Compartment();
  const hintCompartment = new Compartment();

  const controllerExtension = ViewPlugin.fromClass(
    class MathPreviewController {
      constructor(view) {
        this.view = view;
        this.destroyed = false;
        this.appliedSignature = '';
        this.appliedMode = 'enabled';
        this.refreshQueued = false;
        this.tableSyncQueued = false;
        this.isMutatingTables = false;
        this.observer = null;
        this.hoverRaf = null;
        this.hoverDelayTimer = null;
        this.pendingHoverKey = '';
        this.cursorRaf = null;
        this.isHoveringMath = false;

        this.onMouseMove = this.handleMouseMove.bind(this);
        this.onMouseLeave = this.handleMouseLeave.bind(this);
        this.onScroll = this.handleScroll.bind(this);
        this.onFocus = this.handleFocus.bind(this);
        this.onBlur = this.handleBlur.bind(this);

        if (this.view?.contentDOM) {
          this.view.contentDOM.addEventListener('mousemove', this.onMouseMove);
          this.view.contentDOM.addEventListener('mouseleave', this.onMouseLeave);
          this.view.contentDOM.addEventListener('focus', this.onFocus, true);
          this.view.contentDOM.addEventListener('blur', this.onBlur, true);
        }
        if (this.view?.scrollDOM) {
          this.view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
        }

        plugin.controllers.add(this);
        this.scheduleRefresh();
      }

      shouldSyncTables() {
        if (this.appliedMode !== 'enabled') return true;
        return Boolean(plugin.settings.smartPatternFilter);
      }

      isHoverPopoverEnabled() {
        const m = plugin.settings.hoverPreviewMode;
        return m === 'hover-and-cursor' || m === 'hover';
      }

      isCursorPopoverEnabled() {
        const m = plugin.settings.hoverPreviewMode;
        return m === 'hover-and-cursor' || m === 'cursor';
      }

      clearHoverDelayTimer() {
        if (this.hoverDelayTimer !== null) {
          clearTimeout(this.hoverDelayTimer);
          this.hoverDelayTimer = null;
        }
        this.pendingHoverKey = '';
      }

      getPopoverOptionsForEditor(isCursorTrigger = false) {
        const isNested = isNestedTableCellEditor(this.view);
        if (this.appliedMode === 'enabled') {
          return null;
        }
        const customPatterns = plugin.settings.smartPatternFilter
          ? plugin.settings.customIgnorePatterns
          : [];
        const presets = plugin.getActivePatternPresets();
        if (isNested) {
          return { allowBlock: true, allowInline: true, useSmartFilter: true, customPatterns, presets };
        }
        if (this.appliedMode === 'disabled') {
          return { allowBlock: true, allowInline: true, useSmartFilter: true, customPatterns, presets };
        }
        if (this.appliedMode === 'inline-only') {
          return {
            allowBlock: Boolean(isCursorTrigger),
            allowInline: true,
            useSmartFilter: true,
            customPatterns,
            presets,
          };
        }
        return null;
      }

      computeAnchorRect(match, fallbackPos) {
        try {
          const startCoords = this.view.coordsAtPos(match.from);
          const endCoords = this.view.coordsAtPos(match.to);
          const fallbackCoords =
            typeof fallbackPos === 'number' ? this.view.coordsAtPos(fallbackPos) : null;
          const primary = startCoords || fallbackCoords || endCoords;
          if (!primary) return null;
          const secondary = endCoords || fallbackCoords || primary;
          return {
            left: Math.min(primary.left, secondary.left),
            top: Math.min(primary.top, secondary.top),
            right: Math.max(primary.right, secondary.right),
            bottom: Math.max(primary.bottom, secondary.bottom),
          };
        } catch (_error) {
          return null;
        }
      }

      showPopover(tex, display, rect) {
        if (!plugin.popover) return;
        plugin.popoverOwner = this;
        plugin.popover.show(tex, display, rect);
      }

      showHoverPopoverWithDelay(tex, display, rect) {
        if (!plugin.popover) return;
        const delay = normalizeHoverDelay(plugin.settings.hoverPreviewDelay);
        const key = `${display ? 'D' : 'I'}:${tex}`;

        if (delay <= 0 || plugin.popover.isVisible()) {
          this.clearHoverDelayTimer();
          this.isHoveringMath = true;
          this.showPopover(tex, display, rect);
          return;
        }

        if (this.pendingHoverKey === key && this.hoverDelayTimer !== null) {
          return;
        }

        this.clearHoverDelayTimer();
        this.pendingHoverKey = key;
        this.hoverDelayTimer = setTimeout(() => {
          this.hoverDelayTimer = null;
          this.pendingHoverKey = '';
          if (this.destroyed || !this.isHoverPopoverEnabled()) return;
          this.isHoveringMath = true;
          this.showPopover(tex, display, rect);
        }, delay);
      }

      hideGuardHintChip(force = false) {
        if (force || plugin.guardHintChipOwner === this) {
          plugin.guardHintChipOwner = null;
          if (plugin.guardHintChip) plugin.guardHintChip.hide();
        }
      }

      hidePopover(force = false) {
        this.clearHoverDelayTimer();
        this.isHoveringMath = false;
        if (force || plugin.popoverOwner === this) {
          if (force) {
            plugin.popoverOwner = null;
            if (plugin.popover) plugin.popover.hide(true);
          } else if (plugin.popover) {
            plugin.popover.scheduleHide(160);
          }
        }
      }

      handleMouseLeave() {
        this.clearHoverDelayTimer();
        this.isHoveringMath = false;
        if (!this.isCursorPopoverEnabled()) {
          this.hidePopover(false);
        } else {
          this.scheduleCursorPopover();
        }
      }

      handleScroll() {
        this.hidePopover(true);
        this.hideGuardHintChip(true);
      }

      handleFocus() {
        if (this.isCursorPopoverEnabled() || plugin.shouldShowGuardHintChip()) {
          this.scheduleCursorPopover();
        }
      }

      handleBlur() {
        this.hideGuardHintChip(false);
        if (!this.isHoveringMath) {
          this.hidePopover(false);
        }
      }

      handleMouseMove(event) {
        if (this.destroyed || !this.isHoverPopoverEnabled() || !isInLivePreview(this.view)) {
          return;
        }
        if (this.hoverRaf !== null) return;
        const clientX = event.clientX;
        const clientY = event.clientY;
        const target = event.target;

        const run = () => {
          this.hoverRaf = null;
          if (this.destroyed) return;
          this.evaluateHoverAt(clientX, clientY, target);
        };

        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          this.hoverRaf = window.requestAnimationFrame(run);
        } else {
          this.hoverRaf = setTimeout(run, 16);
        }
      }

      evaluateHoverAt(clientX, clientY, target) {
        const isNested = isNestedTableCellEditor(this.view);

        if (!isNested && target?.closest?.('.cm-table-widget .cm-editor')) {
          return;
        }

        // 1. Check raw table-cell / callout math elements (.mpc-raw-math-source).
        const rawTableSpan = target?.closest?.('.mpc-raw-math-source');
        if (rawTableSpan && this.appliedMode !== 'enabled') {
          const parsed = parseRawMathString(rawTableSpan.textContent);
          if (parsed) {
            this.showHoverPopoverWithDelay(
              parsed.tex,
              parsed.display,
              rawTableSpan.getBoundingClientRect(),
            );
            return;
          }
        }

        if (!isNested && target?.closest?.('.cm-table-widget')) {
          this.clearHoverDelayTimer();
          if (this.isHoveringMath) {
            this.hidePopover(false);
          }
          return;
        }

        // 2. Check raw CM6 editor text when math is disabled in this editor.
        const opts = this.getPopoverOptionsForEditor(false);
        if (!opts) {
          this.clearHoverDelayTimer();
          if (this.isHoveringMath) {
            this.hidePopover(false);
          }
          return;
        }

        let pos = null;
        try {
          pos = this.view.posAtCoords({ x: clientX, y: clientY });
        } catch (_error) {
          pos = null;
        }

        if (typeof pos === 'number') {
          const match = findMathAtPosition(this.view.state.doc, pos, opts);
          if (match) {
            const rect = this.computeAnchorRect(match, pos);
            if (rect) {
              this.showHoverPopoverWithDelay(match.tex, match.display, rect);
              return;
            }
          }
        }

        this.clearHoverDelayTimer();
        if (this.isHoveringMath) {
          this.isHoveringMath = false;
          if (this.isCursorPopoverEnabled()) {
            this.scheduleCursorPopover();
          } else {
            this.hidePopover(false);
          }
        }
      }

      scheduleCursorPopover() {
        if (this.destroyed || this.cursorRaf !== null) return;
        const run = () => {
          this.cursorRaf = null;
          if (this.destroyed) return;
          this.updateCursorPopover();
        };
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          this.cursorRaf = window.requestAnimationFrame(run);
        } else {
          this.cursorRaf = setTimeout(run, 16);
        }
      }

      updateGuardHintChip() {
        if (
          this.destroyed ||
          !plugin.guardHintChip ||
          !plugin.shouldShowGuardHintChip() ||
          !isInLivePreview(this.view) ||
          isNestedTableCellEditor(this.view) ||
          (this.appliedMode !== 'enabled' && this.appliedMode !== 'tables-only')
        ) {
          this.hideGuardHintChip(false);
          return;
        }

        const mainSel = this.view.state.selection.main;
        if (mainSel.from !== mainSel.to) {
          this.hideGuardHintChip(false);
          return;
        }

        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        if (activeEl?.closest?.('.cm-table-widget .cm-editor')) {
          return;
        }

        const hasFocus =
          this.view.hasFocus ||
          Boolean(activeEl && this.view.dom && this.view.dom.contains(activeEl));
        if (!hasFocus) {
          this.hideGuardHintChip(false);
          return;
        }

        const customPatterns = plugin.settings.smartPatternFilter
          ? plugin.settings.customIgnorePatterns
          : [];
        const presets = plugin.getActivePatternPresets();
        const hint = findGuardedNonMathHintAtPosition(
          this.view.state.doc,
          mainSel.head,
          customPatterns,
          presets,
        );
        if (!hint) {
          this.hideGuardHintChip(false);
          return;
        }

        const rect = this.computeAnchorRect(hint, mainSel.head);
        if (rect) {
          plugin.guardHintChipOwner = this;
          plugin.guardHintChip.show(plugin.formatGuardHintTooltip(hint.reason), rect);
        } else {
          this.hideGuardHintChip(false);
        }
      }

      updateCursorPopover() {
        this.updateGuardHintChip();

        if (this.destroyed || !this.isCursorPopoverEnabled() || !isInLivePreview(this.view)) {
          if (!this.isHoveringMath) this.hidePopover(true);
          return;
        }

        // On mobile, hide popover when a text range is selected so it never collides
        // with the native OS Cut/Copy/Paste selection toolbar.
        const mainSel = this.view.state.selection.main;
        if (Platform?.isMobile && mainSel.from !== mainSel.to) {
          this.hidePopover(true);
          return;
        }

        const isNested = isNestedTableCellEditor(this.view);
        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;

        if (!isNested && activeEl?.closest?.('.cm-table-widget .cm-editor')) {
          return;
        }

        const hasFocus =
          this.view.hasFocus ||
          Boolean(activeEl && this.view.dom && this.view.dom.contains(activeEl));

        if (!hasFocus) {
          if (!this.isHoveringMath) this.hidePopover(false);
          return;
        }

        const opts = this.getPopoverOptionsForEditor(true);
        if (!opts) {
          if (!this.isHoveringMath) this.hidePopover(true);
          return;
        }

        const head = mainSel.head;
        const match = findMathAtPosition(this.view.state.doc, head, opts);
        if (!match) {
          if (!this.isHoveringMath) this.hidePopover(false);
          return;
        }

        const rect = this.computeAnchorRect(match, head);
        if (rect) {
          this.showPopover(match.tex, match.display, rect);
        } else if (!this.isHoveringMath) {
          this.hidePopover(false);
        }
      }

      update(update) {
        const oldFile = getEditorFile(update.startState);
        const newFile = getEditorFile(update.state);
        const oldLivePreview = isLivePreview(update.startState);
        const newLivePreview = isLivePreview(update.state);

        if (oldFile?.path !== newFile?.path || oldLivePreview !== newLivePreview) {
          this.hidePopover(true);
          this.hideGuardHintChip(true);
          this.scheduleRefresh();
          return;
        }

        if (
          this.shouldSyncTables() &&
          !isNestedTableCellEditor(this.view) &&
          (update.docChanged || update.viewportChanged || update.selectionSet)
        ) {
          this.scheduleTableSync();
        }

        if (update.selectionSet || update.docChanged || update.focusChanged) {
          this.scheduleCursorPopover();
        }
      }

      captureScrollAnchor() {
        if (this.destroyed || !this.view?.scrollDOM || isNestedTableCellEditor(this.view)) {
          return null;
        }
        try {
          const scrollTop = this.view.scrollDOM.scrollTop;
          if (scrollTop <= 2) {
            return { atTop: true, anchorPos: 0, offsetWithinBlock: 0, fallbackScrollTop: scrollTop };
          }
          const block = this.view.lineBlockAtHeight(scrollTop);
          return {
            atTop: false,
            anchorPos: block ? block.from : 0,
            offsetWithinBlock: block ? Math.max(0, scrollTop - block.top) : 0,
            fallbackScrollTop: scrollTop,
          };
        } catch (_error) {
          return null;
        }
      }

      restoreScrollAnchor(anchor) {
        if (!anchor || this.destroyed || !this.view?.scrollDOM || isNestedTableCellEditor(this.view)) {
          return;
        }
        try {
          const scrollDOM = this.view.scrollDOM;
          if (anchor.atTop) {
            scrollDOM.scrollTop = 0;
            return;
          }
          const docLen = this.view.state.doc.length;
          const clampedPos = Math.min(Math.max(0, anchor.anchorPos), docLen);
          const block = this.view.lineBlockAt(clampedPos);
          const rawTarget = block
            ? block.top + anchor.offsetWithinBlock
            : anchor.fallbackScrollTop;
          const maxScroll = Math.max(0, scrollDOM.scrollHeight - scrollDOM.clientHeight);
          scrollDOM.scrollTop = Math.min(Math.max(0, rawTarget), maxScroll);
        } catch (_error) {
          // Ignore layout measurement errors if the view is detaching.
        }
      }

      forceLivePreviewRepaint(scrollAnchor = null) {
        if (this.destroyed || !this.view) return;
        try {
          if (typeof ensureSyntaxTree === 'function') {
            const docLen = this.view.state.doc.length;
            const viewportTo = this.view.viewport?.to ?? docLen;
            ensureSyntaxTree(this.view.state, Math.min(docLen, viewportTo + 4000), 150);
          }
        } catch (_error) {
          // Ignore parser timeout or unsupported state errors.
        }

        try {
          this.view.dispatch({ selection: this.view.state.selection, scrollIntoView: false });
          if (scrollAnchor) {
            this.view.requestMeasure({
              write: () => {
                this.restoreScrollAnchor(scrollAnchor);
              },
            });
          } else {
            this.view.requestMeasure();
          }
        } catch (_error) {
          // Ignore transient dispatch errors if the view is detaching.
        }
      }

      scheduleRefresh() {
        if (this.destroyed || this.refreshQueued) return;
        this.refreshQueued = true;

        Promise.resolve()
          .then(() => {
            this.refreshQueued = false;
            if (this.destroyed) return;

            const file = getEditorFile(this.view.state);
            const isRootEditor = !isNestedTableCellEditor(this.view);
            const inLivePreview = Boolean(file && isInLivePreview(this.view));
            const targetMode = inLivePreview
              ? plugin.resolveMathState(file).mode
              : 'enabled';

            const guardSingle = Boolean(plugin.settings.guardSingleLineMath);
            const smartFilter = Boolean(plugin.settings.smartPatternFilter);
            const showHints = Boolean(plugin.settings.showSmartGuardHints);
            const useSmartGuard = inLivePreview && (guardSingle || smartFilter);
            const presetsKey = smartFilter
              ? plugin.getPresetCacheKey(plugin.settings.patternPresets)
              : '';
            const customKey = smartFilter
              ? (plugin.settings.customIgnorePatterns || []).join('\0')
              : '';
            const langKey =
              showHints || useSmartGuard || targetMode === 'inline-only'
                ? plugin.getResolvedLanguage()
                : '';

            const signature = `${inLivePreview ? 'LP' : 'SRC'}:${targetMode}:${guardSingle ? 1 : 0}:${smartFilter ? 1 : 0}:${showHints ? 1 : 0}:${langKey}:${presetsKey}:${customKey}`;
            const changed = signature !== this.appliedSignature;
            const scrollAnchor = changed && isRootEditor ? this.captureScrollAnchor() : null;

            if (changed) {
              this.hidePopover(true);
              this.hideGuardHintChip(true);
              if (isRootEditor) {
                this.disconnectObserver();
                this.restoreTableWidgets();
              }

              this.appliedSignature = signature;
              this.appliedMode = targetMode;

              let langExtension = [];
              let mathWidgetExtension = [];
              let guardHintExtension = [];

              if (!inLivePreview) {
                langExtension = [];
                mathWidgetExtension = [];
              } else if (!isRootEditor) {
                if (targetMode !== 'enabled') {
                  langExtension = Prec.high(noMathExtension);
                }
              } else if (targetMode === 'disabled') {
                langExtension = Prec.high(noMathExtension);
              } else if (targetMode === 'inline-only') {
                langExtension = Prec.high(noMathExtension);
                mathWidgetExtension = plugin.getBlockMathField();
              } else if (targetMode === 'tables-only') {
                if (useSmartGuard) {
                  langExtension = Prec.high(noMathExtension);
                  mathWidgetExtension = plugin.getGuardedMathField(smartFilter);
                } else {
                  langExtension = Prec.high(tableNoMathExtension);
                }
              } else if (targetMode === 'enabled' && useSmartGuard) {
                langExtension = Prec.high(noMathExtension);
                mathWidgetExtension = plugin.getGuardedMathField(smartFilter);
              }

              if (
                inLivePreview &&
                isRootEditor &&
                smartFilter &&
                showHints &&
                (targetMode === 'enabled' || targetMode === 'tables-only')
              ) {
                guardHintExtension = plugin.getSmartGuardHintsField();
              }

              this.view.dispatch({
                effects: [
                  mathCompartment.reconfigure(langExtension),
                  widgetCompartment.reconfigure(mathWidgetExtension),
                  hintCompartment.reconfigure(guardHintExtension),
                ],
                scrollIntoView: false,
              });

              this.forceLivePreviewRepaint(scrollAnchor);
              if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                window.requestAnimationFrame(() => {
                  if (this.destroyed) return;
                  if (targetMode === 'enabled' || targetMode === 'tables-only') {
                    this.forceLivePreviewRepaint(scrollAnchor);
                  }
                  if (isRootEditor && this.shouldSyncTables()) {
                    this.syncTableWidgets();
                  }
                  if (scrollAnchor) {
                    this.restoreScrollAnchor(scrollAnchor);
                    window.requestAnimationFrame(() => {
                      this.restoreScrollAnchor(scrollAnchor);
                    });
                  }
                  if (this.isCursorPopoverEnabled() || plugin.shouldShowGuardHintChip()) {
                    this.scheduleCursorPopover();
                  }
                });
              }
            }

            if (isRootEditor) {
              if (inLivePreview && this.shouldSyncTables()) {
                this.connectObserver();
                this.scheduleTableSync();
              } else {
                this.disconnectObserver();
                this.restoreTableWidgets();
              }
            }
          })
          .catch((error) => {
            console.error(`[Math Preview Control] ${plugin.t('consoleEditor')}`, error);
          });
      }

      connectObserver() {
        if (this.observer || !this.view?.contentDOM || typeof MutationObserver === 'undefined') {
          return;
        }
        this.observer = new MutationObserver(() => {
          if (this.destroyed || !this.shouldSyncTables() || this.isMutatingTables) return;
          this.scheduleTableSync();
        });
        this.observer.observe(this.view.contentDOM, {
          childList: true,
          subtree: true,
        });
      }

      disconnectObserver() {
        if (this.observer) {
          this.observer.disconnect();
          this.observer = null;
        }
      }

      scheduleTableSync() {
        if (this.destroyed || !this.shouldSyncTables() || this.tableSyncQueued) return;
        this.tableSyncQueued = true;

        const run = () => {
          this.tableSyncQueued = false;
          if (this.destroyed || !this.shouldSyncTables()) return;
          this.syncTableWidgets();
        };

        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(run);
        } else {
          Promise.resolve().then(run);
        }
      }

      syncTableWidgets() {
        this.isMutatingTables = true;
        try {
          syncTableAndCalloutWidgets(this.view, {
            appliedMode: this.appliedMode,
            smartPatternFilter: plugin.settings.smartPatternFilter,
            customPatterns: plugin.settings.smartPatternFilter
              ? plugin.settings.customIgnorePatterns
              : [],
            activePresets: plugin.getActivePatternPresets(),
          });
        } finally {
          this.isMutatingTables = false;
        }
      }

      restoreTableWidgets() {
        this.isMutatingTables = true;
        try {
          restoreRawMathWidgets(this.view);
        } finally {
          this.isMutatingTables = false;
        }
      }

      cleanup() {
        this.destroyed = true;
        this.clearHoverDelayTimer();
        if (this.hoverRaf !== null) {
          if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(this.hoverRaf);
          } else {
            clearTimeout(this.hoverRaf);
          }
          this.hoverRaf = null;
        }
        if (this.cursorRaf !== null) {
          if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(this.cursorRaf);
          } else {
            clearTimeout(this.cursorRaf);
          }
          this.cursorRaf = null;
        }
        if (this.view?.contentDOM) {
          this.view.contentDOM.removeEventListener('mousemove', this.onMouseMove);
          this.view.contentDOM.removeEventListener('mouseleave', this.onMouseLeave);
          this.view.contentDOM.removeEventListener('focus', this.onFocus, true);
          this.view.contentDOM.removeEventListener('blur', this.onBlur, true);
        }
        if (this.view?.scrollDOM) {
          this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
        }
        this.disconnectObserver();
        this.restoreTableWidgets();
        this.hidePopover(true);
        this.hideGuardHintChip(true);
      }

      destroy() {
        this.cleanup();
        plugin.controllers.delete(this);
      }
    },
  );

  return [
    mathCompartment.of([]),
    widgetCompartment.of([]),
    hintCompartment.of([]),
    controllerExtension,
  ];
}

module.exports = {
  createEditorExtensions,
  createPerEditorExtensions,
};
