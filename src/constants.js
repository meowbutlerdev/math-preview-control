const VALID_MODES = new Set(['enabled', 'disabled', 'tables-only', 'inline-only']);
const OFF_MODES = new Set(['disabled', 'tables-only', 'inline-only']);
const HEADER_VISIBILITY_OPTIONS = new Set(['mobile', 'always', 'hidden']);
const POPOVER_MODES = new Set(['hover-and-cursor', 'hover', 'cursor', 'off']);
const POPOVER_DELAY_OPTIONS = new Set([0, 150, 300]);
const GUARD_HINT_CHIP_MODES = new Set(['mobile', 'always', 'off']);
const GLOB_PRECEDENCE_OPTIONS = new Set(['after-folder', 'before-folder']);
const SESSION_LIFETIME_OPTIONS = new Set(['until-tab-close', 'until-restart']);
const RULE_EXPORT_SCHEMA_VERSION = 1;

const PATTERN_PRESET_KEYS = ['currency', 'localization', 'shell', 'phpPerl', 'frontend'];

const DEFAULT_PATTERN_PRESETS = {
  currency: true,
  localization: true,
  shell: true,
  phpPerl: true,
  frontend: false,
};

const FRONTEND_PRESET_PREFIXES = [
  '$.',
  '$attrs',
  '$bindable',
  '$derived',
  '$effect',
  '$emit',
  '$event',
  '$host',
  '$inspect',
  '$props',
  '$refs',
  '$route',
  '$router',
  '$slots',
  '$state',
  '$store',
  '$t',
];

const PHP_PERL_PRESET_PREFIXES = [
  '$_COOKIE',
  '$_ENV',
  '$_FILES',
  '$_GET',
  '$_POST',
  '$_REQUEST',
  '$_SERVER',
  '$_SESSION',
  '$ARGV',
];

const DEFAULT_SETTINGS = {
  interfaceLanguage: 'auto',
  defaultMode: 'enabled',
  preferredOffMode: 'disabled',
  sessionOverrideLifetime: 'until-tab-close',
  showStatusBar: true,
  headerButtonVisibility: 'mobile',
  guardSingleLineMath: true,
  smartPatternFilter: true,
  patternPresets: { ...DEFAULT_PATTERN_PRESETS },
  showSmartGuardHints: false,
  guardHintChipMode: 'mobile',
  customIgnorePatterns: [],
  hoverPreviewMode: 'hover-and-cursor',
  hoverPreviewDelay: 150,
  readFrontmatterProperty: false,
  disabledTags: [],
  tagMode: 'disabled',
  globRulePrecedence: 'after-folder',
  globRules: [],
  folderRules: {},
  noteOverrides: {},
};

module.exports = {
  VALID_MODES,
  OFF_MODES,
  HEADER_VISIBILITY_OPTIONS,
  POPOVER_MODES,
  POPOVER_DELAY_OPTIONS,
  GUARD_HINT_CHIP_MODES,
  GLOB_PRECEDENCE_OPTIONS,
  SESSION_LIFETIME_OPTIONS,
  RULE_EXPORT_SCHEMA_VERSION,
  PATTERN_PRESET_KEYS,
  DEFAULT_PATTERN_PRESETS,
  FRONTEND_PRESET_PREFIXES,
  PHP_PERL_PRESET_PREFIXES,
  DEFAULT_SETTINGS,
};
