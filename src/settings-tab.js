const { PluginSettingTab, Setting, Notice } = require('obsidian');

const {
  HEADER_VISIBILITY_OPTIONS,
  POPOVER_MODES,
  GUARD_HINT_CHIP_MODES,
  GLOB_PRECEDENCE_OPTIONS,
  SESSION_LIFETIME_OPTIONS,
} = require('./constants');
const {
  normalizeVaultPath,
  normalizeGlobPattern,
  parseTagList,
  parseCustomIgnorePatterns,
  parseCustomIgnorePatternsDetailed,
  normalizeHoverDelay,
  isValidMode,
  isValidOffMode,
} = require('./utils');
const { BulkApplyConfirmationModal, RuleImportExportModal } = require('./modals');

class MathPreviewControlSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.activeTab = 'general';
    this.ruleSearchQuery = '';
    this.ruleModeFilter = 'all';
  }

  addModeOptions(dropdown, includeEnabled = true) {
    if (includeEnabled) {
      dropdown.addOption('enabled', this.plugin.t('modeEnabled'));
    }
    dropdown
      .addOption('disabled', this.plugin.t('modeDisabled'))
      .addOption('tables-only', this.plugin.t('modeTablesOnly'))
      .addOption('inline-only', this.plugin.t('modeInlineOnly'));
    return dropdown;
  }

  renderChipList(cardEl, items, formatLabel, emptyKey, onRemove) {
    const chipArea = cardEl.createDiv({ cls: 'mpc-chip-list' });
    if (!items.length) {
      chipArea.createEl('span', {
        text: this.plugin.t(emptyKey),
        cls: 'mpc-card-empty',
      });
      return;
    }

    for (const item of items) {
      const label = formatLabel(item);
      const chipEl = chipArea.createDiv({ cls: 'mpc-chip' });
      chipEl.createSpan({ text: label, cls: 'mpc-chip-text' });
      const removeBtn = chipEl.createEl('button', {
        text: '×',
        cls: 'mpc-chip-remove',
        attr: {
          type: 'button',
          'aria-label': this.plugin.t('removeChipLabel', { item: label }),
          title: this.plugin.t('removeChipLabel', { item: label }),
        },
      });
      removeBtn.addEventListener('click', () => {
        void onRemove(item);
      });
    }
  }

  display() {
    const { containerEl } = this;
    void this.plugin.syncSettingsFromDiskIfChanged(false);
    containerEl.empty();

    const smartCount = this.plugin.settings.customIgnorePatterns.length;
    const rulesCount =
      this.plugin.settings.disabledTags.length +
      (this.plugin.settings.globRules?.length || 0) +
      Object.keys(this.plugin.settings.folderRules).length +
      Object.keys(this.plugin.settings.noteOverrides).length;

    const tabBar = containerEl.createDiv({ cls: 'mpc-settings-tabs', attr: { role: 'tablist' } });
    const tabs = [
      { id: 'general', label: this.plugin.t('tabGeneral'), count: 0 },
      { id: 'smart', label: this.plugin.t('tabSmart'), count: smartCount },
      { id: 'rules', label: this.plugin.t('tabRules'), count: rulesCount },
    ];

    for (const tab of tabs) {
      const isActive = this.activeTab === tab.id;
      const btn = tabBar.createEl('button', {
        cls: `mpc-settings-tab${isActive ? ' is-active' : ''}`,
        attr: {
          type: 'button',
          role: 'tab',
          'aria-selected': isActive ? 'true' : 'false',
        },
      });
      btn.createSpan({ text: tab.label });
      if (tab.count > 0) {
        btn.createSpan({ text: String(tab.count), cls: 'mpc-tab-badge' });
      }
      btn.addEventListener('click', () => {
        if (this.activeTab === tab.id) return;
        this.activeTab = tab.id;
        this.display();
      });
    }

    const panelEl = containerEl.createDiv({ cls: 'mpc-settings-panel' });
    if (this.activeTab === 'smart') {
      this.renderSmartTab(panelEl);
    } else if (this.activeTab === 'rules') {
      this.renderRulesTab(panelEl);
    } else {
      this.renderGeneralTab(panelEl);
    }
  }

  renderGeneralTab(containerEl) {
    new Setting(containerEl)
      .setName(this.plugin.t('languageName'))
      .setDesc(this.plugin.t('languageDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('auto', this.plugin.t('langAuto'))
          .addOption('en', this.plugin.t('english'))
          .addOption('ko', this.plugin.t('korean'))
          .setValue(this.plugin.settings.interfaceLanguage)
          .onChange(async (value) => {
            const previous = this.plugin.settings.interfaceLanguage;
            this.plugin.settings.interfaceLanguage =
              value === 'ko' || value === 'en' ? value : 'auto';
            try {
              await this.plugin.persistData();
              this.plugin.updateUiIndicators();
              this.display();
            } catch (error) {
              this.plugin.settings.interfaceLanguage = previous;
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
              this.display();
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('defaultModeName'))
      .setDesc(this.plugin.t('defaultModeDesc'))
      .addDropdown((dropdown) => {
        this.addModeOptions(dropdown, true)
          .setValue(this.plugin.settings.defaultMode)
          .onChange(async (value) => {
            const previous = this.plugin.settings.defaultMode;
            this.plugin.settings.defaultMode = isValidMode(value) ? value : 'enabled';
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.defaultMode = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('preferredOffModeName'))
      .setDesc(this.plugin.t('preferredOffModeDesc'))
      .addDropdown((dropdown) => {
        this.addModeOptions(dropdown, false)
          .setValue(this.plugin.settings.preferredOffMode)
          .onChange(async (value) => {
            const previous = this.plugin.settings.preferredOffMode;
            this.plugin.settings.preferredOffMode = isValidOffMode(value) ? value : 'disabled';
            try {
              await this.plugin.persistData();
            } catch (error) {
              this.plugin.settings.preferredOffMode = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('sessionLifetimeName'))
      .setDesc(this.plugin.t('sessionLifetimeDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('until-tab-close', this.plugin.t('sessionLifetimeTabClose'))
          .addOption('until-restart', this.plugin.t('sessionLifetimeRestart'))
          .setValue(
            SESSION_LIFETIME_OPTIONS.has(this.plugin.settings.sessionOverrideLifetime)
              ? this.plugin.settings.sessionOverrideLifetime
              : 'until-tab-close',
          )
          .onChange(async (value) => {
            const previous = this.plugin.settings.sessionOverrideLifetime;
            this.plugin.settings.sessionOverrideLifetime = SESSION_LIFETIME_OPTIONS.has(value)
              ? value
              : 'until-tab-close';
            try {
              await this.plugin.persistData();
              this.plugin.pruneClosedSessionOverrides();
            } catch (error) {
              this.plugin.settings.sessionOverrideLifetime = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('showStatusBarName'))
      .setDesc(this.plugin.t('showStatusBarDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showStatusBar)
          .onChange(async (value) => {
            const previous = this.plugin.settings.showStatusBar;
            this.plugin.settings.showStatusBar = value;
            try {
              await this.plugin.persistData();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.showStatusBar = previous;
              toggle.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('headerButtonName'))
      .setDesc(this.plugin.t('headerButtonDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('mobile', this.plugin.t('headerVisMobile'))
          .addOption('always', this.plugin.t('headerVisAlways'))
          .addOption('hidden', this.plugin.t('headerVisHidden'))
          .setValue(this.plugin.settings.headerButtonVisibility)
          .onChange(async (value) => {
            const previous = this.plugin.settings.headerButtonVisibility;
            this.plugin.settings.headerButtonVisibility = HEADER_VISIBILITY_OPTIONS.has(value)
              ? value
              : 'mobile';
            try {
              await this.plugin.persistData();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.headerButtonVisibility = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });
  }

  renderSmartTab(containerEl) {
    new Setting(containerEl)
      .setName(this.plugin.t('smartHeading'))
      .setDesc(this.plugin.t('smartDesc'))
      .setHeading();

    new Setting(containerEl)
      .setName(this.plugin.t('guardSingleLineName'))
      .setDesc(this.plugin.t('guardSingleLineDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.guardSingleLineMath)
          .onChange(async (value) => {
            const previous = this.plugin.settings.guardSingleLineMath;
            this.plugin.settings.guardSingleLineMath = value;
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
            } catch (error) {
              this.plugin.settings.guardSingleLineMath = previous;
              toggle.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('smartPatternName'))
      .setDesc(this.plugin.t('smartPatternDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.smartPatternFilter)
          .onChange(async (value) => {
            const previous = this.plugin.settings.smartPatternFilter;
            this.plugin.settings.smartPatternFilter = value;
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
            } catch (error) {
              this.plugin.settings.smartPatternFilter = previous;
              toggle.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    // One-click non-math $ preset packs (native setting card with nested toggles).
    const presetSetting = new Setting(containerEl)
      .setName(this.plugin.t('presetPacksName'))
      .setDesc(this.plugin.t('presetPacksDesc'));
    presetSetting.settingEl.addClass('mpc-setting-card');

    const presetSublist = presetSetting.settingEl.createDiv({
      cls: 'mpc-card-sublist mpc-preset-sublist',
    });
    const presetDefs = [
      { key: 'currency', nameKey: 'presetCurrencyName', descKey: 'presetCurrencyDesc' },
      { key: 'localization', nameKey: 'presetLocalizationName', descKey: 'presetLocalizationDesc' },
      { key: 'shell', nameKey: 'presetShellName', descKey: 'presetShellDesc' },
      { key: 'phpPerl', nameKey: 'presetPhpPerlName', descKey: 'presetPhpPerlDesc' },
      { key: 'frontend', nameKey: 'presetFrontendName', descKey: 'presetFrontendDesc' },
    ];

    for (const def of presetDefs) {
      new Setting(presetSublist)
        .setName(this.plugin.t(def.nameKey))
        .setDesc(this.plugin.t(def.descKey))
        .addToggle((toggle) => {
          toggle
            .setValue(Boolean(this.plugin.settings.patternPresets?.[def.key]))
            .onChange(async (value) => {
              const previous = Boolean(this.plugin.settings.patternPresets?.[def.key]);
              this.plugin.settings.patternPresets = {
                ...this.plugin.settings.patternPresets,
                [def.key]: value,
              };
              try {
                await this.plugin.persistData();
                this.plugin.refreshAllEditors();
              } catch (error) {
                this.plugin.settings.patternPresets = {
                  ...this.plugin.settings.patternPresets,
                  [def.key]: previous,
                };
                toggle.setValue(previous);
                console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
                new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
              }
            });
        });
    }

    const guardHintsSetting = new Setting(containerEl)
      .setName(this.plugin.t('showSmartGuardHintsName'))
      .setDesc(this.plugin.t('showSmartGuardHintsDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(Boolean(this.plugin.settings.showSmartGuardHints))
          .onChange(async (value) => {
            const previous = Boolean(this.plugin.settings.showSmartGuardHints);
            this.plugin.settings.showSmartGuardHints = value;
            try {
              await this.plugin.persistData();
              this.plugin.hideAllPopovers();
              this.plugin.refreshAllEditors();
              this.display();
            } catch (error) {
              this.plugin.settings.showSmartGuardHints = previous;
              toggle.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    if (this.plugin.settings.showSmartGuardHints) {
      guardHintsSetting.settingEl.addClass('mpc-setting-card');
      const chipSublist = guardHintsSetting.settingEl.createDiv({
        cls: 'mpc-card-sublist mpc-preset-sublist',
      });
      new Setting(chipSublist)
        .setName(this.plugin.t('guardHintChipModeName'))
        .setDesc(this.plugin.t('guardHintChipModeDesc'))
        .addDropdown((dropdown) => {
          dropdown
            .addOption('mobile', this.plugin.t('guardHintChipMobile'))
            .addOption('always', this.plugin.t('guardHintChipAlways'))
            .addOption('off', this.plugin.t('guardHintChipOff'))
            .setValue(
              GUARD_HINT_CHIP_MODES.has(this.plugin.settings.guardHintChipMode)
                ? this.plugin.settings.guardHintChipMode
                : 'mobile',
            )
            .onChange(async (value) => {
              const previous = this.plugin.settings.guardHintChipMode;
              this.plugin.settings.guardHintChipMode = GUARD_HINT_CHIP_MODES.has(value)
                ? value
                : 'mobile';
              try {
                await this.plugin.persistData();
                this.plugin.hideAllPopovers();
              } catch (error) {
                this.plugin.settings.guardHintChipMode = previous;
                dropdown.setValue(previous);
                console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
                new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
              }
            });
        });
    }

    // Custom non-math $ prefixes & /regex/ patterns (native setting card with inline chip list).
    let pendingPrefixInput = '';
    const addCustomPrefixes = async () => {
      const { patterns: parsed, invalidRegexes } = parseCustomIgnorePatternsDetailed(pendingPrefixInput);
      if (invalidRegexes.length > 0) {
        new Notice(
          this.plugin.t('customIgnorePatternInvalidRegex', {
            pattern: invalidRegexes[0],
          }),
        );
      }
      if (parsed.length === 0) {
        if (invalidRegexes.length === 0) {
          new Notice(this.plugin.t('customIgnorePatternRequired'));
        }
        return;
      }
      const previous = this.plugin.settings.customIgnorePatterns;
      const merged = parseCustomIgnorePatterns([...previous, ...parsed]);
      this.plugin.settings.customIgnorePatterns = merged;
      try {
        await this.plugin.persistData();
        this.plugin.refreshAllEditors();
        this.display();
      } catch (error) {
        this.plugin.settings.customIgnorePatterns = previous;
        console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
        new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
      }
    };

    const customSetting = new Setting(containerEl)
      .setName(this.plugin.t('customIgnorePatternsName'))
      .setDesc(this.plugin.t('customIgnorePatternsDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('customIgnorePatternsPlaceholder'))
          .onChange((value) => {
            pendingPrefixInput = value;
          });
        text.inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void addCustomPrefixes();
          }
        });
      })
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('addButton'))
          .setCta()
          .onClick(() => {
            void addCustomPrefixes();
          });
      });
    customSetting.settingEl.addClass('mpc-setting-card');

    this.renderChipList(
      customSetting.settingEl,
      this.plugin.settings.customIgnorePatterns,
      (item) => item,
      'customIgnorePatternsEmpty',
      async (target) => {
        const previous = this.plugin.settings.customIgnorePatterns;
        this.plugin.settings.customIgnorePatterns = previous.filter((p) => p !== target);
        try {
          await this.plugin.persistData();
          this.plugin.refreshAllEditors();
          this.display();
        } catch (error) {
          this.plugin.settings.customIgnorePatterns = previous;
          console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
          new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
        }
      },
    );

    new Setting(containerEl)
      .setName(this.plugin.t('hoverPreviewName'))
      .setDesc(this.plugin.t('hoverPreviewDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('hover-and-cursor', this.plugin.t('popoverHoverAndCursor'))
          .addOption('hover', this.plugin.t('popoverHoverOnly'))
          .addOption('cursor', this.plugin.t('popoverCursorOnly'))
          .addOption('off', this.plugin.t('popoverOff'))
          .setValue(this.plugin.settings.hoverPreviewMode)
          .onChange(async (value) => {
            const previous = this.plugin.settings.hoverPreviewMode;
            this.plugin.settings.hoverPreviewMode = POPOVER_MODES.has(value)
              ? value
              : 'hover-and-cursor';
            try {
              await this.plugin.persistData();
              this.plugin.hideAllPopovers();
            } catch (error) {
              this.plugin.settings.hoverPreviewMode = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('hoverDelayName'))
      .setDesc(this.plugin.t('hoverDelayDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('0', this.plugin.t('hoverDelay0'))
          .addOption('150', this.plugin.t('hoverDelay150'))
          .addOption('300', this.plugin.t('hoverDelay300'))
          .setValue(String(normalizeHoverDelay(this.plugin.settings.hoverPreviewDelay)))
          .onChange(async (value) => {
            const previous = this.plugin.settings.hoverPreviewDelay;
            this.plugin.settings.hoverPreviewDelay = normalizeHoverDelay(value);
            try {
              await this.plugin.persistData();
            } catch (error) {
              this.plugin.settings.hoverPreviewDelay = previous;
              dropdown.setValue(String(previous));
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });
  }

  matchesRuleFilter(textValue, modeValue) {
    const query = (this.ruleSearchQuery || '').trim().toLowerCase();
    const modeFilter = this.ruleModeFilter || 'all';
    if (modeFilter !== 'all' && modeValue !== modeFilter) return false;
    if (query && !String(textValue || '').toLowerCase().includes(query)) return false;
    return true;
  }

  renderRulesTab(containerEl) {
    new Setting(containerEl)
      .setName(this.plugin.t('rulesHeading'))
      .setDesc(this.plugin.t('rulesDesc'))
      .setHeading();

    // Search + mode filter + JSON export/import toolbar
    const toolbarEl = containerEl.createDiv({ cls: 'mpc-rules-toolbar' });
    const searchInput = toolbarEl.createEl('input', {
      type: 'search',
      cls: 'mpc-rules-search-input',
      attr: { placeholder: this.plugin.t('rulesSearchPlaceholder') },
    });
    searchInput.value = this.ruleSearchQuery;

    const modeSelect = toolbarEl.createEl('select', {
      cls: 'dropdown mpc-rules-mode-filter',
    });
    modeSelect.createEl('option', {
      value: 'all',
      text: this.plugin.t('rulesFilterModeAll'),
    });
    modeSelect.createEl('option', { value: 'enabled', text: this.plugin.t('modeShortEnabled') });
    modeSelect.createEl('option', { value: 'disabled', text: this.plugin.t('modeShortDisabled') });
    modeSelect.createEl('option', {
      value: 'tables-only',
      text: this.plugin.t('modeShortTablesOnly'),
    });
    modeSelect.createEl('option', {
      value: 'inline-only',
      text: this.plugin.t('modeShortInlineOnly'),
    });
    modeSelect.value = this.ruleModeFilter;

    const jsonBtn = toolbarEl.createEl('button', {
      text: this.plugin.t('rulesJsonButton'),
      cls: 'mpc-rules-json-btn',
      attr: { type: 'button' },
    });
    jsonBtn.addEventListener('click', () => {
      new RuleImportExportModal(this.app, this.plugin).open();
    });

    new Setting(containerEl)
      .setName(this.plugin.t('readFrontmatterName'))
      .setDesc(this.plugin.t('readFrontmatterDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.readFrontmatterProperty)
          .onChange(async (value) => {
            const previous = this.plugin.settings.readFrontmatterProperty;
            this.plugin.settings.readFrontmatterProperty = value;
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.readFrontmatterProperty = previous;
              toggle.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('globPrecedenceName'))
      .setDesc(this.plugin.t('globPrecedenceDesc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('after-folder', this.plugin.t('globPrecedenceAfterFolder'))
          .addOption('before-folder', this.plugin.t('globPrecedenceBeforeFolder'))
          .setValue(
            GLOB_PRECEDENCE_OPTIONS.has(this.plugin.settings.globRulePrecedence)
              ? this.plugin.settings.globRulePrecedence
              : 'after-folder',
          )
          .onChange(async (value) => {
            const previous = this.plugin.settings.globRulePrecedence;
            this.plugin.settings.globRulePrecedence = GLOB_PRECEDENCE_OPTIONS.has(value)
              ? value
              : 'after-folder';
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.globRulePrecedence = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    // Tag rules (native setting card with filterable chip list).
    let pendingTagInput = '';
    const addTags = async () => {
      const parsed = parseTagList(pendingTagInput);
      if (parsed.length === 0) {
        new Notice(this.plugin.t('tagRequired'));
        return;
      }
      const previous = this.plugin.settings.disabledTags;
      const merged = [...new Set([...previous, ...parsed])].sort();
      this.plugin.settings.disabledTags = merged;
      try {
        await this.plugin.persistData();
        this.plugin.refreshAllEditors();
        this.plugin.updateUiIndicators();
        this.display();
      } catch (error) {
        this.plugin.settings.disabledTags = previous;
        console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
        new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
      }
    };

    const tagSetting = new Setting(containerEl)
      .setName(this.plugin.t('disabledTagsName'))
      .setDesc(this.plugin.t('disabledTagsDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('disabledTagsPlaceholder'))
          .onChange((value) => {
            pendingTagInput = value;
          });
        text.inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void addTags();
          }
        });
      })
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('addButton'))
          .setCta()
          .onClick(() => {
            void addTags();
          });
      });
    tagSetting.settingEl.addClass('mpc-setting-card');
    const tagChipHost = tagSetting.settingEl.createDiv({ cls: 'mpc-chip-list' });

    new Setting(containerEl)
      .setName(this.plugin.t('tagModeName'))
      .setDesc(this.plugin.t('tagModeDesc'))
      .addDropdown((dropdown) => {
        this.addModeOptions(dropdown, false)
          .setValue(this.plugin.settings.tagMode)
          .onChange(async (value) => {
            const previous = this.plugin.settings.tagMode;
            this.plugin.settings.tagMode = isValidOffMode(value) ? value : 'disabled';
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
              renderFilteredLists();
            } catch (error) {
              this.plugin.settings.tagMode = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    // File / path pattern (Glob) rules card.
    let pendingGlobPattern = '';
    let pendingGlobMode = this.plugin.settings.preferredOffMode;
    const submitGlobRule = async () => {
      const normalized = normalizeGlobPattern(pendingGlobPattern);
      if (!normalized) {
        new Notice(this.plugin.t('globPatternRequired'));
        return;
      }
      await this.plugin.addOrUpdateGlobRule(normalized, pendingGlobMode);
    };

    const globSetting = new Setting(containerEl)
      .setName(this.plugin.t('addGlobRuleName'))
      .setDesc(this.plugin.t('addGlobRuleDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('addGlobRulePlaceholder'))
          .onChange((value) => {
            pendingGlobPattern = value;
          });
        text.inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void submitGlobRule();
          }
        });
      })
      .addDropdown((dropdown) => {
        this.addModeOptions(dropdown, true)
          .setValue(pendingGlobMode)
          .onChange((value) => {
            pendingGlobMode = isValidMode(value) ? value : 'disabled';
          });
      })
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('addButton'))
          .setCta()
          .onClick(() => {
            void submitGlobRule();
          });
      });
    globSetting.settingEl.addClass('mpc-setting-card');
    const globSublist = globSetting.settingEl.createDiv({ cls: 'mpc-card-sublist' });

    // Folder rules (native setting card with nested folder list).
    let pendingFolderPath = '';
    let pendingFolderState = this.plugin.settings.preferredOffMode;
    const submitFolderRule = () => {
      const normalized = normalizeVaultPath(pendingFolderPath);
      if (!normalized) {
        new Notice(this.plugin.t('folderPathRequired'));
        return;
      }
      this.plugin.requestFolderRuleChange(normalized, pendingFolderState);
    };

    const folderSetting = new Setting(containerEl)
      .setName(this.plugin.t('addFolderRuleName'))
      .setDesc(this.plugin.t('addFolderRuleDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('addFolderRulePlaceholder'))
          .onChange((value) => {
            pendingFolderPath = value;
          });
        text.inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitFolderRule();
          }
        });
      })
      .addDropdown((dropdown) => {
        this.addModeOptions(dropdown, true)
          .setValue(pendingFolderState)
          .onChange((value) => {
            pendingFolderState = isValidMode(value) ? value : 'disabled';
          });
      })
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('addButton'))
          .setCta()
          .onClick(submitFolderRule);
      });
    folderSetting.settingEl.addClass('mpc-setting-card');
    const folderSublist = folderSetting.settingEl.createDiv({ cls: 'mpc-card-sublist' });

    // Per-note overrides section (native setting card with nested list).
    new Setting(containerEl)
      .setName(this.plugin.t('overridesHeading'))
      .setDesc(this.plugin.t('overridesDesc'))
      .setHeading();

    const overrideCount = Object.keys(this.plugin.settings.noteOverrides).length;
    const overridesSetting = new Setting(containerEl)
      .setName(this.plugin.t('clearOverridesName'))
      .setDesc(this.plugin.t('clearOverridesDesc', { count: overrideCount }))
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('clearOverridesButton'))
          .setDisabled(overrideCount === 0)
          .onClick(async () => {
            await this.plugin.clearAllNoteOverrides();
          });
      });
    overridesSetting.settingEl.addClass('mpc-setting-card');
    const overridesSublist = overridesSetting.settingEl.createDiv({ cls: 'mpc-card-sublist' });

    const renderFilteredLists = () => {
      const hasActiveFilter =
        Boolean((this.ruleSearchQuery || '').trim()) || this.ruleModeFilter !== 'all';

      // 1. Tag chips
      tagChipHost.empty();
      const allTags = this.plugin.settings.disabledTags || [];
      const filteredTags = allTags.filter((tag) =>
        this.matchesRuleFilter(`#${tag}`, this.plugin.settings.tagMode),
      );
      if (allTags.length === 0) {
        tagChipHost.createEl('span', {
          text: this.plugin.t('disabledTagsEmpty'),
          cls: 'mpc-card-empty',
        });
      } else if (filteredTags.length === 0) {
        tagChipHost.createEl('span', {
          text: this.plugin.t('rulesFilterEmpty'),
          cls: 'mpc-card-empty',
        });
      } else {
        for (const tag of filteredTags) {
          const label = `#${tag}`;
          const chipEl = tagChipHost.createDiv({ cls: 'mpc-chip' });
          chipEl.createSpan({ text: label, cls: 'mpc-chip-text' });
          const removeBtn = chipEl.createEl('button', {
            text: '×',
            cls: 'mpc-chip-remove',
            attr: {
              type: 'button',
              'aria-label': this.plugin.t('removeChipLabel', { item: label }),
              title: this.plugin.t('removeChipLabel', { item: label }),
            },
          });
          removeBtn.addEventListener('click', async () => {
            const previous = this.plugin.settings.disabledTags;
            this.plugin.settings.disabledTags = previous.filter((t) => t !== tag);
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
              this.display();
            } catch (error) {
              this.plugin.settings.disabledTags = previous;
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
        }
      }

      // 2. Glob pattern rules
      globSublist.empty();
      const allGlobs = this.plugin.settings.globRules || [];
      const filteredGlobs = allGlobs.filter((entry) =>
        this.matchesRuleFilter(entry.pattern, entry.mode),
      );
      if (allGlobs.length === 0) {
        globSublist.createEl('p', {
          text: this.plugin.t('globRuleEmpty'),
          cls: 'mpc-card-empty',
        });
      } else if (filteredGlobs.length === 0 && hasActiveFilter) {
        globSublist.createEl('p', {
          text: this.plugin.t('rulesFilterEmpty'),
          cls: 'mpc-card-empty',
        });
      } else {
        for (const entry of filteredGlobs) {
          new Setting(globSublist)
            .setName(entry.pattern)
            .setDesc(
              this.plugin.t('folderRuleEntryDesc', {
                state: this.plugin.getModeLabel(entry.mode),
              }),
            )
            .addButton((button) => {
              button
                .setButtonText(this.plugin.t('removeButton'))
                .onClick(async () => {
                  await this.plugin.removeGlobRule(entry.pattern);
                });
            });
        }
      }

      // 3. Folder rules
      folderSublist.empty();
      const folderEntries = Object.entries(this.plugin.settings.folderRules).sort(([a], [b]) =>
        a.localeCompare(b),
      );
      const filteredFolders = folderEntries.filter(([folderPath, mode]) =>
        this.matchesRuleFilter(folderPath, mode),
      );
      if (folderEntries.length === 0) {
        folderSublist.createEl('p', {
          text: this.plugin.t('folderRuleEmpty'),
          cls: 'mpc-card-empty',
        });
      } else if (filteredFolders.length === 0 && hasActiveFilter) {
        folderSublist.createEl('p', {
          text: this.plugin.t('rulesFilterEmpty'),
          cls: 'mpc-card-empty',
        });
      } else {
        for (const [folderPath, mode] of filteredFolders) {
          new Setting(folderSublist)
            .setName(folderPath)
            .setDesc(
              this.plugin.t('folderRuleEntryDesc', {
                state: this.plugin.getModeLabel(mode),
              }),
            )
            .addButton((button) => {
              button
                .setButtonText(this.plugin.t('removeButton'))
                .onClick(() => {
                  this.plugin.requestFolderRuleChange(folderPath, null);
                });
            });
        }
      }

      // 4. Per-note overrides
      overridesSublist.empty();
      const overrideEntries = Object.entries(this.plugin.settings.noteOverrides).sort(([a], [b]) =>
        a.localeCompare(b),
      );
      const filteredOverrides = overrideEntries.filter(([notePath, mode]) =>
        this.matchesRuleFilter(notePath, mode),
      );
      if (overrideEntries.length === 0) {
        overridesSublist.createEl('p', {
          text: this.plugin.t('overridesEmpty'),
          cls: 'mpc-card-empty',
        });
      } else if (filteredOverrides.length === 0 && hasActiveFilter) {
        overridesSublist.createEl('p', {
          text: this.plugin.t('rulesFilterEmpty'),
          cls: 'mpc-card-empty',
        });
      } else {
        for (const [notePath, mode] of filteredOverrides) {
          new Setting(overridesSublist)
            .setName(notePath)
            .setDesc(
              this.plugin.t('folderRuleEntryDesc', {
                state: this.plugin.getModeLabel(mode),
              }),
            )
            .addButton((button) => {
              button
                .setButtonText(this.plugin.t('removeButton'))
                .onClick(async () => {
                  await this.plugin.resetNoteOverrideByPath(notePath);
                });
            });
        }
      }
    };

    searchInput.addEventListener('input', () => {
      this.ruleSearchQuery = searchInput.value;
      renderFilteredLists();
    });
    modeSelect.addEventListener('change', () => {
      this.ruleModeFilter = modeSelect.value || 'all';
      renderFilteredLists();
    });

    renderFilteredLists();

    // Vault-wide bulk actions section.
    new Setting(containerEl)
      .setName(this.plugin.t('allNotesHeading'))
      .setDesc(this.plugin.t('allNotesDesc'))
      .setHeading();

    new Setting(containerEl)
      .setName(this.plugin.t('disableAllName'))
      .setDesc(this.plugin.t('disableAllDesc'))
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('disableAllButton'))
          .setWarning()
          .onClick(() => {
            new BulkApplyConfirmationModal(this.app, this.plugin, true).open();
          });
      });

    new Setting(containerEl)
      .setName(this.plugin.t('enableAllName'))
      .setDesc(this.plugin.t('enableAllDesc'))
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('enableAllButton'))
          .onClick(() => {
            new BulkApplyConfirmationModal(this.app, this.plugin, false).open();
          });
      });
  }
}

module.exports = {
  MathPreviewControlSettingTab,
};
