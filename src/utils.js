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

function parseCustomIgnorePatterns(input) {
  const rawItems = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\s,]+/)
      : [];
  const seen = new Set();
  for (const item of rawItems) {
    if (typeof item !== 'string') continue;
    let token = item.trim();
    if (!token) continue;
    if (!token.startsWith('$')) token = `$${token}`;
    // Disallow bare '$' or '$$' so users cannot accidentally disable all math delimiters.
    if (token.length < 2 || /^\$+$/.test(token)) continue;
    seen.add(token);
  }
  return [...seen].sort();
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

module.exports = {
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
};
