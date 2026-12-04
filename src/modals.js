const { Modal, Notice } = require('obsidian');

const { inspectNoteDollars, applyEscapePositions } = require('./scanner');

class BulkApplyConfirmationModal extends Modal {
  constructor(app, plugin, disablePreview) {
    super(app);
    this.plugin = plugin;
    this.disablePreview = disablePreview;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    const overrideCount = Object.keys(this.plugin.settings.noteOverrides).length;
    const action = this.plugin.t(this.disablePreview ? 'actionDisable' : 'actionEnable');
    const title = this.plugin.t(this.disablePreview ? 'modalDisableTitle' : 'modalEnableTitle');

    contentEl.createEl('h2', { text: title });
    contentEl.createEl('p', {
      text: this.plugin.t('modalDescription', { action, count: overrideCount }),
    });
    contentEl.createEl('p', { text: this.plugin.t('modalStorage') });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancel = buttons.createEl('button', { text: this.plugin.t('cancel') });
    cancel.addEventListener('click', () => this.close());

    const confirmText = this.plugin.t(this.disablePreview ? 'confirmDisable' : 'confirmEnable');
    const confirm = buttons.createEl('button', {
      text: confirmText,
      cls: this.disablePreview ? 'mod-warning' : 'mod-cta',
    });
    confirm.addEventListener('click', async () => {
      confirm.disabled = true;
      cancel.disabled = true;
      confirm.setText(this.plugin.t('applying'));
      try {
        await this.plugin.applyToAllNotes(this.disablePreview);
        this.close();
      } catch (error) {
        console.error(`[Math Preview Control] ${this.plugin.t('consoleBulk')}`, error);
        new Notice(`Math Preview Control: ${this.plugin.t('noticeBulkSaveError')}`);
        confirm.disabled = false;
        cancel.disabled = false;
        confirm.setText(confirmText);
      }
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

class FolderRuleConflictModal extends Modal {
  constructor(app, plugin, folderPath, ruleValue, counts, onComplete) {
    super(app);
    this.plugin = plugin;
    this.folderPath = folderPath;
    this.ruleValue = ruleValue;
    this.counts = counts;
    this.onComplete = onComplete;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();

    const title = this.ruleValue === null
      ? this.plugin.t('folderModalTitleClear', { path: this.folderPath })
      : this.plugin.t('folderModalTitleSet', {
          path: this.folderPath,
          mode: this.plugin.getModeLabel(this.ruleValue),
        });

    contentEl.createEl('h2', { text: title });
    contentEl.createEl('p', {
      text: this.plugin.t('folderModalDesc', {
        notes: this.counts.notes,
        folders: this.counts.folders,
      }),
    });
    contentEl.createEl('p', { text: this.plugin.t('folderModalHint') });

    const buttons = contentEl.createDiv({ cls: 'modal-button-container' });
    const cancelBtn = buttons.createEl('button', { text: this.plugin.t('cancel') });
    const keepBtn = buttons.createEl('button', { text: this.plugin.t('folderModalKeep') });
    const overwriteBtn = buttons.createEl('button', {
      text: this.plugin.t('folderModalOverwrite'),
      cls: this.ruleValue === 'disabled' ? 'mod-warning' : 'mod-cta',
    });

    const applyChoice = async (overwriteChildren) => {
      cancelBtn.disabled = true;
      keepBtn.disabled = true;
      overwriteBtn.disabled = true;
      await this.plugin.setFolderRule(this.folderPath, this.ruleValue, { overwriteChildren });
      this.close();
      if (typeof this.onComplete === 'function') this.onComplete();
    };

    cancelBtn.addEventListener('click', () => this.close());
    keepBtn.addEventListener('click', () => {
      void applyChoice(false);
    });
    overwriteBtn.addEventListener('click', () => {
      void applyChoice(true);
    });
  }

  onClose() {
    this.contentEl.empty();
  }
}

class NoteDollarAuditModal extends Modal {
  constructor(app, plugin, file, editor) {
    super(app);
    this.plugin = plugin;
    this.file = file;
    this.editor = editor;
    this.snapshotText = editor ? editor.getValue() : '';
    const customPatterns = plugin.settings.smartPatternFilter
      ? plugin.settings.customIgnorePatterns
      : [];
    const presets = plugin.settings.smartPatternFilter
      ? plugin.settings.patternPresets
      : { currency: false, localization: false, shell: false, phpPerl: false, frontend: false };
    this.report = inspectNoteDollars(this.snapshotText, customPatterns, presets);
    this.filter = 'all';
    this.selectedIds = new Set(
      this.report.items.filter((item) => item.escapable).map((item) => item.id),
    );
  }

  getReasonLabel(reason) {
    switch (reason) {
      case 'format-specifier':
        return this.plugin.t('auditReasonFormat');
      case 'prefixed-currency':
        return this.plugin.t('auditReasonPrefixedCurrency');
      case 'currency':
        return this.plugin.t('auditReasonCurrency');
      case 'shell-variable':
        return this.plugin.t('auditReasonShell');
      case 'custom-prefix':
        return this.plugin.t('auditReasonCustom');
      case 'inline-math':
        return this.plugin.t('auditReasonInlineMath');
      case 'display-math':
        return this.plugin.t('auditReasonDisplayMath');
      default:
        return this.plugin.t('auditReasonUnmatched');
    }
  }

  getFilteredItems() {
    if (this.filter === 'non-math') {
      return this.report.items.filter((item) => item.kind === 'non-math');
    }
    if (this.filter === 'math') {
      return this.report.items.filter((item) => item.kind !== 'non-math');
    }
    return this.report.items;
  }

  jumpToItem(item) {
    if (!this.editor) return;
    const pos = {
      line: Math.max(0, item.lineNumber - 1),
      ch: Math.max(0, item.column - 1),
    };
    this.close();
    try {
      this.editor.setCursor(pos);
      if (typeof this.editor.scrollIntoView === 'function') {
        this.editor.scrollIntoView({ from: pos, to: pos }, true);
      }
      if (typeof this.editor.focus === 'function') {
        this.editor.focus();
      }
    } catch (_error) {
      // Ignore if editor is no longer active.
    }
  }

  renderLineSnippet(containerEl, item, isChecked) {
    const codeEl = containerEl.createDiv({ cls: 'mpc-audit-preview' });
    const rawLine = item.lineText || '';

    if (item.kind === 'non-math' && item.dollarOffsetInLine >= 0) {
      const idx = item.dollarOffsetInLine;
      const start = Math.max(0, idx - 26);
      const end = Math.min(rawLine.length, idx + 38);
      const prefix = (start > 0 ? '…' : '') + rawLine.slice(start, idx);
      const suffix = rawLine.slice(idx + 1, end) + (end < rawLine.length ? '…' : '');

      if (prefix) codeEl.createSpan({ text: prefix });
      const mark = codeEl.createSpan({
        text: isChecked ? '\\$' : '$',
        cls: isChecked ? 'mpc-audit-highlight is-escaped-preview' : 'mpc-audit-highlight',
      });
      mark.setAttribute('title', item.snippet);
      if (suffix) codeEl.createSpan({ text: suffix });
      return;
    }

    codeEl.createSpan({ text: item.snippet, cls: 'mpc-audit-math-snippet' });
  }

  applySelectedEscapes() {
    if (!this.editor) return;
    const currentText = this.editor.getValue();
    if (currentText !== this.snapshotText) {
      new Notice(this.plugin.t('noticeAuditEditorChanged'));
      return;
    }

    const positions = this.report.items
      .filter((item) => item.escapable && this.selectedIds.has(item.id))
      .map((item) => item.escapePos);

    if (positions.length === 0) return;

    const { rangeFrom, rangeTo, replacement, count } = applyEscapePositions(
      this.snapshotText,
      positions,
    );

    if (count === 0) return;

    const fromPos = this.editor.offsetToPos(rangeFrom);
    const toPos = this.editor.offsetToPos(rangeTo);
    this.editor.replaceRange(replacement, fromPos, toPos);
    new Notice(
      this.plugin.t('noticeEscapedNoteDollars', {
        name: this.file?.basename || 'note',
        count,
      }),
    );
    this.close();
  }

  renderBody() {
    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl('h2', {
      text: this.plugin.t('auditModalTitle', { name: this.file?.basename || '' }),
      cls: 'mpc-audit-title',
    });
    contentEl.createEl('p', {
      text: this.plugin.t('auditModalSubtitle'),
      cls: 'mpc-audit-subtitle',
    });

    const mathCount = this.report.inlineMathCount + this.report.displayMathCount;

    // Filter tabs + bulk selection bar
    const toolbarEl = contentEl.createDiv({ cls: 'mpc-audit-toolbar' });
    const filterGroup = toolbarEl.createDiv({ cls: 'mpc-audit-filters', attr: { role: 'tablist' } });
    const filterDefs = [
      { id: 'all', label: this.plugin.t('auditFilterAll', { count: this.report.total }) },
      { id: 'non-math', label: this.plugin.t('auditFilterNonMath', { count: this.report.nonMathCount }) },
      { id: 'math', label: this.plugin.t('auditFilterMath', { count: mathCount }) },
    ];

    for (const def of filterDefs) {
      const btn = filterGroup.createEl('button', {
        text: def.label,
        cls: `mpc-audit-filter-btn${this.filter === def.id ? ' is-active' : ''}`,
        attr: {
          type: 'button',
          role: 'tab',
          'aria-selected': this.filter === def.id ? 'true' : 'false',
        },
      });
      btn.addEventListener('click', () => {
        if (this.filter === def.id) return;
        this.filter = def.id;
        this.renderBody();
      });
    }

    if (this.report.nonMathCount > 0) {
      const selControls = toolbarEl.createDiv({ cls: 'mpc-audit-sel-controls' });
      const selectAllBtn = selControls.createEl('button', {
        text: this.plugin.t('auditSelectAll'),
        cls: 'mpc-audit-link-btn',
        attr: { type: 'button' },
      });
      selectAllBtn.addEventListener('click', () => {
        for (const item of this.report.items) {
          if (item.escapable) this.selectedIds.add(item.id);
        }
        this.renderBody();
      });

      const deselectAllBtn = selControls.createEl('button', {
        text: this.plugin.t('auditDeselectAll'),
        cls: 'mpc-audit-link-btn',
        attr: { type: 'button' },
      });
      deselectAllBtn.addEventListener('click', () => {
        this.selectedIds.clear();
        this.renderBody();
      });
    }

    // Items list
    const listEl = contentEl.createDiv({ cls: 'mpc-audit-list' });
    const visibleItems = this.getFilteredItems();

    if (this.report.total === 0) {
      listEl.createEl('p', {
        text: this.plugin.t('auditEmptyAll'),
        cls: 'mpc-audit-empty',
      });
    } else if (visibleItems.length === 0) {
      listEl.createEl('p', {
        text: this.plugin.t('auditEmptyFilter'),
        cls: 'mpc-audit-empty',
      });
    } else {
      for (const item of visibleItems) {
        const isChecked = item.escapable && this.selectedIds.has(item.id);
        const rowEl = listEl.createDiv({
          cls: `mpc-audit-item is-${item.kind}${isChecked ? ' is-selected' : ''}`,
        });

        const leftEl = rowEl.createDiv({ cls: 'mpc-audit-item-left' });
        if (item.escapable) {
          const checkbox = leftEl.createEl('input', {
            type: 'checkbox',
            cls: 'mpc-audit-checkbox',
          });
          checkbox.checked = isChecked;
          checkbox.addEventListener('change', () => {
            if (checkbox.checked) this.selectedIds.add(item.id);
            else this.selectedIds.delete(item.id);
            this.renderBody();
          });
        } else {
          leftEl.createSpan({ cls: 'mpc-audit-checkbox-spacer' });
        }

        const lineBtn = leftEl.createEl('button', {
          text: `L${item.lineNumber}`,
          cls: 'mpc-audit-line-btn',
          attr: {
            type: 'button',
            title: this.plugin.t('auditJumpTitle', { line: item.lineNumber }),
          },
        });
        lineBtn.addEventListener('click', () => this.jumpToItem(item));

        const bodyEl = rowEl.createDiv({ cls: 'mpc-audit-item-body' });
        const metaEl = bodyEl.createDiv({ cls: 'mpc-audit-item-meta' });

        const kindKey =
          item.kind === 'non-math'
            ? 'auditBadgeNonMath'
            : item.kind === 'display-math'
              ? 'auditBadgeDisplayMath'
              : 'auditBadgeInlineMath';
        metaEl.createSpan({
          text: this.plugin.t(kindKey),
          cls: `mpc-audit-badge is-${item.kind}`,
        });

        if (item.inTable) {
          metaEl.createSpan({
            text: this.plugin.t('auditBadgeTable'),
            cls: 'mpc-audit-badge is-table',
          });
        }

        metaEl.createSpan({
          text: this.getReasonLabel(item.reason),
          cls: 'mpc-audit-reason',
        });

        this.renderLineSnippet(bodyEl, item, isChecked);
      }
    }

    // Footer buttons
    const footerEl = contentEl.createDiv({ cls: 'mpc-audit-footer' });
    if (this.report.nonMathCount > 0) {
      footerEl.createSpan({
        text: this.plugin.t('auditSelectedCount', { count: this.selectedIds.size }),
        cls: 'mpc-audit-selected-summary',
      });
    }

    const buttonsEl = footerEl.createDiv({ cls: 'modal-button-container mpc-audit-buttons' });
    const closeBtn = buttonsEl.createEl('button', {
      text: this.plugin.t(this.report.nonMathCount > 0 ? 'cancel' : 'auditCloseButton'),
    });
    closeBtn.addEventListener('click', () => this.close());

    if (this.report.nonMathCount > 0) {
      const applyBtn = buttonsEl.createEl('button', {
        text: this.plugin.t('auditApplyButton', { count: this.selectedIds.size }),
        cls: 'mod-cta',
      });
      applyBtn.disabled = this.selectedIds.size === 0;
      applyBtn.addEventListener('click', () => this.applySelectedEscapes());
    }
  }

  onOpen() {
    this.modalEl?.addClass?.('mpc-audit-modal');
    this.renderBody();
  }

  onClose() {
    this.contentEl.empty();
  }
}

module.exports = {
  BulkApplyConfirmationModal,
  FolderRuleConflictModal,
  NoteDollarAuditModal,
};
