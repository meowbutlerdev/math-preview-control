const { Notice, Platform, renderMath, finishRenderMath, setIcon } = require('obsidian');

const { getEffectiveCustomPatterns } = require('./utils');
const { ensureMathJaxLoaded } = require('./widgets');
const { detectLatexSyntaxError, extractCustomPrefixCandidate } = require('./scanner');

class MathPreviewPopover {
  constructor(plugin) {
    this.plugin = plugin;
    this.el = null;
    this.contentEl = null;
    this.errorEl = null;
    this.actionsEl = null;
    this.currentKey = '';
    this.currentTex = '';
    this.currentDisplay = false;
    this.lastAnchorRect = null;
    this.isPointerInside = false;
    this.hideTimer = null;
    this.copiedResetTimer = null;
    this.onViewportChange = this.handleViewportChange.bind(this);
  }

  ensureElement() {
    if (this.el && this.el.isConnected) return this.el;
    if (typeof document === 'undefined' || !document.body) return null;

    this.el = document.createElement('div');
    this.el.className = 'mpc-math-popover is-hidden';

    this.contentEl = document.createElement('div');
    this.contentEl.className = 'mpc-math-popover-content';
    this.el.appendChild(this.contentEl);

    this.errorEl = document.createElement('div');
    this.errorEl.className = 'mpc-math-popover-error is-hidden';
    this.el.appendChild(this.errorEl);

    this.actionsEl = document.createElement('div');
    this.actionsEl.className = 'mpc-math-popover-actions';
    this.el.appendChild(this.actionsEl);

    this.el.addEventListener('mouseenter', () => {
      this.isPointerInside = true;
      this.cancelScheduledHide();
    });

    this.el.addEventListener('mouseleave', () => {
      this.isPointerInside = false;
      this.scheduleHide(140);
    });

    // Prevent clicking popover buttons from stealing editor focus unnecessarily.
    this.el.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    document.body.appendChild(this.el);

    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onViewportChange);
      window.visualViewport.addEventListener('scroll', this.onViewportChange);
    }

    return this.el;
  }

  isVisible() {
    return Boolean(this.el && this.el.isConnected && !this.el.classList.contains('is-hidden'));
  }

  cancelScheduledHide() {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  scheduleHide(delayMs = 160) {
    this.cancelScheduledHide();
    this.hideTimer = setTimeout(() => {
      this.hideTimer = null;
      if (!this.isPointerInside) {
        this.hide();
      }
    }, delayMs);
  }

  formatLatexErrorMessage(errorInfo) {
    if (!errorInfo) return '';
    let detail = errorInfo.detail;
    if (errorInfo.code === 'unclosed-brace') {
      detail = this.plugin.t('latexErrUnclosedBrace');
    } else if (errorInfo.code === 'extra-brace') {
      detail = this.plugin.t('latexErrExtraBrace');
    } else if (errorInfo.code === 'left-right-mismatch') {
      detail = this.plugin.t('latexErrLeftRightMismatch');
    } else if (errorInfo.code === 'trailing-backslash') {
      detail = this.plugin.t('latexErrTrailingBackslash');
    }
    return this.plugin.t('popoverSyntaxError', { detail: detail || 'Syntax error' });
  }

  updateErrorHint(tex) {
    if (!this.errorEl) return;
    const err = detectLatexSyntaxError(tex, this.contentEl);
    if (!err) {
      this.errorEl.textContent = '';
      this.errorEl.classList.add('is-hidden');
      return;
    }
    this.errorEl.textContent = this.formatLatexErrorMessage(err);
    this.errorEl.classList.remove('is-hidden');
  }

  async copyLatexToClipboard(tex, buttonEl) {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(tex);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      new Notice(this.plugin.t('noticeCopiedLatex'));
      if (buttonEl && buttonEl.isConnected) {
        const labelSpan = buttonEl.querySelector('.mpc-popover-btn-label');
        if (labelSpan) labelSpan.textContent = this.plugin.t('popoverCopied');
        if (this.copiedResetTimer !== null) clearTimeout(this.copiedResetTimer);
        this.copiedResetTimer = setTimeout(() => {
          this.copiedResetTimer = null;
          if (labelSpan && labelSpan.isConnected) {
            labelSpan.textContent = this.plugin.t('popoverCopyLatex');
          }
        }, 1200);
      }
    } catch (_error) {
      new Notice(this.plugin.t('noticeCopyFailed'));
    }
  }

  renderActions(tex, display) {
    if (!this.actionsEl) return;
    this.actionsEl.textContent = '';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'mpc-popover-btn';
    copyBtn.setAttribute('aria-label', this.plugin.t('popoverCopyLatex'));

    const copyIcon = document.createElement('span');
    copyIcon.className = 'mpc-popover-btn-icon';
    if (typeof setIcon === 'function') setIcon(copyIcon, 'copy');
    copyBtn.appendChild(copyIcon);

    const copyLabel = document.createElement('span');
    copyLabel.className = 'mpc-popover-btn-label';
    copyLabel.textContent = this.plugin.t('popoverCopyLatex');
    copyBtn.appendChild(copyLabel);

    copyBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void this.copyLatexToClipboard(tex, copyBtn);
    });
    this.actionsEl.appendChild(copyBtn);

    // Offer one-click custom prefix ignore when an inline match looks like a non-math $token.
    if (!display && this.plugin.settings?.smartPatternFilter) {
      const effectivePatterns = getEffectiveCustomPatterns(
        this.plugin.settings.customIgnorePatterns || [],
        this.plugin.settings.patternPresets,
      );
      const candidate = extractCustomPrefixCandidate(tex, effectivePatterns);
      if (candidate) {
        const ignoreBtn = document.createElement('button');
        ignoreBtn.type = 'button';
        ignoreBtn.className = 'mpc-popover-btn mpc-popover-btn-secondary';
        ignoreBtn.setAttribute(
          'aria-label',
          this.plugin.t('popoverIgnorePrefix', { prefix: candidate }),
        );

        const ignoreIcon = document.createElement('span');
        ignoreIcon.className = 'mpc-popover-btn-icon';
        if (typeof setIcon === 'function') setIcon(ignoreIcon, 'ban');
        ignoreBtn.appendChild(ignoreIcon);

        const ignoreLabel = document.createElement('span');
        ignoreLabel.className = 'mpc-popover-btn-label';
        ignoreLabel.textContent = this.plugin.t('popoverIgnorePrefix', { prefix: candidate });
        ignoreBtn.appendChild(ignoreLabel);

        ignoreBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          void this.plugin.addCustomIgnorePrefix(candidate).then(() => {
            this.hide(true);
          });
        });
        this.actionsEl.appendChild(ignoreBtn);
      }
    }
  }

  show(tex, display, anchorRect) {
    if (!tex || !anchorRect) {
      this.hide();
      return;
    }
    this.cancelScheduledHide();
    const el = this.ensureElement();
    if (!el || !this.contentEl) return;

    this.lastAnchorRect = anchorRect;
    const key = `${display ? 'D' : 'I'}:${tex}`;
    if (this.currentKey !== key) {
      this.currentKey = key;
      this.currentTex = tex;
      this.currentDisplay = Boolean(display);
      this.contentEl.textContent = '';

      const renderInto = () => {
        try {
          if (typeof renderMath === 'function') {
            const rendered = renderMath(tex, Boolean(display));
            this.contentEl.textContent = '';
            this.contentEl.appendChild(rendered);
            this.updateErrorHint(tex);
            if (typeof finishRenderMath === 'function') {
              void Promise.resolve(finishRenderMath()).then(() => {
                if (this.currentKey === key && el.isConnected && !el.classList.contains('is-hidden')) {
                  this.updateErrorHint(tex);
                  this.positionNear(this.lastAnchorRect || anchorRect);
                }
              });
            }
            return true;
          }
        } catch (_error) {
          this.updateErrorHint(tex);
        }
        return false;
      };

      if (!renderInto()) {
        this.contentEl.textContent = display ? `$$${tex}$$` : `$${tex}$`;
        this.updateErrorHint(tex);
        void ensureMathJaxLoaded().then(() => {
          if (this.currentKey === key && el.isConnected && !el.classList.contains('is-hidden')) {
            renderInto();
            this.positionNear(this.lastAnchorRect || anchorRect);
          }
        });
      }

      this.renderActions(tex, Boolean(display));
    }

    el.classList.remove('is-hidden');
    this.positionNear(anchorRect);
  }

  handleViewportChange() {
    if (!this.isVisible() || !this.lastAnchorRect) return;
    this.positionNear(this.lastAnchorRect);
  }

  positionNear(rect) {
    if (!this.el || typeof window === 'undefined' || !rect) return;
    const margin = 10;
    const popRect = this.el.getBoundingClientRect();

    // Respect visualViewport on mobile so the popover stays above the virtual keyboard.
    const vv = window.visualViewport;
    const vpLeft = vv ? vv.offsetLeft : 0;
    const vpTop = vv ? vv.offsetTop : 0;
    const vpWidth = vv ? vv.width : (window.innerWidth || 1024);
    const vpHeight = vv ? vv.height : (window.innerHeight || 768);
    const vpRight = vpLeft + vpWidth;
    const vpBottom = vpTop + vpHeight;

    let left = rect.left;
    if (left + popRect.width > vpRight - margin) {
      left = Math.max(vpLeft + margin, vpRight - popRect.width - margin);
    }
    left = Math.max(vpLeft + margin, left);

    // Prefer placing above the anchor (especially helpful on mobile to stay away from keyboard).
    const verticalGap = Platform?.isMobile ? 12 : 8;
    let top = rect.top - popRect.height - verticalGap;
    if (top < vpTop + margin) {
      const belowTop = rect.bottom + verticalGap;
      if (belowTop + popRect.height <= vpBottom - margin) {
        top = belowTop;
      } else {
        top = Math.max(vpTop + margin, vpBottom - popRect.height - margin);
      }
    }
    if (top + popRect.height > vpBottom - margin) {
      top = Math.max(vpTop + margin, vpBottom - popRect.height - margin);
    }

    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  hide(force = false) {
    if (!force && this.isPointerInside) return;
    this.cancelScheduledHide();
    this.isPointerInside = false;
    this.currentKey = '';
    this.currentTex = '';
    this.lastAnchorRect = null;
    if (this.el) {
      this.el.classList.add('is-hidden');
    }
  }

  destroy() {
    this.cancelScheduledHide();
    if (this.copiedResetTimer !== null) {
      clearTimeout(this.copiedResetTimer);
      this.copiedResetTimer = null;
    }
    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.onViewportChange);
      window.visualViewport.removeEventListener('scroll', this.onViewportChange);
    }
    this.isPointerInside = false;
    this.currentKey = '';
    this.currentTex = '';
    this.lastAnchorRect = null;
    if (this.el) {
      this.el.remove();
      this.el = null;
      this.contentEl = null;
      this.errorEl = null;
      this.actionsEl = null;
    }
  }
}

class GuardHintChip {
  constructor() {
    this.el = null;
    this.currentText = '';
    this.lastAnchorRect = null;
    this.onViewportChange = this.handleViewportChange.bind(this);
  }

  ensureElement() {
    if (this.el && this.el.isConnected) return this.el;
    if (typeof document === 'undefined' || !document.body) return null;

    this.el = document.createElement('div');
    this.el.className = 'mpc-guard-hint-chip is-hidden';
    document.body.appendChild(this.el);

    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onViewportChange);
      window.visualViewport.addEventListener('scroll', this.onViewportChange);
    }

    return this.el;
  }

  isVisible() {
    return Boolean(this.el && this.el.isConnected && !this.el.classList.contains('is-hidden'));
  }

  show(text, anchorRect) {
    if (!text || !anchorRect) {
      this.hide();
      return;
    }
    const el = this.ensureElement();
    if (!el) return;

    this.lastAnchorRect = anchorRect;
    if (this.currentText !== text) {
      this.currentText = text;
      el.textContent = text;
    }

    el.classList.remove('is-hidden');
    this.positionNear(anchorRect);
  }

  handleViewportChange() {
    if (!this.isVisible() || !this.lastAnchorRect) return;
    this.positionNear(this.lastAnchorRect);
  }

  positionNear(rect) {
    if (!this.el || typeof window === 'undefined' || !rect) return;
    const margin = 10;
    const chipRect = this.el.getBoundingClientRect();

    const vv = window.visualViewport;
    const vpLeft = vv ? vv.offsetLeft : 0;
    const vpTop = vv ? vv.offsetTop : 0;
    const vpWidth = vv ? vv.width : (window.innerWidth || 1024);
    const vpHeight = vv ? vv.height : (window.innerHeight || 768);
    const vpRight = vpLeft + vpWidth;
    const vpBottom = vpTop + vpHeight;

    let left = rect.left;
    if (left + chipRect.width > vpRight - margin) {
      left = Math.max(vpLeft + margin, vpRight - chipRect.width - margin);
    }
    left = Math.max(vpLeft + margin, left);

    const verticalGap = Platform?.isMobile ? 10 : 6;
    let top = rect.top - chipRect.height - verticalGap;
    if (top < vpTop + margin) {
      const belowTop = rect.bottom + verticalGap;
      if (belowTop + chipRect.height <= vpBottom - margin) {
        top = belowTop;
      } else {
        top = Math.max(vpTop + margin, vpBottom - chipRect.height - margin);
      }
    }
    if (top + chipRect.height > vpBottom - margin) {
      top = Math.max(vpTop + margin, vpBottom - chipRect.height - margin);
    }

    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  hide() {
    this.currentText = '';
    this.lastAnchorRect = null;
    if (this.el) {
      this.el.classList.add('is-hidden');
    }
  }

  destroy() {
    if (typeof window !== 'undefined' && window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.onViewportChange);
      window.visualViewport.removeEventListener('scroll', this.onViewportChange);
    }
    this.currentText = '';
    this.lastAnchorRect = null;
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
  }
}

module.exports = {
  MathPreviewPopover,
  GuardHintChip,
};
