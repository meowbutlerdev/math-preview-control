const {
  Plugin,
  Notice,
  Menu,
  TFile,
  TFolder,
  Platform,
  normalizePath,
  setIcon,
} = require('obsidian');

const { Compartment, Prec } = require('@codemirror/state');
const { StreamLanguage, ensureSyntaxTree } = require('@codemirror/language');
const { ViewPlugin } = require('@codemirror/view');

const {
  HEADER_VISIBILITY_OPTIONS,
  POPOVER_MODES,
  GUARD_HINT_CHIP_MODES,
  GLOB_PRECEDENCE_OPTIONS,
  SESSION_LIFETIME_OPTIONS,
  DEFAULT_PATTERN_PRESETS,
  DEFAULT_SETTINGS,
} = require('./constants');
const { STRINGS, interpolate, detectObsidianLanguage } = require('./i18n');
const {
  normalizeVaultPath,
  isDescendantPath,
  normalizeTag,
  parseTagList,
  parseCustomIgnorePatterns,
  normalizeHoverDelay,
  normalizePatternPresets,
  getEffectiveCustomPatterns,
  getAncestorFolderPaths,
  isValidMode,
  isValidOffMode,
  parseFrontmatterMathMode,
  getEditorFile,
  isLivePreview,
  isInLivePreview,
  isNestedTableCellEditor,
  normalizeGlobPattern,
  normalizeGlobRules,
  compileGlobToRegExp,
  matchGlobPattern,
  findMatchingGlobRule,
  buildRuleExportPayload,
  parseRuleImportPayload,
  applyImportedRules,
} = require('./utils');
const {
  isTableDelimiterLine,
  isTableCandidateLine,
  isStreamTableLine,
  splitMarkdownTableRow,
  extractMathSpansFromCell,
  extractMathSpanDetailsFromCell,
  findMarkdownTableNearLine,
  findCalloutMathNearLine,
  extractMathFallback,
  findInlineMathInLine,
  findDisplayMathBlocks,
  stripBlockquotePrefix,
  findGuardedNonMathHints,
  findGuardedNonMathHintAtPosition,
  findMathAtPosition,
  escapeNonMathDollarsInSelection,
  inspectNoteDollars,
  applyEscapePositions,
  extractCustomPrefixCandidate,
  detectLatexSyntaxError,
  classifyNonMathDollarReason,
  parseRawMathString,
  isFormatSpecifierDollar,
  isPhpPerlVariableDollar,
  isShellVariableDollar,
  isPrefixedCurrencyDollar,
  isCustomIgnoredDollar,
  isCurrencyAmountStart,
  isLikelyNonMathContent,
} = require('./scanner');
const {
  ensureMathJaxLoaded,
  createMathPreviewField,
  createSmartGuardHintsField,
  blockMathPreviewField,
  guardedMathPreviewFieldSmart,
  guardedMathPreviewFieldBasic,
} = require('./widgets');
const { MathPreviewPopover, GuardHintChip } = require('./popover');
const {
  BulkApplyConfirmationModal,
  FolderRuleConflictModal,
  NoteDollarAuditModal,
} = require('./modals');
const { MathPreviewControlSettingTab } = require('./settings-tab');

class MathPreviewControlPlugin extends Plugin {
  async onload() {
    this.isLoaded = true;
    this.controllers = new Set();
    this.viewActionButtons = new WeakMap();
    this.sessionOverrides = new Map();
    this.saveQueue = Promise.resolve();
    this.statusBarEl = null;
    this.settingTab = null;
    this.smartFieldCache = new Map();
    this.guardHintFieldCache = new Map();
    this.lastSerializedSnapshot = '';
    this.lastKnownDataStatKey = '';
    this.isSyncingFromDisk = false;
    this.lastDiskSyncCheckAt = 0;
    this.popover = new MathPreviewPopover(this);
    this.popoverOwner = null;
    this.guardHintChip = new GuardHintChip();
    this.guardHintChipOwner = null;

    await this.loadSettings();
    void ensureMathJaxLoaded();
    this.registerSettingsTab();
    this.registerCommands();
    this.registerContextMenus();
    this.registerStatusBar();
    this.registerVaultEvents();

    let extensions;
    try {
      extensions = this.createEditorExtensions();
    } catch (error) {
      console.error('[Math Preview Control] Could not create the no-math editor extension.', error);
      new Notice(`Math Preview Control: ${this.t('noticeEditorUnavailable')}`);
      return;
    }

    this.registerPerEditorExtension(extensions);
    this.updateUiIndicators();
  }

  onunload() {
    this.isLoaded = false;
    for (const controller of this.controllers) {
      controller.cleanup();
    }
    this.controllers.clear();
    if (this.popover) {
      this.popover.destroy();
      this.popover = null;
    }
    this.popoverOwner = null;
    if (this.guardHintChip) {
      this.guardHintChip.destroy();
      this.guardHintChip = null;
    }
    this.guardHintChipOwner = null;
    this.settingTab = null;
    this.sessionOverrides?.clear();
    this.smartFieldCache?.clear();
    this.guardHintFieldCache?.clear();
    this.removeAllHeaderButtons();
  }

  getActivePatternPresets() {
    if (!this.settings?.smartPatternFilter) {
      return { currency: false, localization: false, shell: false, phpPerl: false, frontend: false };
    }
    return normalizePatternPresets(this.settings?.patternPresets);
  }

  getPresetCacheKey(presets) {
    const p = normalizePatternPresets(presets);
    return `${p.currency ? 1 : 0}${p.localization ? 1 : 0}${p.shell ? 1 : 0}${p.phpPerl ? 1 : 0}${p.frontend ? 1 : 0}`;
  }

  formatGuardHintTooltip(reason) {
    let labelKey = 'auditReasonUnmatched';
    if (reason === 'format-specifier') labelKey = 'auditReasonFormat';
    else if (reason === 'prefixed-currency') labelKey = 'auditReasonPrefixedCurrency';
    else if (reason === 'currency') labelKey = 'auditReasonCurrency';
    else if (reason === 'shell-variable') labelKey = 'auditReasonShell';
    else if (reason === 'custom-prefix') labelKey = 'auditReasonCustom';
    return this.t('guardHintTooltip', { reason: this.t(labelKey) });
  }

  getGuardedMathField(smartFilter) {
    if (!smartFilter) return guardedMathPreviewFieldBasic;
    const customPatterns = Array.isArray(this.settings?.customIgnorePatterns)
      ? this.settings.customIgnorePatterns
      : [];
    const presets = normalizePatternPresets(this.settings?.patternPresets);
    const presetKey = this.getPresetCacheKey(presets);
    const defaultKey = this.getPresetCacheKey(DEFAULT_PATTERN_PRESETS);
    if (customPatterns.length === 0 && presetKey === defaultKey) {
      return guardedMathPreviewFieldSmart;
    }
    const cacheKey = `${presetKey}:${customPatterns.join('\0')}`;
    if (!this.smartFieldCache) this.smartFieldCache = new Map();
    let field = this.smartFieldCache.get(cacheKey);
    if (!field) {
      field = createMathPreviewField(true, true, [...customPatterns], presets);
      if (this.smartFieldCache.size > 16) this.smartFieldCache.clear();
      this.smartFieldCache.set(cacheKey, field);
    }
    return field;
  }

  getSmartGuardHintsField() {
    const customPatterns = Array.isArray(this.settings?.customIgnorePatterns)
      ? this.settings.customIgnorePatterns
      : [];
    const presets = normalizePatternPresets(this.settings?.patternPresets);
    const lang = this.getResolvedLanguage();
    const cacheKey = `${lang}:${this.getPresetCacheKey(presets)}:${customPatterns.join('\0')}`;
    if (!this.guardHintFieldCache) this.guardHintFieldCache = new Map();
    let field = this.guardHintFieldCache.get(cacheKey);
    if (!field) {
      field = createSmartGuardHintsField(
        [...customPatterns],
        presets,
        (reason) => this.formatGuardHintTooltip(reason),
      );
      if (this.guardHintFieldCache.size > 16) this.guardHintFieldCache.clear();
      this.guardHintFieldCache.set(cacheKey, field);
    }
    return field;
  }

  getResolvedLanguage() {
    if (this.settings?.interfaceLanguage === 'ko') return 'ko';
    if (this.settings?.interfaceLanguage === 'en') return 'en';
    return detectObsidianLanguage();
  }

  t(key, values) {
    const language = this.getResolvedLanguage();
    const template = STRINGS[language][key] || STRINGS.en[key] || key;
    return interpolate(template, values);
  }

  getModeLabel(mode) {
    switch (mode) {
      case 'disabled':
        return this.t('modeDisabled');
      case 'tables-only':
        return this.t('modeTablesOnly');
      case 'inline-only':
        return this.t('modeInlineOnly');
      default:
        return this.t('modeEnabled');
    }
  }

  getModeShortLabel(mode) {
    switch (mode) {
      case 'disabled':
        return this.t('modeShortDisabled');
      case 'tables-only':
        return this.t('modeShortTablesOnly');
      case 'inline-only':
        return this.t('modeShortInlineOnly');
      default:
        return this.t('modeShortEnabled');
    }
  }

  getModeIcon(mode) {
    switch (mode) {
      case 'disabled':
        return 'code-2';
      case 'tables-only':
        return 'table';
      case 'inline-only':
        return 'braces';
      default:
        return 'sigma';
    }
  }

  normalizeSettingsData(stored = {}) {
    const raw = stored && typeof stored === 'object' ? stored : {};

    const interfaceLanguage =
      raw.interfaceLanguage === 'ko' ||
      raw.interfaceLanguage === 'en' ||
      raw.interfaceLanguage === 'auto'
        ? raw.interfaceLanguage
        : DEFAULT_SETTINGS.interfaceLanguage;

    let defaultMode = DEFAULT_SETTINGS.defaultMode;
    if (isValidMode(raw.defaultMode)) {
      defaultMode = raw.defaultMode;
    } else if (typeof raw.defaultDisabled === 'boolean') {
      defaultMode = raw.defaultDisabled ? 'disabled' : 'enabled';
    } else if (typeof raw.disableMathPreviewForNewNotes === 'boolean') {
      defaultMode = raw.disableMathPreviewForNewNotes ? 'disabled' : 'enabled';
    }

    const preferredOffMode = isValidOffMode(raw.preferredOffMode)
      ? raw.preferredOffMode
      : DEFAULT_SETTINGS.preferredOffMode;

    const sessionOverrideLifetime = SESSION_LIFETIME_OPTIONS.has(raw.sessionOverrideLifetime)
      ? raw.sessionOverrideLifetime
      : DEFAULT_SETTINGS.sessionOverrideLifetime;

    const showStatusBar =
      typeof raw.showStatusBar === 'boolean'
        ? raw.showStatusBar
        : DEFAULT_SETTINGS.showStatusBar;

    const headerButtonVisibility = HEADER_VISIBILITY_OPTIONS.has(raw.headerButtonVisibility)
      ? raw.headerButtonVisibility
      : DEFAULT_SETTINGS.headerButtonVisibility;

    const guardSingleLineMath =
      typeof raw.guardSingleLineMath === 'boolean'
        ? raw.guardSingleLineMath
        : DEFAULT_SETTINGS.guardSingleLineMath;

    const smartPatternFilter =
      typeof raw.smartPatternFilter === 'boolean'
        ? raw.smartPatternFilter
        : DEFAULT_SETTINGS.smartPatternFilter;

    const patternPresets = normalizePatternPresets(raw.patternPresets);

    const showSmartGuardHints =
      typeof raw.showSmartGuardHints === 'boolean'
        ? raw.showSmartGuardHints
        : DEFAULT_SETTINGS.showSmartGuardHints;

    const guardHintChipMode = GUARD_HINT_CHIP_MODES.has(raw.guardHintChipMode)
      ? raw.guardHintChipMode
      : DEFAULT_SETTINGS.guardHintChipMode;

    const customIgnorePatterns = parseCustomIgnorePatterns(raw.customIgnorePatterns);

    const hoverPreviewMode = POPOVER_MODES.has(raw.hoverPreviewMode)
      ? raw.hoverPreviewMode
      : DEFAULT_SETTINGS.hoverPreviewMode;

    const hoverPreviewDelay = normalizeHoverDelay(
      raw.hoverPreviewDelay !== undefined
        ? raw.hoverPreviewDelay
        : DEFAULT_SETTINGS.hoverPreviewDelay,
    );

    const readFrontmatterProperty =
      typeof raw.readFrontmatterProperty === 'boolean'
        ? raw.readFrontmatterProperty
        : DEFAULT_SETTINGS.readFrontmatterProperty;

    const disabledTags = Array.isArray(raw.disabledTags)
      ? [...new Set(raw.disabledTags.map(normalizeTag).filter(Boolean))].sort()
      : [];

    const tagMode = isValidOffMode(raw.tagMode)
      ? raw.tagMode
      : DEFAULT_SETTINGS.tagMode;

    const globRulePrecedence = GLOB_PRECEDENCE_OPTIONS.has(raw.globRulePrecedence)
      ? raw.globRulePrecedence
      : DEFAULT_SETTINGS.globRulePrecedence;

    const globRules = normalizeGlobRules(raw.globRules);

    const folderRules = {};
    if (raw.folderRules && typeof raw.folderRules === 'object') {
      for (const [rawPath, value] of Object.entries(raw.folderRules)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && isValidMode(value)) {
          folderRules[normalized] = value;
        }
      }
    }

    const noteOverrides = {};
    if (raw.noteOverrides && typeof raw.noteOverrides === 'object') {
      for (const [rawPath, value] of Object.entries(raw.noteOverrides)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && normalized !== '/' && isValidMode(value)) {
          noteOverrides[normalized] = value;
        }
      }
    } else if (Array.isArray(raw.disabledNotePaths)) {
      for (const rawPath of raw.disabledNotePaths) {
        if (typeof rawPath !== 'string') continue;
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && normalized !== '/') {
          noteOverrides[normalized] = 'disabled';
        }
      }
    }

    return {
      interfaceLanguage,
      defaultMode,
      preferredOffMode,
      sessionOverrideLifetime,
      showStatusBar,
      headerButtonVisibility,
      guardSingleLineMath,
      smartPatternFilter,
      patternPresets,
      showSmartGuardHints,
      guardHintChipMode,
      customIgnorePatterns,
      hoverPreviewMode,
      hoverPreviewDelay,
      readFrontmatterProperty,
      disabledTags,
      tagMode,
      globRulePrecedence,
      globRules,
      folderRules,
      noteOverrides,
    };
  }

  buildSettingsSnapshot(settingsObj) {
    const sortedFolders = {};
    for (const key of Object.keys(settingsObj.folderRules).sort()) {
      sortedFolders[key] = settingsObj.folderRules[key];
    }

    const sortedOverrides = {};
    for (const key of Object.keys(settingsObj.noteOverrides).sort()) {
      sortedOverrides[key] = settingsObj.noteOverrides[key];
    }

    return {
      interfaceLanguage: settingsObj.interfaceLanguage,
      defaultMode: settingsObj.defaultMode,
      preferredOffMode: settingsObj.preferredOffMode,
      sessionOverrideLifetime: SESSION_LIFETIME_OPTIONS.has(settingsObj.sessionOverrideLifetime)
        ? settingsObj.sessionOverrideLifetime
        : DEFAULT_SETTINGS.sessionOverrideLifetime,
      showStatusBar: settingsObj.showStatusBar,
      headerButtonVisibility: settingsObj.headerButtonVisibility,
      guardSingleLineMath: settingsObj.guardSingleLineMath,
      smartPatternFilter: settingsObj.smartPatternFilter,
      patternPresets: normalizePatternPresets(settingsObj.patternPresets),
      showSmartGuardHints: Boolean(settingsObj.showSmartGuardHints),
      guardHintChipMode: GUARD_HINT_CHIP_MODES.has(settingsObj.guardHintChipMode)
        ? settingsObj.guardHintChipMode
        : DEFAULT_SETTINGS.guardHintChipMode,
      customIgnorePatterns: [...settingsObj.customIgnorePatterns].sort(),
      hoverPreviewMode: settingsObj.hoverPreviewMode,
      hoverPreviewDelay: normalizeHoverDelay(settingsObj.hoverPreviewDelay),
      readFrontmatterProperty: settingsObj.readFrontmatterProperty,
      disabledTags: [...settingsObj.disabledTags].sort(),
      tagMode: settingsObj.tagMode,
      globRulePrecedence: GLOB_PRECEDENCE_OPTIONS.has(settingsObj.globRulePrecedence)
        ? settingsObj.globRulePrecedence
        : DEFAULT_SETTINGS.globRulePrecedence,
      globRules: normalizeGlobRules(settingsObj.globRules),
      folderRules: sortedFolders,
      noteOverrides: sortedOverrides,
    };
  }

  getDataFilePath() {
    const configDir = this.app?.vault?.configDir || '.obsidian';
    const pluginDir =
      this.manifest?.dir || `${configDir}/plugins/${this.manifest?.id || 'math-preview-control'}`;
    return normalizePath(`${pluginDir}/data.json`);
  }

  async recordDataFileStat() {
    try {
      const stat = await this.app?.vault?.adapter?.stat?.(this.getDataFilePath());
      if (stat && typeof stat.mtime === 'number' && typeof stat.size === 'number') {
        this.lastKnownDataStatKey = `${stat.mtime}:${stat.size}`;
      }
    } catch (_error) {
      // Ignore adapter stat failures on unsupported environments.
    }
  }

  async checkDataFileStatAndSync() {
    if (!this.isLoaded || this.isSyncingFromDisk) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const isSettingsOpen = Boolean(this.settingTab?.containerEl?.isConnected);
    if (!Platform?.isMobile && !isSettingsOpen) return;

    try {
      const stat = await this.app?.vault?.adapter?.stat?.(this.getDataFilePath());
      if (!stat || typeof stat.mtime !== 'number' || typeof stat.size !== 'number') return;
      const statKey = `${stat.mtime}:${stat.size}`;
      if (!this.lastKnownDataStatKey) {
        this.lastKnownDataStatKey = statKey;
        return;
      }
      if (statKey === this.lastKnownDataStatKey) return;
      this.lastKnownDataStatKey = statKey;
      await this.syncSettingsFromDiskIfChanged(true);
    } catch (_error) {
      // Ignore transient filesystem stat errors during sync.
    }
  }

  async loadSettings() {
    const stored = (await this.loadData()) || {};
    this.settings = this.normalizeSettingsData(stored);
    this.lastSerializedSnapshot = JSON.stringify(this.buildSettingsSnapshot(this.settings));
    await this.recordDataFileStat();
  }

  persistData() {
    const snapshot = this.buildSettingsSnapshot(this.settings);
    const serialized = JSON.stringify(snapshot);

    this.saveQueue = this.saveQueue
      .catch(() => undefined)
      .then(async () => {
        await this.saveData(snapshot);
        this.lastSerializedSnapshot = serialized;
        await this.recordDataFileStat();
      });

    return this.saveQueue;
  }

  async syncSettingsFromDiskIfChanged(force = false) {
    if (!this.isLoaded || this.isSyncingFromDisk) return false;
    const now = Date.now();
    if (!force && now - this.lastDiskSyncCheckAt < 2500) return false;
    this.lastDiskSyncCheckAt = now;
    this.isSyncingFromDisk = true;

    try {
      await this.saveQueue.catch(() => undefined);
      if (!this.isLoaded) return false;
      const stored = (await this.loadData()) || {};
      const candidate = this.normalizeSettingsData(stored);
      const serialized = JSON.stringify(this.buildSettingsSnapshot(candidate));
      await this.recordDataFileStat();
      if (serialized === this.lastSerializedSnapshot) return false;

      this.settings = candidate;
      this.lastSerializedSnapshot = serialized;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      return true;
    } catch (_error) {
      return false;
    } finally {
      this.isSyncingFromDisk = false;
    }
  }

  async onExternalSettingsChange() {
    await this.syncSettingsFromDiskIfChanged(true);
  }

  async addCustomIgnorePrefix(rawPrefix) {
    const parsed = parseCustomIgnorePatterns([rawPrefix]);
    if (parsed.length === 0) return;
    const prefix = parsed[0];
    const previous = this.settings.customIgnorePatterns;
    if (previous.includes(prefix)) return;

    this.settings.customIgnorePatterns = parseCustomIgnorePatterns([...previous, prefix]);
    try {
      await this.persistData();
      this.refreshAllEditors();
      this.refreshSettingTabIfVisible();
      new Notice(this.t('noticeCustomPrefixAdded', { prefix }));
    } catch (error) {
      this.settings.customIgnorePatterns = previous;
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  registerSettingsTab() {
    this.settingTab = new MathPreviewControlSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
  }

  refreshSettingTabIfVisible() {
    if (this.settingTab?.containerEl?.isConnected) {
      this.settingTab.display();
    }
  }

  findEditorForFile(file) {
    if (!(file instanceof TFile)) return null;
    const activeView = this.app.workspace.activeLeaf?.view;
    if (activeView?.file?.path === file.path && activeView?.editor) {
      return activeView.editor;
    }
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      if (leaf.view?.file?.path === file.path && leaf.view?.editor) {
        return leaf.view.editor;
      }
    }
    return null;
  }

  openNoteDollarAuditModal(file, editor = null) {
    const targetFile = file || this.app.workspace.getActiveFile();
    if (!(targetFile instanceof TFile) || targetFile.extension.toLowerCase() !== 'md') return;
    const targetEditor = editor || this.findEditorForFile(targetFile);
    if (!targetEditor) return;
    new NoteDollarAuditModal(this.app, this, targetFile, targetEditor).open();
  }

  registerCommands() {
    this.addCommand({
      id: 'toggle-math-preview-for-current-note',
      name: this.t('commandToggle'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) void this.toggleCurrentNote(file);
        return true;
      },
    });

    this.addCommand({
      id: 'toggle-math-preview-temporarily-for-current-note',
      name: this.t('commandSessionTempToggle'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) this.toggleCurrentNoteTemporarily(file);
        return true;
      },
    });

    this.addCommand({
      id: 'clear-temporary-math-preview-for-current-note',
      name: this.t('commandClearSessionOverride'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available =
          file instanceof TFile &&
          file.extension.toLowerCase() === 'md' &&
          this.sessionOverrides.has(file.path);
        if (!available) return false;
        if (!checking) this.clearSessionOverride(file);
        return true;
      },
    });

    this.addCommand({
      id: 'set-math-preview-enabled-for-current-note',
      name: this.t('commandSetEnabled'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) void this.setNoteMode(file, 'enabled');
        return true;
      },
    });

    this.addCommand({
      id: 'set-math-preview-disabled-for-current-note',
      name: this.t('commandSetDisabled'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) void this.setNoteMode(file, 'disabled');
        return true;
      },
    });

    this.addCommand({
      id: 'set-math-preview-tables-only-for-current-note',
      name: this.t('commandSetTablesOnly'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) void this.setNoteMode(file, 'tables-only');
        return true;
      },
    });

    this.addCommand({
      id: 'set-math-preview-inline-only-for-current-note',
      name: this.t('commandSetInlineOnly'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file instanceof TFile && file.extension.toLowerCase() === 'md';
        if (!available) return false;
        if (!checking) void this.setNoteMode(file, 'inline-only');
        return true;
      },
    });

    this.addCommand({
      id: 'reset-math-preview-for-current-note',
      name: this.t('commandResetOverride'),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available =
          file instanceof TFile &&
          file.extension.toLowerCase() === 'md' &&
          Object.prototype.hasOwnProperty.call(this.settings.noteOverrides, file.path);
        if (!available) return false;
        if (!checking) void this.resetNoteOverride(file);
        return true;
      },
    });

    this.addCommand({
      id: 'escape-non-math-dollars-in-selection',
      name: this.t('commandEscapeSelection'),
      editorCheckCallback: (checking, editor) => {
        if (!editor || typeof editor.somethingSelected !== 'function' || !editor.somethingSelected()) {
          return false;
        }
        if (checking) return true;
        this.escapeNonMathDollarsInEditor(editor);
        return true;
      },
    });

    this.addCommand({
      id: 'inspect-and-escape-note-dollars',
      name: this.t('commandInspectNoteDollars'),
      editorCheckCallback: (checking, editor, view) => {
        const file = view?.file || this.app.workspace.getActiveFile();
        const available = Boolean(
          editor && file instanceof TFile && file.extension.toLowerCase() === 'md',
        );
        if (!available) return false;
        if (checking) return true;
        this.openNoteDollarAuditModal(file, editor);
        return true;
      },
    });

    this.addCommand({
      id: 'copy-selection-with-safe-escaped-dollars',
      name: this.t('commandSafeCopySelection'),
      editorCheckCallback: (checking, editor) => {
        if (!editor || typeof editor.somethingSelected !== 'function' || !editor.somethingSelected()) {
          return false;
        }
        if (checking) return true;
        void this.safeCopyWithEscapedDollars(editor, true);
        return true;
      },
    });

    this.addCommand({
      id: 'copy-note-with-safe-escaped-dollars',
      name: this.t('commandSafeCopyNote'),
      editorCheckCallback: (checking, editor, view) => {
        const file = view?.file || this.app.workspace.getActiveFile();
        const available = Boolean(
          editor && file instanceof TFile && file.extension.toLowerCase() === 'md',
        );
        if (!available) return false;
        if (checking) return true;
        void this.safeCopyWithEscapedDollars(editor, false);
        return true;
      },
    });

    this.addCommand({
      id: 'disable-math-preview-for-all-notes',
      name: this.t('commandDisableAll'),
      callback: () => new BulkApplyConfirmationModal(this.app, this, true).open(),
    });

    this.addCommand({
      id: 'enable-math-preview-for-all-notes',
      name: this.t('commandEnableAll'),
      callback: () => new BulkApplyConfirmationModal(this.app, this, false).open(),
    });
  }

  escapeNonMathDollarsInEditor(editor) {
    const fromPos = editor.getCursor('from');
    const toPos = editor.getCursor('to');
    const selFrom = editor.posToOffset(fromPos);
    const selTo = editor.posToOffset(toPos);
    const fullText = editor.getValue();
    const customPatterns = this.settings.smartPatternFilter
      ? this.settings.customIgnorePatterns
      : [];
    const presets = this.getActivePatternPresets();
    const { text, count } = escapeNonMathDollarsInSelection(
      fullText,
      selFrom,
      selTo,
      customPatterns,
      presets,
    );

    if (count === 0) {
      new Notice(this.t('noticeNoDollarsToEscape'));
      return;
    }

    editor.replaceRange(text, fromPos, toPos);
    new Notice(this.t('noticeEscapedDollars', { count }));
  }

  async safeCopyWithEscapedDollars(editor, selectionOnly = false) {
    const fullText = editor.getValue();
    let selFrom = 0;
    let selTo = fullText.length;

    if (selectionOnly && typeof editor.somethingSelected === 'function' && editor.somethingSelected()) {
      const fromPos = editor.getCursor('from');
      const toPos = editor.getCursor('to');
      selFrom = editor.posToOffset(fromPos);
      selTo = editor.posToOffset(toPos);
    }

    const customPatterns = this.settings.smartPatternFilter
      ? this.settings.customIgnorePatterns
      : [];
    const presets = this.getActivePatternPresets();
    const { text, count } = escapeNonMathDollarsInSelection(
      fullText,
      selFrom,
      selTo,
      customPatterns,
      presets,
    );

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      if (count > 0) {
        new Notice(this.t('noticeSafeCopyDone', { count }));
      } else {
        new Notice(this.t('noticeSafeCopyNone'));
      }
    } catch (_error) {
      new Notice(this.t('noticeCopyFailed'));
    }
  }

  populateNoteMathMenu(targetMenu, file, prefix = '') {
    const resolved = this.resolveMathStateWithChain(file);
    const hasSession = this.sessionOverrides.has(file.path);
    const hasOverride = Object.prototype.hasOwnProperty.call(
      this.settings.noteOverrides,
      file.path,
    );

    const reason = this.getResolvedReasonText(resolved);
    targetMenu.addItem((subItem) => {
      subItem
        .setTitle(`${prefix}${this.t('menuActiveSource', { reason })}`)
        .setIcon('info');
      if (Platform?.isMobile) {
        subItem.onClick(() => {
          new Notice(
            `${this.getModeLabel(resolved.mode)} (${reason})`,
          );
        });
      } else {
        subItem.setDisabled(true);
      }
    });

    if (resolved.chain.length > 1) {
      const chainText = this.formatInheritanceChain(resolved.chain);
      targetMenu.addItem((subItem) => {
        subItem
          .setTitle(`${prefix}${this.t('menuInheritanceChain', { chain: chainText })}`)
          .setIcon('git-branch');
        if (Platform?.isMobile) {
          subItem.onClick(() => {
            new Notice(chainText);
          });
        } else {
          subItem.setDisabled(true);
        }
      });
    }

    if (!prefix) {
      targetMenu.addSeparator();
    }

    const noteOptions = [
      { mode: 'enabled', key: 'menuNoteEnable' },
      { mode: 'disabled', key: 'menuNoteDisable' },
      { mode: 'tables-only', key: 'menuNoteTablesOnly' },
      { mode: 'inline-only', key: 'menuNoteInlineOnly' },
    ];

    for (const opt of noteOptions) {
      targetMenu.addItem((subItem) => {
        const isActive = !hasSession && resolved.mode === opt.mode;
        subItem
          .setTitle(`${prefix}${this.t(opt.key)}`)
          .setIcon(isActive ? 'check' : this.getModeIcon(opt.mode))
          .onClick(() => {
            void this.setNoteMode(file, opt.mode);
          });
      });
    }

    targetMenu.addSeparator();
    const nextTempMode =
      resolved.mode === 'enabled' ? this.settings.preferredOffMode : 'enabled';
    targetMenu.addItem((subItem) => {
      subItem
        .setTitle(
          `${prefix}${this.t('menuSessionTempToggle', { mode: this.getModeShortLabel(nextTempMode) })}`,
        )
        .setIcon('clock')
        .onClick(() => {
          this.setSessionMode(file, nextTempMode);
        });
    });

    if (hasSession && resolved.inherited) {
      const inheritedText = this.getResolvedReasonText(resolved.inherited);
      targetMenu.addItem((subItem) => {
        subItem
          .setTitle(`${prefix}${this.t('menuClearSessionOverride', { inherited: inheritedText })}`)
          .setIcon('rotate-ccw')
          .onClick(() => {
            this.clearSessionOverride(file);
          });
      });
    }

    const editor = this.findEditorForFile(file);
    if (editor) {
      targetMenu.addSeparator();
      targetMenu.addItem((subItem) => {
        subItem
          .setTitle(`${prefix}${this.t('menuInspectNoteDollars')}`)
          .setIcon('search-check')
          .onClick(() => {
            this.openNoteDollarAuditModal(file, editor);
          });
      });
      targetMenu.addItem((subItem) => {
        subItem
          .setTitle(`${prefix}${this.t('menuSafeCopyNote')}`)
          .setIcon('copy')
          .onClick(() => {
            void this.safeCopyWithEscapedDollars(editor, false);
          });
      });
    }

    if (hasOverride) {
      const nextAfterNote =
        resolved.chain.find((entry) => entry.source !== 'session' && entry.source !== 'note') ||
        { source: 'default', detail: null };
      const inheritedLabel = this.getResolvedReasonText(nextAfterNote);
      targetMenu.addSeparator();
      targetMenu.addItem((subItem) => {
        subItem
          .setTitle(`${prefix}${this.t('menuResetNote', { inherited: inheritedLabel })}`)
          .setIcon('rotate-ccw')
          .onClick(() => {
            void this.resetNoteOverride(file);
          });
      });
    }
  }

  registerContextMenus() {
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
          menu.addItem((rootItem) => {
            rootItem.setTitle(this.t('menuRootTitle')).setIcon('sigma');
            if (typeof rootItem.setSubmenu === 'function') {
              const submenu = rootItem.setSubmenu();
              this.populateNoteMathMenu(submenu, file);
            } else {
              this.populateNoteMathMenu(menu, file, `${this.t('menuRootTitle')}: `);
            }
          });
          return;
        }

        if (file instanceof TFolder) {
          const folderPath = normalizeVaultPath(file.path);
          const existingRule = this.settings.folderRules[folderPath];

          const folderOptions = [
            { mode: 'enabled', key: 'menuFolderEnable' },
            { mode: 'disabled', key: 'menuFolderDisable' },
            { mode: 'tables-only', key: 'menuFolderTablesOnly' },
            { mode: 'inline-only', key: 'menuFolderInlineOnly' },
          ];

          const populateFolderMenu = (targetMenu, prefix = '') => {
            for (const opt of folderOptions) {
              targetMenu.addItem((subItem) => {
                const isActive = existingRule === opt.mode;
                subItem
                  .setTitle(`${prefix}${this.t(opt.key)}`)
                  .setIcon(isActive ? 'check' : this.getModeIcon(opt.mode))
                  .onClick(() => {
                    this.requestFolderRuleChange(folderPath, opt.mode);
                  });
              });
            }

            if (existingRule) {
              targetMenu.addSeparator();
              targetMenu.addItem((subItem) => {
                subItem
                  .setTitle(`${prefix}${this.t('menuClearFolderRule')}`)
                  .setIcon('rotate-ccw')
                  .onClick(() => {
                    this.requestFolderRuleChange(folderPath, null);
                  });
              });
            }
          };

          menu.addItem((rootItem) => {
            rootItem.setTitle(this.t('menuRootTitle')).setIcon('sigma');
            if (typeof rootItem.setSubmenu === 'function') {
              const submenu = rootItem.setSubmenu();
              populateFolderMenu(submenu);
            } else {
              populateFolderMenu(menu, `${this.t('menuRootTitle')}: `);
            }
          });
        }
      }),
    );
  }

  registerStatusBar() {
    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass('mpc-status-bar-item');
    this.statusBarEl.setAttribute('role', 'button');
    this.statusBarEl.setAttribute('tabindex', '0');

    this.registerDomEvent(this.statusBarEl, 'click', () => {
      const file = this.app.workspace.getActiveFile();
      if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
        void this.toggleCurrentNote(file);
      }
    });

    this.registerDomEvent(this.statusBarEl, 'contextmenu', (event) => {
      const file = this.app.workspace.getActiveFile();
      if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
      event.preventDefault();
      const menu = new Menu();
      this.populateNoteMathMenu(menu, file);
      menu.showAtMouseEvent(event);
    });

    this.registerDomEvent(this.statusBarEl, 'keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const file = this.app.workspace.getActiveFile();
      if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
        void this.toggleCurrentNote(file);
      }
    });

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => {
      this.hideAllPopovers();
      this.updateUiIndicators();
      void this.syncSettingsFromDiskIfChanged(false);
    }));
    this.registerEvent(this.app.workspace.on('file-open', () => {
      this.hideAllPopovers();
      this.updateUiIndicators();
      void this.syncSettingsFromDiskIfChanged(false);
    }));
    this.registerEvent(this.app.workspace.on('layout-change', () => {
      this.pruneClosedSessionOverrides();
      this.updateUiIndicators();
    }));
    if (typeof window !== 'undefined') {
      this.registerDomEvent(window, 'focus', () => {
        void this.syncSettingsFromDiskIfChanged(true);
      });
    }
    if (typeof document !== 'undefined') {
      this.registerDomEvent(document, 'visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void this.syncSettingsFromDiskIfChanged(true);
        }
      });
    }
  }

  shouldShowHeaderButton() {
    if (this.settings.headerButtonVisibility === 'hidden') return false;
    if (this.settings.headerButtonVisibility === 'always') return true;
    return Boolean(Platform?.isMobile);
  }

  getResolvedReasonText(resolved) {
    if (resolved.source === 'session') return this.t('reasonSession');
    if (resolved.source === 'note') return this.t('reasonNote');
    if (resolved.source === 'frontmatter') {
      return this.t('reasonFrontmatter', { detail: resolved.detail });
    }
    if (resolved.source === 'folder') {
      return this.t('reasonFolder', { detail: resolved.detail });
    }
    if (resolved.source === 'glob') {
      return this.t('reasonGlob', { detail: resolved.detail });
    }
    if (resolved.source === 'tag') {
      return this.t('reasonTag', { detail: resolved.detail });
    }
    return this.t('reasonDefault');
  }

  formatInheritanceChain(chain) {
    if (!Array.isArray(chain) || chain.length === 0) return '';
    return chain
      .map((entry) => `${this.getResolvedReasonText(entry)} (${this.getModeShortLabel(entry.mode)})`)
      .join(' → ');
  }

  buildTooltipForFile(file) {
    const resolved = this.resolveMathStateWithChain(file);
    const reason = this.getResolvedReasonText(resolved);
    const tooltip = resolved.inherited
      ? this.t('statusTooltipInherited', {
          mode: this.getModeLabel(resolved.mode),
          reason,
          inherited: this.getResolvedReasonText(resolved.inherited),
        })
      : this.t('statusTooltip', {
          mode: this.getModeLabel(resolved.mode),
          reason,
        });

    return { resolved, tooltip };
  }

  updateStatusBar() {
    if (!this.statusBarEl) return;

    const file = this.app.workspace.getActiveFile();
    const isMarkdown = file instanceof TFile && file.extension.toLowerCase() === 'md';

    if (!this.settings.showStatusBar || !isMarkdown) {
      this.statusBarEl.style.display = 'none';
      return;
    }

    const { resolved, tooltip } = this.buildTooltipForFile(file);
    const isSession = resolved.source === 'session';
    this.statusBarEl.style.display = '';
    this.statusBarEl.setText(
      `${this.t('statusBarPrefix', { mode: this.getModeShortLabel(resolved.mode) })}${isSession ? this.t('statusBarTempSuffix') : ''}`,
    );
    this.statusBarEl.toggleClass('is-math-disabled', resolved.mode !== 'enabled');
    this.statusBarEl.toggleClass('is-session-override', isSession);
    this.statusBarEl.setAttribute('aria-label', tooltip);
    this.statusBarEl.setAttribute('title', tooltip);
  }

  removeAllHeaderButtons() {
    const leaves = this.app.workspace.getLeavesOfType('markdown');
    for (const leaf of leaves) {
      const view = leaf.view;
      if (!view) continue;
      const existing = this.viewActionButtons.get(view);
      if (existing) {
        existing.remove();
        this.viewActionButtons.delete(view);
      }
    }
  }

  syncHeaderButtons() {
    const show = this.shouldShowHeaderButton();
    const leaves = this.app.workspace.getLeavesOfType('markdown');

    for (const leaf of leaves) {
      const view = leaf.view;
      if (!view || typeof view.addAction !== 'function') continue;

      let buttonEl = this.viewActionButtons.get(view);
      if (!show) {
        if (buttonEl) {
          buttonEl.remove();
          this.viewActionButtons.delete(view);
        }
        continue;
      }

      const file = view.file;
      const isMarkdown = file instanceof TFile && file.extension.toLowerCase() === 'md';
      if (!isMarkdown) {
        if (buttonEl) buttonEl.style.display = 'none';
        continue;
      }

      const { resolved, tooltip } = this.buildTooltipForFile(file);
      const isSession = resolved.source === 'session';
      const iconName = this.getModeIcon(resolved.mode);

      if (!buttonEl || !buttonEl.isConnected) {
        buttonEl = view.addAction(iconName, tooltip, () => {
          const currentFile = view.file;
          if (currentFile instanceof TFile && currentFile.extension.toLowerCase() === 'md') {
            void this.toggleCurrentNote(currentFile);
          }
        });
        buttonEl.addClass('mpc-header-action');
        this.viewActionButtons.set(view, buttonEl);
      }

      buttonEl.style.display = '';
      if (typeof setIcon === 'function') {
        setIcon(buttonEl, iconName);
      }
      buttonEl.toggleClass('is-math-disabled', resolved.mode !== 'enabled');
      buttonEl.toggleClass('is-session-override', isSession);
      buttonEl.setAttribute('aria-label', tooltip);
      buttonEl.setAttribute('title', tooltip);
    }
  }

  updateUiIndicators() {
    this.updateStatusBar();
    this.syncHeaderButtons();
  }

  shouldShowGuardHintChip() {
    if (!this.settings?.smartPatternFilter || !this.settings?.showSmartGuardHints) return false;
    const mode = this.settings.guardHintChipMode;
    if (mode === 'off') return false;
    if (mode === 'always') return true;
    return Boolean(Platform?.isMobile);
  }

  hideAllPopovers() {
    for (const controller of this.controllers) {
      controller.clearHoverDelayTimer();
      controller.isHoveringMath = false;
    }
    this.popoverOwner = null;
    if (this.popover) this.popover.hide(true);
    this.guardHintChipOwner = null;
    if (this.guardHintChip) this.guardHintChip.hide();
  }

  registerVaultEvents() {
    this.registerEvent(
      this.app.vault.on('rename', (file, oldPath) => {
        const normalizedOld = normalizeVaultPath(oldPath);
        const normalizedNew = normalizeVaultPath(file.path);
        const oldPrefix = normalizedOld === '/' ? '' : `${normalizedOld}/`;
        let changed = false;

        const nextOverrides = {};
        for (const [path, value] of Object.entries(this.settings.noteOverrides)) {
          if (path === normalizedOld) {
            if (normalizedNew.toLowerCase().endsWith('.md')) {
              nextOverrides[normalizedNew] = value;
            }
            changed = true;
          } else if (oldPrefix && path.startsWith(oldPrefix)) {
            const updated = normalizeVaultPath(`${normalizedNew}${path.slice(normalizedOld.length)}`);
            if (updated.toLowerCase().endsWith('.md')) {
              nextOverrides[updated] = value;
            }
            changed = true;
          } else {
            nextOverrides[path] = value;
          }
        }
        this.settings.noteOverrides = nextOverrides;

        const nextFolderRules = {};
        for (const [path, value] of Object.entries(this.settings.folderRules)) {
          if (path === normalizedOld) {
            nextFolderRules[normalizedNew] = value;
            changed = true;
          } else if (oldPrefix && path.startsWith(oldPrefix)) {
            const updated = normalizeVaultPath(`${normalizedNew}${path.slice(normalizedOld.length)}`);
            nextFolderRules[updated] = value;
            changed = true;
          } else {
            nextFolderRules[path] = value;
          }
        }
        this.settings.folderRules = nextFolderRules;

        if (this.sessionOverrides.size > 0) {
          const nextSession = new Map();
          for (const [path, value] of this.sessionOverrides.entries()) {
            if (path === normalizedOld) {
              if (normalizedNew.toLowerCase().endsWith('.md')) {
                nextSession.set(normalizedNew, value);
              }
            } else if (oldPrefix && path.startsWith(oldPrefix)) {
              const updated = normalizeVaultPath(`${normalizedNew}${path.slice(normalizedOld.length)}`);
              if (updated.toLowerCase().endsWith('.md')) {
                nextSession.set(updated, value);
              }
            } else {
              nextSession.set(path, value);
            }
          }
          this.sessionOverrides = nextSession;
        }

        if (changed) {
          void this.persistData().catch((error) => {
            console.error(`[Math Preview Control] ${this.t('consoleRename')}`, error);
          });
          this.refreshSettingTabIfVisible();
        }
        this.refreshAllEditors();
        this.updateUiIndicators();
      }),
    );

    this.registerEvent(
      this.app.vault.on('delete', (file) => {
        const normalizedDeleted = normalizeVaultPath(file.path);
        const prefix = normalizedDeleted === '/' ? '' : `${normalizedDeleted}/`;
        let changed = false;
        let sessionChanged = false;

        for (const path of Object.keys(this.settings.noteOverrides)) {
          if (path === normalizedDeleted || (prefix && path.startsWith(prefix))) {
            delete this.settings.noteOverrides[path];
            changed = true;
          }
        }

        for (const path of Object.keys(this.settings.folderRules)) {
          if (path === normalizedDeleted || (prefix && path.startsWith(prefix))) {
            delete this.settings.folderRules[path];
            changed = true;
          }
        }

        for (const path of [...this.sessionOverrides.keys()]) {
          if (path === normalizedDeleted || (prefix && path.startsWith(prefix))) {
            this.sessionOverrides.delete(path);
            sessionChanged = true;
          }
        }

        if (changed) {
          void this.persistData().catch((error) => {
            console.error(`[Math Preview Control] ${this.t('consoleDelete')}`, error);
          });
          this.refreshSettingTabIfVisible();
        }
        if (changed || sessionChanged) {
          this.refreshAllEditors();
          this.updateUiIndicators();
        }
      }),
    );

    this.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
        if (this.settings.disabledTags.length === 0 && !this.settings.readFrontmatterProperty) return;
        this.refreshEditorsForFile(file);
        this.updateUiIndicators();
      }),
    );

    this.registerEvent(
      this.app.vault.on('raw', (rawPath) => {
        if (typeof rawPath !== 'string') return;
        if (normalizePath(rawPath) === this.getDataFilePath()) {
          void this.syncSettingsFromDiskIfChanged(true);
        }
      }),
    );

    if (typeof window !== 'undefined' && typeof window.setInterval === 'function') {
      this.registerInterval(
        window.setInterval(() => {
          void this.checkDataFileStatAndSync();
        }, 3500),
      );
    }

    this.app.workspace.onLayoutReady(() => {
      if (!this.isLoaded) return;
      void this.removeStalePaths().catch((error) => {
        console.error(`[Math Preview Control] ${this.t('consoleRemoveStale')}`, error);
      });
      this.updateUiIndicators();
    });
  }

  async removeStalePaths() {
    let changed = false;

    for (const path of Object.keys(this.settings.noteOverrides)) {
      const abstractFile = this.app.vault.getAbstractFileByPath(path);
      if (!(abstractFile instanceof TFile) || abstractFile.extension.toLowerCase() !== 'md') {
        delete this.settings.noteOverrides[path];
        changed = true;
      }
    }

    for (const folderPath of Object.keys(this.settings.folderRules)) {
      if (folderPath === '/') continue;
      const abstractFile = this.app.vault.getAbstractFileByPath(folderPath);
      if (!(abstractFile instanceof TFolder)) {
        delete this.settings.folderRules[folderPath];
        changed = true;
      }
    }

    if (changed) {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
    }
  }

  countDescendantRules(folderPath) {
    const normalized = normalizeVaultPath(folderPath);
    let notes = 0;
    let folders = 0;

    for (const path of Object.keys(this.settings.noteOverrides)) {
      if (isDescendantPath(path, normalized)) notes += 1;
    }

    for (const path of Object.keys(this.settings.folderRules)) {
      if (isDescendantPath(path, normalized)) folders += 1;
    }

    return { notes, folders, total: notes + folders };
  }

  requestFolderRuleChange(folderPath, ruleValue, onComplete) {
    const normalized = normalizeVaultPath(folderPath);
    if (!normalized) return;

    const counts = this.countDescendantRules(normalized);
    if (counts.total > 0) {
      new FolderRuleConflictModal(
        this.app,
        this,
        normalized,
        ruleValue,
        counts,
        onComplete,
      ).open();
      return;
    }

    void this.setFolderRule(normalized, ruleValue, { overwriteChildren: false }).then(() => {
      if (typeof onComplete === 'function') onComplete();
    });
  }

  getFileTags(file) {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return [];

    const tags = new Set();

    if (Array.isArray(cache.tags)) {
      for (const entry of cache.tags) {
        const tag = normalizeTag(entry?.tag);
        if (tag) tags.add(tag);
      }
    }

    const fmTags = cache.frontmatter?.tags ?? cache.frontmatter?.tag;
    if (Array.isArray(fmTags)) {
      for (const entry of fmTags) {
        const tag = normalizeTag(String(entry));
        if (tag) tags.add(tag);
      }
    } else if (typeof fmTags === 'string') {
      for (const tag of parseTagList(fmTags)) {
        tags.add(tag);
      }
    }

    return [...tags];
  }

  findMatchingDisabledTag(file) {
    if (!this.settings.disabledTags.length) return null;
    const fileTags = this.getFileTags(file);
    if (!fileTags.length) return null;

    for (const ruleTag of this.settings.disabledTags) {
      for (const noteTag of fileTags) {
        if (noteTag === ruleTag || noteTag.startsWith(`${ruleTag}/`)) {
          return ruleTag;
        }
      }
    }
    return null;
  }

  getFrontmatterMathMode(file) {
    if (!this.settings.readFrontmatterProperty) return null;
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!frontmatter || typeof frontmatter !== 'object') return null;

    let rawValue = frontmatter['math-preview'];
    if (rawValue === undefined) {
      for (const [key, val] of Object.entries(frontmatter)) {
        if (key.toLowerCase() === 'math-preview') {
          rawValue = val;
          break;
        }
      }
    }
    return parseFrontmatterMathMode(rawValue);
  }

  resolveMathStateWithChain(file) {
    const defaultMode = isValidMode(this.settings?.defaultMode)
      ? this.settings.defaultMode
      : 'enabled';

    if (!(file instanceof TFile)) {
      const fallback = { mode: 'enabled', source: 'default', detail: null };
      return {
        mode: 'enabled',
        disabled: false,
        source: 'default',
        detail: null,
        chain: [fallback],
        inherited: null,
      };
    }

    const chain = [];

    const sessionMode = this.sessionOverrides?.get(file.path);
    if (isValidMode(sessionMode)) {
      chain.push({ mode: sessionMode, source: 'session', detail: file.path });
    }

    const noteRule = this.settings.noteOverrides?.[file.path];
    if (isValidMode(noteRule)) {
      chain.push({ mode: noteRule, source: 'note', detail: file.path });
    }

    const frontmatterMode = this.getFrontmatterMathMode(file);
    if (isValidMode(frontmatterMode)) {
      chain.push({ mode: frontmatterMode, source: 'frontmatter', detail: 'math-preview' });
    }

    let folderEntry = null;
    const ancestors = getAncestorFolderPaths(file.path);
    for (const folderPath of ancestors) {
      const folderRule = this.settings.folderRules?.[folderPath];
      if (isValidMode(folderRule)) {
        folderEntry = { mode: folderRule, source: 'folder', detail: folderPath };
        break;
      }
    }

    const matchedGlob = findMatchingGlobRule(file.path, this.settings.globRules);
    const globEntry = matchedGlob
      ? { mode: matchedGlob.mode, source: 'glob', detail: matchedGlob.pattern }
      : null;

    if (this.settings.globRulePrecedence === 'before-folder') {
      if (globEntry) chain.push(globEntry);
      if (folderEntry) chain.push(folderEntry);
    } else {
      if (folderEntry) chain.push(folderEntry);
      if (globEntry) chain.push(globEntry);
    }

    const matchedTag = this.findMatchingDisabledTag(file);
    if (matchedTag) {
      const tagMode = isValidOffMode(this.settings.tagMode) ? this.settings.tagMode : 'disabled';
      chain.push({ mode: tagMode, source: 'tag', detail: `#${matchedTag}` });
    }

    chain.push({ mode: defaultMode, source: 'default', detail: null });

    const active = chain[0];
    const inherited = chain.length > 1 ? chain[1] : null;
    return {
      mode: active.mode,
      disabled: active.mode !== 'enabled',
      source: active.source,
      detail: active.detail,
      chain,
      inherited,
    };
  }

  resolveMathState(file) {
    return this.resolveMathStateWithChain(file);
  }

  createEditorExtensions() {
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

  registerPerEditorExtension({ noMathExtension, tableNoMathExtension }) {
    const mathCompartment = new Compartment();
    const widgetCompartment = new Compartment();
    const hintCompartment = new Compartment();
    const plugin = this;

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

          // 1. Check raw table-cell math elements (.mpc-raw-math-source).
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
              const langKey = showHints ? plugin.getResolvedLanguage() : '';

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
                  mathWidgetExtension = blockMathPreviewField;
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
          if (!this.view?.contentDOM) return;
          const widgets = this.view.contentDOM.querySelectorAll('.cm-table-widget');
          const callouts = this.view.contentDOM.querySelectorAll('.cm-callout');
          if (!widgets.length && !callouts.length) return;

          const disableAllInTables = this.appliedMode !== 'enabled';
          const filterFalsePositivesOnly =
            this.appliedMode === 'enabled' && Boolean(plugin.settings.smartPatternFilter);

          this.isMutatingTables = true;
          try {
            const doc = this.view.state.doc;

            if (widgets.length && (disableAllInTables || filterFalsePositivesOnly)) {
              for (const widgetEl of widgets) {
                const tableEl = widgetEl.querySelector('table');
                if (!tableEl) continue;

                let parsedRows = null;
                try {
                  const pos = this.view.posAtDOM(widgetEl);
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
                    const customPatterns = plugin.settings.smartPatternFilter
                      ? plugin.settings.customIgnorePatterns
                      : [];
                    const spanDetails = mdCell
                      ? extractMathSpanDetailsFromCell(mdCell, customPatterns, plugin.getActivePatternPresets())
                      : [];

                    mathElements.forEach((mathEl, mathIndex) => {
                      const detail = spanDetails[mathIndex] || null;
                      const rawText = detail ? detail.raw : extractMathFallback(mathEl);

                      const shouldShowRaw = disableAllInTables
                        ? Boolean(rawText)
                        : Boolean(detail && detail.isFalsePositive && rawText);

                      if (shouldShowRaw) {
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
                      } else if (mathEl.classList.contains('mpc-raw-math-active')) {
                        mathEl.classList.remove('mpc-raw-math-active');
                        const sourceEl = mathEl.querySelector(':scope > .mpc-raw-math-source');
                        if (sourceEl) sourceEl.remove();
                      }
                    });
                  });
                });
              }
            }

            // Sync Callout widgets (.cm-callout) in Live Preview:
            // - disabled: show raw source for both inline and block math
            // - inline-only: show raw source for inline math, keep block $$ rendered
            if (callouts.length) {
              const disableCalloutBlocks = this.appliedMode === 'disabled';
              const disableCalloutInline =
                this.appliedMode === 'disabled' || this.appliedMode === 'inline-only';

              for (const calloutEl of callouts) {
                const mathElements = calloutEl.querySelectorAll('.math.math-inline, .math.math-block');
                if (!mathElements.length) continue;

                let parsedCallout = null;
                try {
                  const pos = this.view.posAtDOM(calloutEl);
                  if (typeof pos === 'number' && pos >= 0 && pos <= doc.length) {
                    const lineNo = doc.lineAt(pos).number;
                    parsedCallout = findCalloutMathNearLine(doc, lineNo);
                  }
                } catch (_error) {
                  parsedCallout = null;
                }

                let blockIdx = 0;
                let inlineIdx = 0;

                for (const mathEl of mathElements) {
                  if (mathEl.closest('.cm-table-widget')) continue;
                  const isBlock = mathEl.classList.contains('math-block');
                  const shouldDisable = isBlock ? disableCalloutBlocks : disableCalloutInline;
                  const docRaw = isBlock
                    ? parsedCallout?.blocks?.[blockIdx]
                    : parsedCallout?.inlines?.[inlineIdx];
                  if (isBlock) blockIdx += 1;
                  else inlineIdx += 1;

                  const rawText = shouldDisable ? (docRaw || extractMathFallback(mathEl)) : null;

                  if (shouldDisable && rawText) {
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
                  } else if (mathEl.classList.contains('mpc-raw-math-active')) {
                    mathEl.classList.remove('mpc-raw-math-active');
                    const sourceEl = mathEl.querySelector(':scope > .mpc-raw-math-source');
                    if (sourceEl) sourceEl.remove();
                  }
                }
              }
            }
          } finally {
            this.isMutatingTables = false;
          }
        }

        restoreTableWidgets() {
          if (!this.view?.contentDOM) return;
          this.isMutatingTables = true;
          try {
            const activeNodes = this.view.contentDOM.querySelectorAll('.math.mpc-raw-math-active');
            for (const mathEl of activeNodes) {
              mathEl.classList.remove('mpc-raw-math-active');
              const sourceEl = mathEl.querySelector(':scope > .mpc-raw-math-source');
              if (sourceEl) sourceEl.remove();
            }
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

    this.registerEditorExtension([
      mathCompartment.of([]),
      widgetCompartment.of([]),
      hintCompartment.of([]),
      controllerExtension,
    ]);
  }

  refreshEditorsForFile(file) {
    for (const controller of this.controllers) {
      const currentFile = getEditorFile(controller.view.state);
      if (currentFile?.path === file.path) controller.scheduleRefresh();
    }
  }

  refreshAllEditors() {
    for (const controller of this.controllers) controller.scheduleRefresh();
  }

  setSessionMode(file, nextMode) {
    if (!(file instanceof TFile) || !isValidMode(nextMode)) return;
    this.sessionOverrides.set(file.path, nextMode);
    this.refreshEditorsForFile(file);
    this.updateUiIndicators();
    new Notice(
      this.t('noticeSessionTempSet', {
        name: file.basename,
        mode: this.getModeLabel(nextMode),
      }),
    );
  }

  toggleCurrentNoteTemporarily(file) {
    if (!(file instanceof TFile)) return;
    const resolved = this.resolveMathState(file);
    const nextMode =
      resolved.mode === 'enabled' ? this.settings.preferredOffMode : 'enabled';
    this.setSessionMode(file, nextMode);
  }

  clearSessionOverride(file) {
    if (!(file instanceof TFile) || !this.sessionOverrides.has(file.path)) return;
    this.sessionOverrides.delete(file.path);
    const nextResolved = this.resolveMathStateWithChain(file);
    this.refreshEditorsForFile(file);
    this.updateUiIndicators();
    new Notice(
      this.t('noticeSessionTempCleared', {
        name: file.basename,
        inherited: this.getResolvedReasonText(nextResolved),
      }),
    );
  }

  pruneClosedSessionOverrides() {
    if (this.sessionOverrides.size === 0) return;
    if (this.settings?.sessionOverrideLifetime === 'until-restart') return;
    const openPaths = new Set();
    const leaves = this.app?.workspace?.getLeavesOfType?.('markdown') || [];
    for (const leaf of leaves) {
      const path = leaf.view?.file?.path;
      if (typeof path === 'string' && path) openPaths.add(path);
    }
    let removed = false;
    for (const path of [...this.sessionOverrides.keys()]) {
      if (!openPaths.has(path)) {
        this.sessionOverrides.delete(path);
        removed = true;
      }
    }
    if (removed) {
      this.updateUiIndicators();
    }
  }

  async toggleCurrentNote(file) {
    const resolved = this.resolveMathState(file);
    const nextMode =
      resolved.mode === 'enabled' ? this.settings.preferredOffMode : 'enabled';
    await this.setNoteMode(file, nextMode);
  }

  async setNoteMode(file, nextMode) {
    if (!isValidMode(nextMode)) return;
    const hadPrevious = Object.prototype.hasOwnProperty.call(this.settings.noteOverrides, file.path);
    const previousValue = this.settings.noteOverrides[file.path];
    const hadSession = this.sessionOverrides.has(file.path);
    const previousSession = this.sessionOverrides.get(file.path);

    this.settings.noteOverrides[file.path] = nextMode;
    if (hadSession) this.sessionOverrides.delete(file.path);

    try {
      await this.persistData();
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      new Notice(
        this.t('noticeModeChanged', {
          name: file.basename,
          mode: this.getModeLabel(nextMode),
        }),
      );
    } catch (error) {
      if (hadPrevious) this.settings.noteOverrides[file.path] = previousValue;
      else delete this.settings.noteOverrides[file.path];
      if (hadSession) this.sessionOverrides.set(file.path, previousSession);
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleToggle')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeToggleError', { name: file.basename })}`);
    }
  }

  async addOrUpdateGlobRule(rawPattern, mode) {
    const pattern = normalizeGlobPattern(rawPattern);
    if (!pattern || !isValidMode(mode)) return;
    const previous = [...(this.settings.globRules || [])];
    const lower = pattern.toLowerCase();
    const idx = previous.findIndex((entry) => entry.pattern.toLowerCase() === lower);
    const next = [...previous];
    if (idx >= 0) {
      next[idx] = { pattern, mode };
    } else {
      next.push({ pattern, mode });
    }
    this.settings.globRules = normalizeGlobRules(next);

    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      new Notice(
        this.t('noticeGlobRuleSaved', {
          pattern,
          mode: this.getModeLabel(mode),
        }),
      );
    } catch (error) {
      this.settings.globRules = previous;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  async removeGlobRule(pattern) {
    const normalized = normalizeGlobPattern(pattern);
    if (!normalized) return;
    const previous = [...(this.settings.globRules || [])];
    const lower = normalized.toLowerCase();
    const next = previous.filter((entry) => entry.pattern.toLowerCase() !== lower);
    if (next.length === previous.length) return;
    this.settings.globRules = next;

    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      new Notice(this.t('noticeGlobRuleRemoved', { pattern: normalized }));
    } catch (error) {
      this.settings.globRules = previous;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  async importRulesSnapshot(imported, options = {}) {
    const strategy = options.strategy === 'replace' ? 'replace' : 'merge';
    const includeSmartGuard = Boolean(options.includeSmartGuard);
    const previous = this.normalizeSettingsData(this.buildSettingsSnapshot(this.settings));
    const merged = applyImportedRules(this.settings, imported, {
      strategy,
      includeSmartGuard,
    });
    this.settings = this.normalizeSettingsData(merged);

    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      const strategyLabel = this.t(
        strategy === 'replace' ? 'jsonStrategyReplace' : 'jsonStrategyMerge',
      );
      new Notice(this.t('noticeJsonImported', { strategy: strategyLabel }));
      return true;
    } catch (error) {
      this.settings = previous;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
      return false;
    }
  }

  async resetNoteOverride(file) {
    await this.resetNoteOverrideByPath(file.path, file.basename);
  }

  async resetNoteOverrideByPath(notePath, displayName = null) {
    if (!Object.prototype.hasOwnProperty.call(this.settings.noteOverrides, notePath)) return;
    const previous = this.settings.noteOverrides[notePath];
    const label = displayName || notePath.split('/').pop()?.replace(/\.md$/i, '') || notePath;
    delete this.settings.noteOverrides[notePath];

    const refreshTarget = () => {
      for (const controller of this.controllers) {
        const currentFile = getEditorFile(controller.view.state);
        if (currentFile?.path === notePath) controller.scheduleRefresh();
      }
    };

    try {
      await this.persistData();
      refreshTarget();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      new Notice(this.t('noticeResetNote', { name: label }));
    } catch (error) {
      this.settings.noteOverrides[notePath] = previous;
      refreshTarget();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleToggle')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeToggleError', { name: label })}`);
    }
  }

  async setFolderRule(folderPath, ruleValue, options = {}) {
    const normalized = normalizeVaultPath(folderPath);
    if (!normalized) return;

    const overwriteChildren = Boolean(options.overwriteChildren);
    const previousFolders = { ...this.settings.folderRules };
    const previousOverrides = { ...this.settings.noteOverrides };
    let clearedChildren = 0;

    if (overwriteChildren) {
      for (const path of Object.keys(this.settings.noteOverrides)) {
        if (isDescendantPath(path, normalized)) {
          delete this.settings.noteOverrides[path];
          clearedChildren += 1;
        }
      }
      for (const path of Object.keys(this.settings.folderRules)) {
        if (isDescendantPath(path, normalized)) {
          delete this.settings.folderRules[path];
          clearedChildren += 1;
        }
      }
    }

    if (ruleValue === null) {
      delete this.settings.folderRules[normalized];
    } else if (isValidMode(ruleValue)) {
      this.settings.folderRules[normalized] = ruleValue;
    } else {
      return;
    }

    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();

      if (ruleValue === null) {
        new Notice(
          this.t(
            clearedChildren > 0 ? 'noticeFolderClearedOverwrite' : 'noticeFolderCleared',
            { path: normalized, count: clearedChildren },
          ),
        );
      } else {
        new Notice(
          this.t(
            clearedChildren > 0 ? 'noticeFolderSetOverwrite' : 'noticeFolderSet',
            {
              path: normalized,
              mode: this.getModeLabel(ruleValue),
              count: clearedChildren,
            },
          ),
        );
      }
    } catch (error) {
      this.settings.folderRules = previousFolders;
      this.settings.noteOverrides = previousOverrides;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  async clearAllNoteOverrides() {
    const previous = { ...this.settings.noteOverrides };
    const count = Object.keys(previous).length;
    if (count === 0) return;

    this.settings.noteOverrides = {};
    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      new Notice(this.t('noticeOverridesCleared', { count }));
    } catch (error) {
      this.settings.noteOverrides = previous;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  async applyToAllNotes(disablePreview) {
    const previousDefault = this.settings.defaultMode;
    const previousOverrides = { ...this.settings.noteOverrides };
    const clearedCount = Object.keys(previousOverrides).length;

    this.settings.defaultMode = disablePreview ? 'disabled' : 'enabled';
    this.settings.noteOverrides = {};

    try {
      await this.persistData();
    } catch (error) {
      this.settings.defaultMode = previousDefault;
      this.settings.noteOverrides = previousOverrides;
      this.refreshAllEditors();
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      throw error;
    }

    this.refreshAllEditors();
    this.updateUiIndicators();
    this.refreshSettingTabIfVisible();
    const action = this.t(disablePreview ? 'actionDisabled' : 'actionEnabled');
    new Notice(this.t('noticeBulkDone', { action, count: clearedCount }));
  }
}

module.exports = MathPreviewControlPlugin;
module.exports._internals = {
  isTableDelimiterLine,
  isTableCandidateLine,
  splitMarkdownTableRow,
  extractMathSpansFromCell,
  extractMathSpanDetailsFromCell,
  findCalloutMathNearLine,
  findInlineMathInLine,
  findDisplayMathBlocks,
  stripBlockquotePrefix,
  findGuardedNonMathHints,
  findGuardedNonMathHintAtPosition,
  findMathAtPosition,
  escapeNonMathDollarsInSelection,
  inspectNoteDollars,
  applyEscapePositions,
  extractCustomPrefixCandidate,
  detectLatexSyntaxError,
  classifyNonMathDollarReason,
  parseRawMathString,
  parseFrontmatterMathMode,
  normalizeHoverDelay,
  normalizePatternPresets,
  getEffectiveCustomPatterns,
  isFormatSpecifierDollar,
  isPhpPerlVariableDollar,
  isShellVariableDollar,
  isPrefixedCurrencyDollar,
  isCustomIgnoredDollar,
  isCurrencyAmountStart,
  isLikelyNonMathContent,
  getAncestorFolderPaths,
  isDescendantPath,
  parseTagList,
  parseCustomIgnorePatterns,
  normalizeGlobPattern,
  normalizeGlobRules,
  compileGlobToRegExp,
  matchGlobPattern,
  findMatchingGlobRule,
  buildRuleExportPayload,
  parseRuleImportPayload,
  applyImportedRules,
};
