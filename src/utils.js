const {
  TFile,
  normalizePath,
  editorInfoField,
  editorLivePreviewField,
} = require('obsidian');

const {
  VALID_MODES,
  OFF_MODES,
  POPOVER_DELAY_OPTIONS,
  GLOB_PRECEDENCE_OPTIONS,
  RULE_EXPORT_SCHEMA_VERSION,
  PATTERN_PRESET_KEYS,
  DEFAULT_PATTERN_PRESETS,
  FRONTEND_PRESET_PREFIXES,
  PHP_PERL_PRESET_PREFIXES,
} = require('./constants');

function normalizePatternPresets(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const result = {};
  for (const key of PATTERN_PRESET_KEYS) {
    result[key] = typeof source[key] === 'boolean' ? source[key] : DEFAULT_PATTERN_PRESETS[key];
  }
  return result;
}

function getEffectiveCustomPatterns(customPatterns = [], presets = DEFAULT_PATTERN_PRESETS) {
  const normalizedPresets = normalizePatternPresets(presets);
  const combined = Array.isArray(customPatterns) ? [...customPatterns] : [];
  if (normalizedPresets.frontend) {
    combined.push(...FRONTEND_PRESET_PREFIXES);
  }
  if (normalizedPresets.phpPerl) {
    combined.push(...PHP_PERL_PRESET_PREFIXES);
  }
  return parseCustomIgnorePatterns(combined);
}

function normalizeVaultPath(rawPath) {
  if (typeof rawPath !== 'string') return '';
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed === '/') return '/';
  const normalized = normalizePath(trimmed);
  return normalized === '.' ? '/' : normalized;
}

function isDescendantPath(candidatePath, folderPath) {
  const normCandidate = normalizeVaultPath(candidatePath);
  const normFolder = normalizeVaultPath(folderPath);
  if (!normCandidate || !normFolder || normCandidate === normFolder) return false;
  if (normFolder === '/') return normCandidate !== '/';
  return normCandidate.startsWith(`${normFolder}/`);
}

function normalizeTag(rawTag) {
  if (typeof rawTag !== 'string') return '';
  return rawTag.trim().replace(/^#+/, '').trim().toLowerCase();
}

function parseTagList(input) {
  if (typeof input !== 'string') return [];
  const seen = new Set();
  for (const part of input.split(/[\s,]+/)) {
    const tag = normalizeTag(part);
    if (tag) seen.add(tag);
  }
  return [...seen].sort();
}

const ALLOWED_CUSTOM_REGEX_FLAGS = new Set(['i', 'm', 's', 'u']);
const MAX_CUSTOM_REGEX_LENGTH = 200;
const customRegexCache = new Map();

function splitCustomPatternInput(input) {
  if (typeof input !== 'string') return [];
  const tokens = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(input[i])) i += 1;
    if (i >= len) break;

    if (input[i] === '/') {
      const start = i;
      i += 1;
      let inClass = false;
      let closed = false;
      while (i < len) {
        const ch = input[i];
        if (ch === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (ch === '[') {
          inClass = true;
        } else if (ch === ']') {
          inClass = false;
        } else if (ch === '/' && !inClass) {
          i += 1;
          while (i < len && /[A-Za-z]/.test(input[i])) i += 1;
          closed = true;
          break;
        }
        i += 1;
      }
      if (closed) {
        tokens.push(input.slice(start, i).trim());
      } else {
        // Fallback to delimiter-based tokenization so an unclosed '[' does not swallow later items.
        i = start;
        while (i < len && !/[\s,]/.test(input[i])) i += 1;
        tokens.push(input.slice(start, i).trim());
      }
    } else {
      const start = i;
      while (i < len && !/[\s,]/.test(input[i])) i += 1;
      tokens.push(input.slice(start, i).trim());
    }
  }

  return tokens.filter(Boolean);
}

function parseCustomRegexToken(rawToken) {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('/')) return null;

  const lastSlash = trimmed.lastIndexOf('/');
  if (lastSlash <= 0) return { ok: false, reason: 'invalid-syntax' };

  const source = trimmed.slice(1, lastSlash);
  const rawFlags = trimmed.slice(lastSlash + 1);
  if (!source || source.length > MAX_CUSTOM_REGEX_LENGTH) {
    return { ok: false, reason: 'invalid-length' };
  }

  // Reject patterns that only match a bare '$' delimiter.
  const compactSource = source.replace(/^\^/, '').replace(/(^|[^\\])\$$/, '$1');
  if (compactSource === '\\$' || compactSource === '\\$\\$' || compactSource === '[$]') {
    return { ok: false, reason: 'bare-dollar' };
  }

  const flagSet = new Set();
  for (const ch of rawFlags) {
    if (ch === 'g' || ch === 'y') continue;
    if (!ALLOWED_CUSTOM_REGEX_FLAGS.has(ch)) {
      return { ok: false, reason: 'invalid-flags' };
    }
    flagSet.add(ch);
  }
  const flags = [...flagSet].sort().join('');

  let compiled;
  try {
    compiled = new RegExp(source, flags);
  } catch (_error) {
    return { ok: false, reason: 'invalid-syntax' };
  }

  // Reject patterns matching empty strings to prevent matching every position.
  if (compiled.test('')) {
    return { ok: false, reason: 'empty-match' };
  }

  return {
    ok: true,
    source,
    flags,
    normalized: `/${source}/${flags}`,
  };
}

function compileCustomRegexPattern(token) {
  if (typeof token !== 'string' || !token.startsWith('/')) return null;
  if (customRegexCache.has(token)) {
    return customRegexCache.get(token);
  }
  const parsed = parseCustomRegexToken(token);
  if (!parsed || !parsed.ok) {
    return null;
  }
  const globalFlags = parsed.flags.includes('g') ? parsed.flags : `${parsed.flags}g`;
  try {
    const regex = new RegExp(parsed.source, globalFlags);
    if (customRegexCache.size > 256) customRegexCache.clear();
    customRegexCache.set(token, regex);
    return regex;
  } catch (_error) {
    return null;
  }
}

function parseCustomIgnorePatternsDetailed(input) {
  const rawItems = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? splitCustomPatternInput(input)
      : [];
  const seen = new Set();
  const invalidRegexes = [];

  for (const item of rawItems) {
    if (typeof item !== 'string') continue;
    let token = item.trim();
    if (!token) continue;

    if (token.startsWith('/')) {
      const parsedRegex = parseCustomRegexToken(token);
      if (parsedRegex && parsedRegex.ok) {
        seen.add(parsedRegex.normalized);
      } else {
        invalidRegexes.push(token);
      }
      continue;
    }

    if (!token.startsWith('$')) token = `$${token}`;
    // Disallow bare '$' or '$$' so users cannot accidentally disable all math delimiters.
    if (token.length < 2 || /^\$+$/.test(token)) continue;
    seen.add(token);
  }

  return {
    patterns: [...seen].sort(),
    invalidRegexes,
  };
}

function parseCustomIgnorePatterns(input) {
  return parseCustomIgnorePatternsDetailed(input).patterns;
}

function normalizeHoverDelay(value) {
  if (typeof value === 'number') {
    return POPOVER_DELAY_OPTIONS.has(value) ? value : 150;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const numeric = Number(value.trim());
    return POPOVER_DELAY_OPTIONS.has(numeric) ? numeric : 150;
  }
  return 150;
}

function getAncestorFolderPaths(filePath) {
  const normalized = normalizeVaultPath(filePath);
  if (!normalized || normalized === '/') return ['/'];

  const parts = normalized.split('/');
  parts.pop(); // remove filename
  const ancestors = [];
  while (parts.length > 0) {
    ancestors.push(parts.join('/'));
    parts.pop();
  }
  ancestors.push('/');
  return ancestors;
}

function isValidMode(value) {
  return VALID_MODES.has(value);
}

function isValidOffMode(value) {
  return OFF_MODES.has(value);
}

function parseFrontmatterMathMode(value) {
  if (value === true) return 'enabled';
  if (value === false) return 'disabled';
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'enabled' || normalized === 'on' || normalized === 'true') {
    return 'enabled';
  }
  if (normalized === 'disabled' || normalized === 'off' || normalized === 'false') {
    return 'disabled';
  }
  if (normalized === 'tables-only' || normalized === 'tables') {
    return 'tables-only';
  }
  if (normalized === 'inline-only' || normalized === 'inline') {
    return 'inline-only';
  }
  return null;
}

function getEditorFile(state) {
  try {
    const info = state.field(editorInfoField, false);
    return info && info.file instanceof TFile ? info.file : null;
  } catch (_error) {
    return null;
  }
}

function isLivePreview(state) {
  try {
    return state.field(editorLivePreviewField, false) === true;
  } catch (_error) {
    return false;
  }
}

function isInLivePreview(view) {
  if (isLivePreview(view.state)) return true;
  return Boolean(view?.dom?.closest?.('.markdown-source-view.is-live-preview'));
}

function isNestedTableCellEditor(view) {
  return Boolean(view?.dom?.closest?.('.cm-table-widget'));
}

function normalizeGlobPattern(rawPattern) {
  if (typeof rawPattern !== 'string') return '';
  let pattern = rawPattern.trim().replace(/\\/g, '/');
  pattern = pattern.replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
  pattern = pattern.replace(/\/{2,}/g, '/');
  return pattern;
}

function normalizeGlobRules(rawRules) {
  const result = [];
  const indexByPattern = new Map();

  const upsert = (rawPattern, mode) => {
    const pattern = normalizeGlobPattern(rawPattern);
    if (!pattern || !isValidMode(mode)) return;
    const key = pattern.toLowerCase();
    if (indexByPattern.has(key)) {
      result[indexByPattern.get(key)] = { pattern, mode };
    } else {
      indexByPattern.set(key, result.length);
      result.push({ pattern, mode });
    }
  };

  if (Array.isArray(rawRules)) {
    for (const entry of rawRules) {
      if (!entry || typeof entry !== 'object') continue;
      upsert(entry.pattern, entry.mode);
    }
  } else if (rawRules && typeof rawRules === 'object') {
    for (const [pattern, mode] of Object.entries(rawRules)) {
      upsert(pattern, mode);
    }
  }

  return result;
}

const globRegexCache = new Map();

function compileGlobToRegExp(rawPattern) {
  const pattern = normalizeGlobPattern(rawPattern);
  if (!pattern) return null;
  if (globRegexCache.has(pattern)) {
    return globRegexCache.get(pattern);
  }

  const hasSlash = pattern.includes('/');
  let body = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        while (pattern[i + 1] === '*') i += 1;
        if (pattern[i + 1] === '/') {
          i += 1;
          body += '(?:.*/)?';
        } else {
          body += '.*';
        }
      } else {
        body += '[^/]*';
      }
    } else if (ch === '?') {
      body += '[^/]';
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      body += `\\${ch}`;
    } else {
      body += ch;
    }
  }

  const source = hasSlash ? `^${body}$` : `^(?:.*/)?${body}$`;
  const regex = new RegExp(source, 'i');
  if (globRegexCache.size > 256) globRegexCache.clear();
  globRegexCache.set(pattern, regex);
  return regex;
}

function matchGlobPattern(filePath, rawPattern) {
  const normalizedPath = normalizeVaultPath(filePath);
  if (!normalizedPath || normalizedPath === '/') return false;
  const regex = compileGlobToRegExp(rawPattern);
  if (!regex) return false;
  return regex.test(normalizedPath);
}

function findMatchingGlobRule(filePath, globRules) {
  if (!Array.isArray(globRules) || globRules.length === 0) return null;
  for (const rule of globRules) {
    if (!rule || !isValidMode(rule.mode)) continue;
    if (matchGlobPattern(filePath, rule.pattern)) {
      return rule;
    }
  }
  return null;
}

function buildRuleExportPayload(settingsObj, options = {}) {
  const includeSmartGuard = Boolean(options.includeSmartGuard);
  const pluginVersion = typeof options.pluginVersion === 'string' ? options.pluginVersion : '1.7.0';

  const sortedFolders = {};
  for (const key of Object.keys(settingsObj?.folderRules || {}).sort()) {
    sortedFolders[key] = settingsObj.folderRules[key];
  }

  const sortedOverrides = {};
  for (const key of Object.keys(settingsObj?.noteOverrides || {}).sort()) {
    sortedOverrides[key] = settingsObj.noteOverrides[key];
  }

  const payload = {
    schemaVersion: RULE_EXPORT_SCHEMA_VERSION,
    pluginVersion,
    exportedAt: options.exportedAt || new Date().toISOString(),
    rules: {
      defaultMode: isValidMode(settingsObj?.defaultMode) ? settingsObj.defaultMode : 'enabled',
      preferredOffMode: isValidOffMode(settingsObj?.preferredOffMode)
        ? settingsObj.preferredOffMode
        : 'disabled',
      readFrontmatterProperty: Boolean(settingsObj?.readFrontmatterProperty),
      disabledTags: Array.isArray(settingsObj?.disabledTags)
        ? [...new Set(settingsObj.disabledTags.map(normalizeTag).filter(Boolean))].sort()
        : [],
      tagMode: isValidOffMode(settingsObj?.tagMode) ? settingsObj.tagMode : 'disabled',
      globRulePrecedence: GLOB_PRECEDENCE_OPTIONS.has(settingsObj?.globRulePrecedence)
        ? settingsObj.globRulePrecedence
        : 'after-folder',
      globRules: normalizeGlobRules(settingsObj?.globRules),
      folderRules: sortedFolders,
      noteOverrides: sortedOverrides,
    },
  };

  if (includeSmartGuard) {
    payload.smartGuard = {
      guardSingleLineMath:
        typeof settingsObj?.guardSingleLineMath === 'boolean'
          ? settingsObj.guardSingleLineMath
          : true,
      smartPatternFilter:
        typeof settingsObj?.smartPatternFilter === 'boolean'
          ? settingsObj.smartPatternFilter
          : true,
      patternPresets: normalizePatternPresets(settingsObj?.patternPresets),
      customIgnorePatterns: parseCustomIgnorePatterns(settingsObj?.customIgnorePatterns),
    };
  }

  return payload;
}

function parseRuleImportPayload(input) {
  let parsed = input;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return { ok: false, errorCode: 'invalid-json' };
    try {
      parsed = JSON.parse(trimmed);
    } catch (_error) {
      return { ok: false, errorCode: 'invalid-json' };
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, errorCode: 'invalid-format' };
  }

  if (
    parsed.schemaVersion !== undefined &&
    (typeof parsed.schemaVersion !== 'number' || parsed.schemaVersion > RULE_EXPORT_SCHEMA_VERSION)
  ) {
    return { ok: false, errorCode: 'unsupported-version' };
  }

  const ruleSource =
    parsed.rules && typeof parsed.rules === 'object' && !Array.isArray(parsed.rules)
      ? parsed.rules
      : parsed;

  const recognizedRuleKeys = [
    'defaultMode',
    'preferredOffMode',
    'readFrontmatterProperty',
    'disabledTags',
    'tagMode',
    'globRulePrecedence',
    'globRules',
    'folderRules',
    'noteOverrides',
  ];

  const hasAnyRuleKey = recognizedRuleKeys.some((key) =>
    Object.prototype.hasOwnProperty.call(ruleSource, key),
  );
  if (!hasAnyRuleKey) {
    return { ok: false, errorCode: 'invalid-format' };
  }

  const rules = {};
  if (isValidMode(ruleSource.defaultMode)) rules.defaultMode = ruleSource.defaultMode;
  if (isValidOffMode(ruleSource.preferredOffMode)) {
    rules.preferredOffMode = ruleSource.preferredOffMode;
  }
  if (typeof ruleSource.readFrontmatterProperty === 'boolean') {
    rules.readFrontmatterProperty = ruleSource.readFrontmatterProperty;
  }
  if (isValidOffMode(ruleSource.tagMode)) rules.tagMode = ruleSource.tagMode;
  if (GLOB_PRECEDENCE_OPTIONS.has(ruleSource.globRulePrecedence)) {
    rules.globRulePrecedence = ruleSource.globRulePrecedence;
  }

  rules.disabledTags = Array.isArray(ruleSource.disabledTags)
    ? [...new Set(ruleSource.disabledTags.map(normalizeTag).filter(Boolean))].sort()
    : [];

  rules.globRules = normalizeGlobRules(ruleSource.globRules);

  const folderRules = {};
  if (ruleSource.folderRules && typeof ruleSource.folderRules === 'object') {
    for (const [rawPath, mode] of Object.entries(ruleSource.folderRules)) {
      const normalized = normalizeVaultPath(rawPath);
      if (normalized && isValidMode(mode)) {
        folderRules[normalized] = mode;
      }
    }
  }
  rules.folderRules = folderRules;

  const noteOverrides = {};
  if (ruleSource.noteOverrides && typeof ruleSource.noteOverrides === 'object') {
    for (const [rawPath, mode] of Object.entries(ruleSource.noteOverrides)) {
      const normalized = normalizeVaultPath(rawPath);
      if (normalized && normalized !== '/' && isValidMode(mode)) {
        noteOverrides[normalized] = mode;
      }
    }
  }
  rules.noteOverrides = noteOverrides;

  const sgSource =
    parsed.smartGuard && typeof parsed.smartGuard === 'object' && !Array.isArray(parsed.smartGuard)
      ? parsed.smartGuard
      : Object.prototype.hasOwnProperty.call(parsed, 'customIgnorePatterns') ||
          Object.prototype.hasOwnProperty.call(parsed, 'patternPresets')
        ? parsed
        : null;

  let smartGuard = null;
  if (sgSource) {
    smartGuard = {};
    if (typeof sgSource.guardSingleLineMath === 'boolean') {
      smartGuard.guardSingleLineMath = sgSource.guardSingleLineMath;
    }
    if (typeof sgSource.smartPatternFilter === 'boolean') {
      smartGuard.smartPatternFilter = sgSource.smartPatternFilter;
    }
    if (sgSource.patternPresets && typeof sgSource.patternPresets === 'object') {
      smartGuard.patternPresets = normalizePatternPresets(sgSource.patternPresets);
    }
    if (Array.isArray(sgSource.customIgnorePatterns)) {
      smartGuard.customIgnorePatterns = parseCustomIgnorePatterns(sgSource.customIgnorePatterns);
    }
  }

  const hasSmartGuard = Boolean(smartGuard && Object.keys(smartGuard).length > 0);
  const counts = {
    tags: rules.disabledTags.length,
    folders: Object.keys(rules.folderRules).length,
    globs: rules.globRules.length,
    notes: Object.keys(rules.noteOverrides).length,
    customPatterns: smartGuard?.customIgnorePatterns?.length || 0,
  };

  return {
    ok: true,
    rules,
    smartGuard: hasSmartGuard ? smartGuard : null,
    hasSmartGuard,
    counts,
  };
}

function applyImportedRules(currentSettings, imported, options = {}) {
  const strategy = options.strategy === 'replace' ? 'replace' : 'merge';
  const includeSmartGuard = Boolean(options.includeSmartGuard && imported?.hasSmartGuard);
  const next = {
    ...currentSettings,
    patternPresets: { ...normalizePatternPresets(currentSettings.patternPresets) },
    customIgnorePatterns: [...(currentSettings.customIgnorePatterns || [])],
    disabledTags: [...(currentSettings.disabledTags || [])],
    globRules: normalizeGlobRules(currentSettings.globRules),
    folderRules: { ...(currentSettings.folderRules || {}) },
    noteOverrides: { ...(currentSettings.noteOverrides || {}) },
  };

  const r = imported.rules || {};
  if (isValidMode(r.defaultMode)) next.defaultMode = r.defaultMode;
  if (isValidOffMode(r.preferredOffMode)) next.preferredOffMode = r.preferredOffMode;
  if (typeof r.readFrontmatterProperty === 'boolean') {
    next.readFrontmatterProperty = r.readFrontmatterProperty;
  }
  if (isValidOffMode(r.tagMode)) next.tagMode = r.tagMode;
  if (GLOB_PRECEDENCE_OPTIONS.has(r.globRulePrecedence)) {
    next.globRulePrecedence = r.globRulePrecedence;
  }

  if (strategy === 'replace') {
    next.disabledTags = [...(r.disabledTags || [])].sort();
    next.globRules = normalizeGlobRules(r.globRules);
    next.folderRules = { ...(r.folderRules || {}) };
    next.noteOverrides = { ...(r.noteOverrides || {}) };
  } else {
    next.disabledTags = [...new Set([...next.disabledTags, ...(r.disabledTags || [])])].sort();
    next.globRules = normalizeGlobRules([...next.globRules, ...(r.globRules || [])]);
    next.folderRules = { ...next.folderRules, ...(r.folderRules || {}) };
    next.noteOverrides = { ...next.noteOverrides, ...(r.noteOverrides || {}) };
  }

  if (includeSmartGuard && imported.smartGuard) {
    const sg = imported.smartGuard;
    if (typeof sg.guardSingleLineMath === 'boolean') {
      next.guardSingleLineMath = sg.guardSingleLineMath;
    }
    if (typeof sg.smartPatternFilter === 'boolean') {
      next.smartPatternFilter = sg.smartPatternFilter;
    }
    if (sg.patternPresets) {
      next.patternPresets = normalizePatternPresets(
        strategy === 'replace' ? sg.patternPresets : { ...next.patternPresets, ...sg.patternPresets },
      );
    }
    if (Array.isArray(sg.customIgnorePatterns)) {
      next.customIgnorePatterns =
        strategy === 'replace'
          ? parseCustomIgnorePatterns(sg.customIgnorePatterns)
          : parseCustomIgnorePatterns([...next.customIgnorePatterns, ...sg.customIgnorePatterns]);
    }
  }

  return next;
}

module.exports = {
  normalizeVaultPath,
  isDescendantPath,
  normalizeTag,
  parseTagList,
  splitCustomPatternInput,
  parseCustomRegexToken,
  compileCustomRegexPattern,
  parseCustomIgnorePatternsDetailed,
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
};
