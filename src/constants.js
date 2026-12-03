const VALID_MODES = new Set(['enabled', 'disabled', 'tables-only', 'inline-only']);
const OFF_MODES = new Set(['disabled', 'tables-only', 'inline-only']);
const HEADER_VISIBILITY_OPTIONS = new Set(['mobile', 'always', 'hidden']);
const POPOVER_MODES = new Set(['hover-and-cursor', 'hover', 'cursor', 'off']);
const POPOVER_DELAY_OPTIONS = new Set([0, 150, 300]);

const DEFAULT_SETTINGS = {
  interfaceLanguage: 'auto',
  defaultMode: 'enabled',
  preferredOffMode: 'disabled',
  showStatusBar: true,
  headerButtonVisibility: 'mobile',
  guardSingleLineMath: true,
  smartPatternFilter: true,
  customIgnorePatterns: [],
  hoverPreviewMode: 'hover-and-cursor',
  hoverPreviewDelay: 150,
  readFrontmatterProperty: false,
  disabledTags: [],
  tagMode: 'disabled',
  folderRules: {},
  noteOverrides: {},
};

module.exports = {
  VALID_MODES,
  OFF_MODES,
  HEADER_VISIBILITY_OPTIONS,
  POPOVER_MODES,
  POPOVER_DELAY_OPTIONS,
  DEFAULT_SETTINGS,
};
