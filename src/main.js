const {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  TFile,
  TFolder,
  Platform,
  normalizePath,
  setIcon,
  loadMathJax,
  renderMath,
  finishRenderMath,
  editorInfoField,
  editorLivePreviewField,
} = require('obsidian');

const { Compartment, Prec, StateField } = require('@codemirror/state');
const { StreamLanguage, ensureSyntaxTree } = require('@codemirror/language');
const { Decoration, EditorView, ViewPlugin, WidgetType } = require('@codemirror/view');

const VALID_MODES = new Set(['enabled', 'disabled', 'tables-only', 'inline-only']);
const OFF_MODES = new Set(['disabled', 'tables-only', 'inline-only']);
const HEADER_VISIBILITY_OPTIONS = new Set(['mobile', 'always', 'hidden']);

const DEFAULT_SETTINGS = {
  interfaceLanguage: 'auto',
  defaultMode: 'enabled',
  preferredOffMode: 'disabled',
  showStatusBar: true,
  headerButtonVisibility: 'mobile',
  disabledTags: [],
  tagMode: 'disabled',
  folderRules: {},
  noteOverrides: {},
};

const STRINGS = {
  en: {
    languageName: 'Plugin language',
    languageDesc: 'Choose the language used in this plugin. Command Palette labels update after reloading the plugin.',
    langAuto: 'Auto (follow Obsidian)',
    english: 'English',
    korean: 'Korean (한국어)',
    defaultModeName: 'Default Live Preview math mode',
    defaultModeDesc: 'Applied to all notes (including newly created notes) that do not match a per-note override, folder rule, or tag rule.',
    preferredOffModeName: 'Quick-toggle mode',
    preferredOffModeDesc: 'Mode applied when toggling from On via the status bar, header icon, or Toggle command.',
    showStatusBarName: 'Show status bar indicator',
    showStatusBarDesc: 'Show the current note’s Math Preview mode in the bottom status bar and click to toggle it.',
    headerButtonName: 'Editor header toggle button',
    headerButtonDesc: 'Show a quick-toggle icon in the note header action bar (recommended on mobile where the status bar is hidden).',
    headerVisMobile: 'Mobile only (default)',
    headerVisAlways: 'Always (desktop & mobile)',
    headerVisHidden: 'Hidden',
    modeEnabled: 'On (default rendering)',
    modeDisabled: 'Off (disable all)',
    modeTablesOnly: 'Tables only (disable in tables)',
    modeInlineOnly: 'Inline only (disable $, keep $$ blocks)',
    modeShortEnabled: 'On',
    modeShortDisabled: 'Off',
    modeShortTablesOnly: 'Tables Off',
    modeShortInlineOnly: 'Inline Off',
    rulesHeading: 'Automatic rules (folders & tags)',
    rulesDesc: 'Priority order: Per-note override → Deepest folder rule → Tag rule → Vault default. You can also right-click any note or folder in the File Explorer.',
    disabledTagsName: 'Apply mode for tags',
    disabledTagsDesc: 'Comma-separated tags (with or without #). Notes with any matching tag (including nested subtags) automatically use the tag mode below.',
    disabledTagsPlaceholder: 'e.g. no-math, i18n, code-docs',
    tagModeName: 'Tag rule mode',
    tagModeDesc: 'Live Preview math mode applied to notes matching the tags above.',
    addFolderRuleName: 'Add folder rule',
    addFolderRuleDesc: 'Enter a vault folder path (or right-click a folder in the File Explorer). Deepest matching folder rule wins.',
    addFolderRulePlaceholder: 'e.g. Dev/Localization',
    addButton: 'Add',
    removeButton: 'Remove',
    folderRuleEntryDesc: 'Live Preview math: {state}',
    folderRuleEmpty: 'No folder rules configured. Right-click any folder in the File Explorer to add one quickly.',
    folderPathRequired: 'Enter a valid folder path first.',
    allNotesHeading: 'Vault-wide bulk actions',
    allNotesDesc: 'Set the vault default mode and clear all per-note overrides in one step. Folder rules and tag rules remain unchanged. Note content and frontmatter are never modified.',
    disableAllName: 'Disable Math Preview in all notes',
    disableAllDesc: 'Set the vault default to Off (disable all) and clear all per-note overrides.',
    disableAllButton: 'Disable for all notes',
    enableAllName: 'Enable Math Preview in all notes',
    enableAllDesc: 'Set the vault default to On (default rendering) and clear all per-note overrides.',
    enableAllButton: 'Enable for all notes',
    overridesHeading: 'Per-note overrides',
    overridesDesc: 'Use the Command Palette, status bar, header button, or File Explorer right-click menu to override individual notes. All preferences are stored in plugin data, never inside your notes.',
    clearOverridesName: 'Clear all per-note overrides',
    clearOverridesDesc: '{count} note override(s) currently saved.',
    clearOverridesButton: 'Clear overrides',
    modalDisableTitle: 'Disable Math Preview across the vault?',
    modalEnableTitle: 'Enable Math Preview across the vault?',
    modalDescription: 'This sets the vault default to {action} Math Preview in Live Preview and clears {count} per-note override(s).',
    modalStorage: 'Folder rules and tag rules are kept intact. No note content or frontmatter will be changed.',
    folderModalTitleSet: 'Apply “{mode}” to folder “{path}”?',
    folderModalTitleClear: 'Clear folder rule for “{path}”?',
    folderModalDesc: 'This folder already contains {notes} per-note override(s) and {folders} subfolder rule(s).',
    folderModalHint: 'Choose whether to overwrite those individual child rules or apply only to notes and subfolders without individual settings.',
    folderModalOverwrite: 'Apply to all (overwrite child rules)',
    folderModalKeep: 'Only items without individual rules',
    cancel: 'Cancel',
    applying: 'Applying…',
    confirmDisable: 'Disable across vault',
    confirmEnable: 'Enable across vault',
    commandToggle: 'Toggle Math Preview for Current Note',
    commandSetTablesOnly: 'Set Current Note to Tables-Only Mode (Disable Math in Tables)',
    commandSetInlineOnly: 'Set Current Note to Inline-Only Mode (Keep $$ Blocks)',
    commandResetOverride: 'Reset Math Preview Override for Current Note',
    commandDisableAll: 'Disable Math Preview for All Notes in Vault',
    commandEnableAll: 'Enable Math Preview for All Notes in Vault',
    menuRootTitle: 'Math Preview',
    menuNoteEnable: 'On (default rendering)',
    menuNoteDisable: 'Off (disable all)',
    menuNoteTablesOnly: 'Tables only (disable in tables)',
    menuNoteInlineOnly: 'Inline only (keep $$ blocks)',
    menuResetNote: 'Reset to inherited rule',
    menuFolderEnable: 'Folder: On (default rendering)',
    menuFolderDisable: 'Folder: Off (disable all)',
    menuFolderTablesOnly: 'Folder: Tables only',
    menuFolderInlineOnly: 'Folder: Inline only (keep $$)',
    menuClearFolderRule: 'Clear folder rule',
    statusBarPrefix: 'Math: {mode}',
    statusTooltip: 'Live Preview math: {mode} ({reason}). Click to toggle for this note.',
    reasonNote: 'this note override',
    reasonFolder: 'folder rule: {detail}',
    reasonTag: 'tag rule: {detail}',
    reasonDefault: 'vault default',
    actionDisable: 'disable',
    actionEnable: 'enable',
    actionDisabled: 'disabled',
    actionEnabled: 'enabled',
    noticeModeChanged: '“{name}” set to: {mode}.',
    noticeResetNote: 'Cleared per-note Math Preview override for “{name}”.',
    noticeFolderSet: 'Folder “{path}” set to: {mode}.',
    noticeFolderSetOverwrite: 'Folder “{path}” set to: {mode} ({count} child rule(s) overwritten).',
    noticeFolderCleared: 'Cleared Math Preview rule for folder “{path}”.',
    noticeFolderClearedOverwrite: 'Cleared Math Preview rule for folder “{path}” ({count} child rule(s) also cleared).',
    noticeOverridesCleared: 'Cleared {count} per-note override(s).',
    noticeToggleError: 'Could not update Math Preview for “{name}”.',
    noticeBulkDone: 'Vault default set to {action} Math Preview ({count} override(s) cleared).',
    noticeSaveError: 'Could not save plugin settings. See the developer console for details.',
    noticeBulkSaveError: 'Could not save the vault-wide setting. See the developer console for details.',
    noticeEditorUnavailable: 'This Obsidian version does not expose the required editor support. Math Preview will remain unchanged.',
    consoleEditor: 'Could not update an editor.',
    consoleSettings: 'Could not save settings.',
    consoleBulk: 'Bulk update failed',
    consoleToggle: 'Could not toggle the current note.',
    consoleRename: 'Could not update renamed path preferences.',
    consoleDelete: 'Could not clean deleted path preferences.',
    consoleRemoveStale: 'Could not remove stale path preferences.',
  },
  ko: {
    languageName: '플러그인 언어',
    languageDesc: '플러그인에서 사용할 언어를 선택합니다. 명령어 팔레트 이름은 플러그인을 다시 활성화한 뒤 반영됩니다.',
    langAuto: '자동 (Obsidian 언어 따라가기)',
    english: '영어 (English)',
    korean: '한국어',
    defaultModeName: '기본 실시간 미리보기 수식 모드',
    defaultModeDesc: '노트별 예외, 폴더 규칙, 태그 규칙이 없는 모든 노트(새 노트 포함)에 적용됩니다.',
    preferredOffModeName: '빠른 토글 시 적용할 비활성화 모드',
    preferredOffModeDesc: '상태 표시줄, 상단 아이콘, 또는 전환 명령어로 수식을 끌 때 전환될 모드를 선택합니다.',
    showStatusBarName: '상태 표시줄에 표시',
    showStatusBarDesc: '하단 상태 표시줄에 현재 노트의 수식 미리보기 모드를 표시하고 클릭으로 바로 전환합니다.',
    headerButtonName: '에디터 상단 헤더 토글 버튼',
    headerButtonDesc: '노트 상단 우측 액션 바에 빠른 전환 아이콘을 표시합니다(상태 표시줄이 없는 모바일에서 유용합니다).',
    headerVisMobile: '모바일에서만 표시 (기본값)',
    headerVisAlways: '항상 표시 (PC·모바일)',
    headerVisHidden: '숨김',
    modeEnabled: '켜기 (기본 렌더링)',
    modeDisabled: '전체 끄기',
    modeTablesOnly: '표 내부만 끄기',
    modeInlineOnly: '인라인($)만 끄기 (블록 $$ 유지)',
    modeShortEnabled: '켬',
    modeShortDisabled: '끔',
    modeShortTablesOnly: '표 끔',
    modeShortInlineOnly: '인라인 끔',
    rulesHeading: '자동 규칙 (폴더 및 태그)',
    rulesDesc: '우선순위: 노트별 설정 → 가장 가까운 폴더 규칙 → 태그 규칙 → 보관함 기본값. 파일 탐색기에서 노트나 폴더를 우클릭해서도 바로 설정할 수 있습니다.',
    disabledTagsName: '규칙을 적용할 태그',
    disabledTagsDesc: '쉼표로 구분해 입력하세요(# 생략 가능). 해당 태그나 하위 태그가 포함된 노트에 아래 태그 규칙 모드가 자동 적용됩니다.',
    disabledTagsPlaceholder: '예: no-math, i18n, code-docs',
    tagModeName: '태그 규칙 적용 모드',
    tagModeDesc: '위 태그가 포함된 노트에 적용할 실시간 미리보기 수식 모드입니다.',
    addFolderRuleName: '폴더 규칙 추가',
    addFolderRuleDesc: '보관함 폴더 경로를 입력하거나 파일 탐색기에서 폴더를 우클릭해 설정하세요. 가장 깊은 하위 폴더 규칙이 우선 적용됩니다.',
    addFolderRulePlaceholder: '예: Dev/Localization',
    addButton: '추가',
    removeButton: '삭제',
    folderRuleEntryDesc: '실시간 미리보기 수식: {state}',
    folderRuleEmpty: '설정된 폴더 규칙이 없습니다. 파일 탐색기에서 폴더를 우클릭하면 빠르게 추가할 수 있습니다.',
    folderPathRequired: '유효한 폴더 경로를 먼저 입력하세요.',
    allNotesHeading: '보관함 전체 일괄 적용',
    allNotesDesc: '보관함 기본 모드를 변경하고 기존 노트별 예외 설정을 모두 초기화합니다. 폴더 규칙과 태그 규칙은 유지되며, 노트 원문이나 frontmatter는 변경하지 않습니다.',
    disableAllName: '모든 노트에서 수식 미리보기 끄기',
    disableAllDesc: '보관함 기본값을 전체 끄기로 바꾸고 기존 노트별 예외 설정을 초기화합니다.',
    disableAllButton: '모든 노트에서 끄기',
    enableAllName: '모든 노트에서 수식 미리보기 켜기',
    enableAllDesc: '보관함 기본값을 켜기로 바꾸고 기존 노트별 예외 설정을 초기화합니다.',
    enableAllButton: '모든 노트에서 켜기',
    overridesHeading: '노트별 예외 설정',
    overridesDesc: '명령어 팔레트, 상태 표시줄, 상단 버튼, 또는 파일 탐색기 우클릭 메뉴에서 개별 노트의 모드를 바꿀 수 있습니다. 모든 설정은 노트가 아닌 플러그인 데이터에 저장됩니다.',
    clearOverridesName: '노트별 예외 설정 모두 초기화',
    clearOverridesDesc: '현재 노트별 예외 설정 {count}개가 저장되어 있습니다.',
    clearOverridesButton: '예외 초기화',
    modalDisableTitle: '보관함 전체에서 수식 미리보기를 끌까요?',
    modalEnableTitle: '보관함 전체에서 수식 미리보기를 켤까요?',
    modalDescription: '실시간 미리보기 수식 기본값을 {action} 설정하고, 기존 노트별 예외 설정 {count}개를 초기화합니다.',
    modalStorage: '폴더 규칙과 태그 규칙은 유지됩니다. 노트 내용이나 frontmatter는 변경하지 않습니다.',
    folderModalTitleSet: '“{path}” 폴더에 “{mode}” 모드를 적용할까요?',
    folderModalTitleClear: '“{path}” 폴더 규칙을 삭제할까요?',
    folderModalDesc: '이 폴더 하위에 개별 노트 설정 {notes}개, 하위 폴더 규칙 {folders}개가 이미 설정되어 있습니다.',
    folderModalHint: '하위의 모든 파일/폴더에 일괄 적용할지, 개별 설정이 없는 항목에만 적용할지 선택하세요.',
    folderModalOverwrite: '하위 전체에 일괄 적용',
    folderModalKeep: '개별 설정 없는 항목만 적용',
    cancel: '취소',
    applying: '적용 중…',
    confirmDisable: '보관함 전체에서 끄기',
    confirmEnable: '보관함 전체에서 켜기',
    commandToggle: '현재 노트의 수식 미리보기 전환',
    commandSetTablesOnly: '현재 노트를 표 내부만 끄기 모드로 설정',
    commandSetInlineOnly: '현재 노트를 인라인($)만 끄기(블록 $$ 유지) 모드로 설정',
    commandResetOverride: '현재 노트의 수식 미리보기 예외 초기화',
    commandDisableAll: '보관함의 모든 노트에서 수식 미리보기 끄기',
    commandEnableAll: '보관함의 모든 노트에서 수식 미리보기 켜기',
    menuRootTitle: '수식 미리보기',
    menuNoteEnable: '켜기 (기본 렌더링)',
    menuNoteDisable: '전체 끄기',
    menuNoteTablesOnly: '표 내부만 끄기',
    menuNoteInlineOnly: '인라인($)만 끄기 (블록 $$ 유지)',
    menuResetNote: '상위 규칙/기본값으로 되돌리기',
    menuFolderEnable: '이 폴더: 켜기 (기본 렌더링)',
    menuFolderDisable: '이 폴더: 전체 끄기',
    menuFolderTablesOnly: '이 폴더: 표 내부만 끄기',
    menuFolderInlineOnly: '이 폴더: 인라인($)만 끄기',
    menuClearFolderRule: '이 폴더 규칙 삭제',
    statusBarPrefix: '수식: {mode}',
    statusTooltip: '실시간 미리보기 수식: {mode} ({reason}). 클릭해 현재 노트 상태를 전환합니다.',
    reasonNote: '노트 개별 설정',
    reasonFolder: '폴더 규칙: {detail}',
    reasonTag: '태그 규칙: {detail}',
    reasonDefault: '보관함 기본값',
    actionDisable: '끄도록',
    actionEnable: '켜도록',
    actionDisabled: '비활성화',
    actionEnabled: '활성화',
    noticeModeChanged: '“{name}” 노트: {mode}',
    noticeResetNote: '“{name}” 노트의 개별 수식 설정을 초기화했습니다.',
    noticeFolderSet: '“{path}” 폴더: {mode}',
    noticeFolderSetOverwrite: '“{path}” 폴더와 하위 항목에 “{mode}” 일괄 적용(개별 설정 {count}개 정리).',
    noticeFolderCleared: '“{path}” 폴더의 수식 미리보기 규칙을 삭제했습니다.',
    noticeFolderClearedOverwrite: '“{path}” 폴더와 하위 규칙 {count}개를 함께 삭제했습니다.',
    noticeOverridesCleared: '노트별 예외 설정 {count}개를 초기화했습니다.',
    noticeToggleError: '“{name}” 노트의 수식 미리보기 설정을 변경하지 못했습니다.',
    noticeBulkDone: '보관함 기본값을 {action}로 설정했습니다(노트 예외 {count}개 초기화).',
    noticeSaveError: '플러그인 설정을 저장하지 못했습니다. 개발자 콘솔에서 자세한 내용을 확인하세요.',
    noticeBulkSaveError: '보관함 전체 설정을 저장하지 못했습니다. 개발자 콘솔에서 자세한 내용을 확인하세요.',
    noticeEditorUnavailable: '이 Obsidian 버전에서는 필요한 편집기 기능을 사용할 수 없습니다. 수식 미리보기 설정은 변경되지 않습니다.',
    consoleEditor: '편집기를 업데이트하지 못했습니다.',
    consoleSettings: '설정을 저장하지 못했습니다.',
    consoleBulk: '보관함 전체 설정 적용 실패',
    consoleToggle: '현재 노트의 설정을 전환하지 못했습니다.',
    consoleRename: '이름이 변경된 경로의 설정을 갱신하지 못했습니다.',
    consoleDelete: '삭제된 경로의 설정을 정리하지 못했습니다.',
    consoleRemoveStale: '존재하지 않는 경로의 설정을 정리하지 못했습니다.',
  },
};

function interpolate(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (_match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : `{${key}}`,
  );
}

function detectObsidianLanguage() {
  try {
    const stored = window.localStorage?.getItem('language');
    if (typeof stored === 'string' && stored.toLowerCase().startsWith('ko')) return 'ko';
    if (typeof stored === 'string' && stored.length > 0) return 'en';
  } catch (_error) {
    // Ignore storage access restrictions and fall back to navigator.
  }

  const navLang = typeof navigator !== 'undefined' ? navigator.language : '';
  return typeof navLang === 'string' && navLang.toLowerCase().startsWith('ko') ? 'ko' : 'en';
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

// --- Display block math ($$...$$) finder & widget for "inline-only" mode ---

function findDisplayMathBlocks(doc) {
  const blocks = [];
  const totalLines = doc.lines;
  let lineNo = 1;

  // Skip YAML frontmatter if present on line 1.
  if (totalLines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= totalLines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        lineNo = j + 1;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  while (lineNo <= totalLines) {
    const line = doc.line(lineNo);
    const text = line.text;
    const trimmed = text.trim();

    // Track fenced code blocks so $$ inside code blocks is ignored.
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        lineNo += 1;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        lineNo += 1;
        continue;
      }
    }

    if (inFence) {
      lineNo += 1;
      continue;
    }

    // Single-line display math block: $$...$$
    const singleLineMatch = text.match(/^\s*\$\$(.+?)\$\$\s*$/);
    if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
      blocks.push({
        from: line.from,
        to: line.to,
        tex: singleLineMatch[1].trim(),
      });
      lineNo += 1;
      continue;
    }

    // Multi-line display math block: opening $$ on its own line.
    if (/^\s*\$\$\s*$/.test(text)) {
      let endLineNo = -1;
      const bodyLines = [];
      for (let j = lineNo + 1; j <= totalLines; j += 1) {
        const nextText = doc.line(j).text;
        if (/^\s*\$\$\s*$/.test(nextText)) {
          endLineNo = j;
          break;
        }
        bodyLines.push(nextText);
      }

      if (endLineNo !== -1) {
        const tex = bodyLines.join('\n').trim();
        if (tex.length > 0) {
          blocks.push({
            from: line.from,
            to: doc.line(endLineNo).to,
            tex,
          });
        }
        lineNo = endLineNo + 1;
        continue;
      }
    }

    lineNo += 1;
  }

  return blocks;
}

let mathJaxReadyPromise = null;

function ensureMathJaxLoaded() {
  if (typeof loadMathJax !== 'function') return Promise.resolve();
  if (!mathJaxReadyPromise) {
    mathJaxReadyPromise = Promise.resolve(loadMathJax()).catch(() => undefined);
  }
  return mathJaxReadyPromise;
}

class BlockMathWidget extends WidgetType {
  constructor(tex, pos) {
    super();
    this.tex = tex;
    this.pos = pos;
  }

  eq(other) {
    return other instanceof BlockMathWidget && other.tex === this.tex;
  }

  toDOM(view) {
    const container = document.createElement('div');
    container.className = 'mpc-block-math math math-block is-loaded';

    const renderIntoContainer = () => {
      try {
        if (typeof renderMath === 'function') {
          const rendered = renderMath(this.tex, true);
          container.textContent = '';
          container.appendChild(rendered);
          if (typeof finishRenderMath === 'function') {
            void finishRenderMath();
          }
          return true;
        }
      } catch (_error) {
        // Fall back to raw text if MathJax fails to render this block.
      }
      return false;
    };

    if (!renderIntoContainer()) {
      const fallback = document.createElement('div');
      fallback.className = 'mpc-block-math-fallback';
      fallback.textContent = `$$\n${this.tex}\n$$`;
      container.appendChild(fallback);

      void ensureMathJaxLoaded().then(() => {
        if (container.isConnected) {
          renderIntoContainer();
        }
      });
    }

    container.addEventListener('mousedown', (event) => {
      event.preventDefault();
      try {
        const anchor = Math.min(Math.max(0, this.pos), view.state.doc.length);
        view.dispatch({ selection: { anchor } });
        view.focus();
      } catch (_error) {
        // Ignore if the view is detaching.
      }
    });

    return container;
  }

  ignoreEvent() {
    return false;
  }
}

function buildBlockMathDecorations(state) {
  if (!isLivePreview(state)) return Decoration.none;
  const blocks = findDisplayMathBlocks(state.doc);
  if (!blocks.length) return Decoration.none;

  const ranges = state.selection.ranges;
  const decorations = [];

  for (const block of blocks) {
    const cursorInside = ranges.some(
      (range) => range.from <= block.to && range.to >= block.from,
    );
    if (cursorInside) continue;

    decorations.push(
      Decoration.replace({
        widget: new BlockMathWidget(block.tex, block.from),
        block: true,
      }).range(block.from, block.to),
    );
  }

  return Decoration.set(decorations, true);
}

const blockMathPreviewField = StateField.define({
  create(state) {
    return buildBlockMathDecorations(state);
  },
  update(decorations, tr) {
    if (
      tr.docChanged ||
      tr.selection ||
      isLivePreview(tr.startState) !== isLivePreview(tr.state)
    ) {
      return buildBlockMathDecorations(tr.state);
    }
    return decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

function isStreamTableLine(lineText) {
  if (typeof lineText !== 'string') return false;
  const trimmed = lineText.trim();
  if (!trimmed) return false;
  if (/^(`{3,}|~{3,})/.test(trimmed)) return false;
  if (isTableDelimiterLine(trimmed)) return true;
  if (trimmed.startsWith('|') && trimmed.indexOf('|', 1) !== -1) return true;
  return false;
}

// --- Markdown table & inline math helpers for Live Preview table widgets ---

function countPrecedingBackslashes(text, index) {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) {
    count += 1;
  }
  return count;
}

function isEscaped(text, index) {
  return countPrecedingBackslashes(text, index) % 2 === 1;
}

function isTableDelimiterLine(line) {
  if (typeof line !== 'string') return false;
  const trimmed = line.trim();
  if (!trimmed || !trimmed.includes('-')) return false;
  if (!trimmed.includes('|')) {
    return /^:?-{1,}:?$/.test(trimmed);
  }
  return /^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?$/.test(trimmed);
}

function isTableCandidateLine(line) {
  if (typeof line !== 'string') return false;
  const trimmed = line.trim();
  if (!trimmed) return false;
  if (/^(`{3,}|~{3,})/.test(trimmed)) return false;
  return trimmed.includes('|');
}

function splitMarkdownTableRow(line) {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !isEscaped(text, text.length - 1)) {
    text = text.slice(0, -1);
  }

  const cells = [];
  let current = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    // Preserve inline code spans verbatim so pipes inside `...` do not split cells.
    if (ch === '`' && !isEscaped(text, i)) {
      let ticks = 1;
      while (i + ticks < text.length && text[i + ticks] === '`') ticks += 1;
      const closeIndex = text.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        current += text.slice(i, closeIndex + ticks);
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '|' && !isEscaped(text, i)) {
      cells.push(current.trim().replace(/\\\|/g, '|'));
      current = '';
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  cells.push(current.trim().replace(/\\\|/g, '|'));
  return cells;
}

function extractMathSpansFromCell(cellText) {
  if (typeof cellText !== 'string' || !cellText.includes('$')) return [];

  const spans = [];
  let i = 0;

  while (i < cellText.length) {
    const ch = cellText[i];

    // Skip inline code spans (`...`).
    if (ch === '`' && !isEscaped(cellText, i)) {
      let ticks = 1;
      while (i + ticks < cellText.length && cellText[i + ticks] === '`') ticks += 1;
      const closeIndex = cellText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '$' && !isEscaped(cellText, i)) {
      // Check display math ($$...$$) first.
      if (cellText[i + 1] === '$') {
        let j = i + 2;
        let foundClose = -1;
        while (j < cellText.length - 1) {
          if (cellText[j] === '$' && cellText[j + 1] === '$' && !isEscaped(cellText, j)) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 2) {
          spans.push(cellText.slice(i, foundClose + 2));
          i = foundClose + 2;
          continue;
        }
        i += 2;
        continue;
      }

      // Inline math ($...$): opening $ must not be followed by whitespace.
      const nextChar = cellText[i + 1];
      if (nextChar && !/\s/.test(nextChar)) {
        let j = i + 1;
        let foundClose = -1;
        while (j < cellText.length) {
          if (
            cellText[j] === '$' &&
            !isEscaped(cellText, j) &&
            cellText[j - 1] &&
            !/\s/.test(cellText[j - 1])
          ) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 1) {
          spans.push(cellText.slice(i, foundClose + 1));
          i = foundClose + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return spans;
}

function findMarkdownTableNearLine(doc, approxLineNumber) {
  const totalLines = doc.lines;
  const candidates = [approxLineNumber, approxLineNumber + 1, approxLineNumber - 1];
  let anchorLine = -1;

  for (const lineNo of candidates) {
    if (lineNo < 1 || lineNo > totalLines) continue;
    if (isTableCandidateLine(doc.line(lineNo).text)) {
      anchorLine = lineNo;
      break;
    }
  }

  if (anchorLine === -1) return null;

  let startLine = anchorLine;
  while (startLine > 1 && isTableCandidateLine(doc.line(startLine - 1).text)) {
    startLine -= 1;
  }

  let endLine = anchorLine;
  while (endLine < totalLines && isTableCandidateLine(doc.line(endLine + 1).text)) {
    endLine += 1;
  }

  if (endLine - startLine < 1) return null;

  // Locate the delimiter row inside the candidate block.
  let delimiterLine = -1;
  for (let lineNo = startLine + 1; lineNo <= endLine; lineNo += 1) {
    if (isTableDelimiterLine(doc.line(lineNo).text)) {
      delimiterLine = lineNo;
      break;
    }
  }

  if (delimiterLine === -1) return null;

  const headerRow = splitMarkdownTableRow(doc.line(delimiterLine - 1).text);
  const bodyRows = [];
  for (let lineNo = delimiterLine + 1; lineNo <= endLine; lineNo += 1) {
    bodyRows.push(splitMarkdownTableRow(doc.line(lineNo).text));
  }

  return [headerRow, ...bodyRows];
}

function extractMathFallback(mathEl) {
  try {
    const doc = window.MathJax?.startup?.document;
    if (doc && typeof doc.getMathItemsWithin === 'function') {
      const items = doc.getMathItemsWithin(mathEl);
      if (Array.isArray(items) && items.length > 0 && typeof items[0]?.math === 'string') {
        const delim = items[0].display || mathEl.classList.contains('math-block') ? '$$' : '$';
        return `${delim}${items[0].math}${delim}`;
      }
    }
  } catch (_error) {
    // Ignore MathJax internal lookup failures.
  }

  const dataLatex = mathEl.getAttribute('data-latex');
  if (typeof dataLatex === 'string' && dataLatex.length > 0) {
    const delim = mathEl.classList.contains('math-block') ? '$$' : '$';
    return `${delim}${dataLatex}${delim}`;
  }

  return null;
}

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

class MathPreviewControlSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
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

  display() {
    const { containerEl } = this;
    containerEl.empty();

    // General settings (no top-level plugin-name heading per Obsidian Plugin Guidelines).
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

    // Automatic rules section.
    new Setting(containerEl)
      .setName(this.plugin.t('rulesHeading'))
      .setDesc(this.plugin.t('rulesDesc'))
      .setHeading();

    new Setting(containerEl)
      .setName(this.plugin.t('disabledTagsName'))
      .setDesc(this.plugin.t('disabledTagsDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('disabledTagsPlaceholder'))
          .setValue(this.plugin.settings.disabledTags.join(', '))
          .onChange(async (value) => {
            const previous = this.plugin.settings.disabledTags;
            this.plugin.settings.disabledTags = parseTagList(value);
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateUiIndicators();
            } catch (error) {
              this.plugin.settings.disabledTags = previous;
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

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
            } catch (error) {
              this.plugin.settings.tagMode = previous;
              dropdown.setValue(previous);
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    let pendingFolderPath = '';
    let pendingFolderState = this.plugin.settings.preferredOffMode;

    new Setting(containerEl)
      .setName(this.plugin.t('addFolderRuleName'))
      .setDesc(this.plugin.t('addFolderRuleDesc'))
      .addText((text) => {
        text
          .setPlaceholder(this.plugin.t('addFolderRulePlaceholder'))
          .onChange((value) => {
            pendingFolderPath = value;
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
          .onClick(() => {
            const normalized = normalizeVaultPath(pendingFolderPath);
            if (!normalized) {
              new Notice(this.plugin.t('folderPathRequired'));
              return;
            }
            this.plugin.requestFolderRuleChange(normalized, pendingFolderState, () => {
              this.display();
            });
          });
      });

    const folderEntries = Object.entries(this.plugin.settings.folderRules).sort(([a], [b]) =>
      a.localeCompare(b),
    );

    if (folderEntries.length === 0) {
      containerEl.createEl('p', {
        text: this.plugin.t('folderRuleEmpty'),
        cls: 'mpc-empty-note',
      });
    } else {
      for (const [folderPath, mode] of folderEntries) {
        new Setting(containerEl)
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
                this.plugin.requestFolderRuleChange(folderPath, null, () => {
                  this.display();
                });
              });
          });
      }
    }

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

    // Per-note overrides section.
    new Setting(containerEl)
      .setName(this.plugin.t('overridesHeading'))
      .setDesc(this.plugin.t('overridesDesc'))
      .setHeading();

    const overrideCount = Object.keys(this.plugin.settings.noteOverrides).length;
    new Setting(containerEl)
      .setName(this.plugin.t('clearOverridesName'))
      .setDesc(this.plugin.t('clearOverridesDesc', { count: overrideCount }))
      .addButton((button) => {
        button
          .setButtonText(this.plugin.t('clearOverridesButton'))
          .setDisabled(overrideCount === 0)
          .onClick(async () => {
            await this.plugin.clearAllNoteOverrides();
            this.display();
          });
      });
  }
}

class MathPreviewControlPlugin extends Plugin {
  async onload() {
    this.isLoaded = true;
    this.controllers = new Set();
    this.viewActionButtons = new WeakMap();
    this.saveQueue = Promise.resolve();
    this.statusBarEl = null;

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
      controller.restoreTableWidgets();
      controller.disconnectObserver();
    }
    this.controllers.clear();
    this.removeAllHeaderButtons();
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

  async loadSettings() {
    const stored = (await this.loadData()) || {};

    const interfaceLanguage =
      stored.interfaceLanguage === 'ko' ||
      stored.interfaceLanguage === 'en' ||
      stored.interfaceLanguage === 'auto'
        ? stored.interfaceLanguage
        : DEFAULT_SETTINGS.interfaceLanguage;

    let defaultMode = DEFAULT_SETTINGS.defaultMode;
    if (isValidMode(stored.defaultMode)) {
      defaultMode = stored.defaultMode;
    } else if (typeof stored.defaultDisabled === 'boolean') {
      defaultMode = stored.defaultDisabled ? 'disabled' : 'enabled';
    } else if (typeof stored.disableMathPreviewForNewNotes === 'boolean') {
      defaultMode = stored.disableMathPreviewForNewNotes ? 'disabled' : 'enabled';
    }

    const preferredOffMode = isValidOffMode(stored.preferredOffMode)
      ? stored.preferredOffMode
      : DEFAULT_SETTINGS.preferredOffMode;

    const showStatusBar =
      typeof stored.showStatusBar === 'boolean'
        ? stored.showStatusBar
        : DEFAULT_SETTINGS.showStatusBar;

    const headerButtonVisibility = HEADER_VISIBILITY_OPTIONS.has(stored.headerButtonVisibility)
      ? stored.headerButtonVisibility
      : DEFAULT_SETTINGS.headerButtonVisibility;

    const disabledTags = Array.isArray(stored.disabledTags)
      ? [...new Set(stored.disabledTags.map(normalizeTag).filter(Boolean))].sort()
      : [];

    const tagMode = isValidOffMode(stored.tagMode)
      ? stored.tagMode
      : DEFAULT_SETTINGS.tagMode;

    const folderRules = {};
    if (stored.folderRules && typeof stored.folderRules === 'object') {
      for (const [rawPath, value] of Object.entries(stored.folderRules)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && isValidMode(value)) {
          folderRules[normalized] = value;
        }
      }
    }

    const noteOverrides = {};
    if (stored.noteOverrides && typeof stored.noteOverrides === 'object') {
      for (const [rawPath, value] of Object.entries(stored.noteOverrides)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && normalized !== '/' && isValidMode(value)) {
          noteOverrides[normalized] = value;
        }
      }
    } else if (Array.isArray(stored.disabledNotePaths)) {
      for (const rawPath of stored.disabledNotePaths) {
        if (typeof rawPath !== 'string') continue;
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && normalized !== '/') {
          noteOverrides[normalized] = 'disabled';
        }
      }
    }

    this.settings = {
      interfaceLanguage,
      defaultMode,
      preferredOffMode,
      showStatusBar,
      headerButtonVisibility,
      disabledTags,
      tagMode,
      folderRules,
      noteOverrides,
    };
  }

  persistData() {
    const sortedFolders = {};
    for (const key of Object.keys(this.settings.folderRules).sort()) {
      sortedFolders[key] = this.settings.folderRules[key];
    }

    const sortedOverrides = {};
    for (const key of Object.keys(this.settings.noteOverrides).sort()) {
      sortedOverrides[key] = this.settings.noteOverrides[key];
    }

    const snapshot = {
      interfaceLanguage: this.settings.interfaceLanguage,
      defaultMode: this.settings.defaultMode,
      preferredOffMode: this.settings.preferredOffMode,
      showStatusBar: this.settings.showStatusBar,
      headerButtonVisibility: this.settings.headerButtonVisibility,
      disabledTags: [...this.settings.disabledTags].sort(),
      tagMode: this.settings.tagMode,
      folderRules: sortedFolders,
      noteOverrides: sortedOverrides,
    };

    // Serialize writes so rapid toggles cannot let an older snapshot win.
    this.saveQueue = this.saveQueue
      .catch(() => undefined)
      .then(() => this.saveData(snapshot));

    return this.saveQueue;
  }

  registerSettingsTab() {
    this.addSettingTab(new MathPreviewControlSettingTab(this.app, this));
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

  registerContextMenus() {
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
          const resolved = this.resolveMathState(file);
          const hasOverride = Object.prototype.hasOwnProperty.call(
            this.settings.noteOverrides,
            file.path,
          );

          const noteOptions = [
            { mode: 'enabled', key: 'menuNoteEnable' },
            { mode: 'disabled', key: 'menuNoteDisable' },
            { mode: 'tables-only', key: 'menuNoteTablesOnly' },
            { mode: 'inline-only', key: 'menuNoteInlineOnly' },
          ];

          const populateNoteMenu = (targetMenu, prefix = '') => {
            for (const opt of noteOptions) {
              targetMenu.addItem((subItem) => {
                const isActive = resolved.mode === opt.mode;
                subItem
                  .setTitle(`${prefix}${this.t(opt.key)}`)
                  .setIcon(isActive ? 'check' : this.getModeIcon(opt.mode))
                  .onClick(() => {
                    void this.setNoteMode(file, opt.mode);
                  });
              });
            }

            if (hasOverride) {
              targetMenu.addSeparator();
              targetMenu.addItem((subItem) => {
                subItem
                  .setTitle(`${prefix}${this.t('menuResetNote')}`)
                  .setIcon('rotate-ccw')
                  .onClick(() => {
                    void this.resetNoteOverride(file);
                  });
              });
            }
          };

          menu.addItem((rootItem) => {
            rootItem.setTitle(this.t('menuRootTitle')).setIcon('sigma');
            if (typeof rootItem.setSubmenu === 'function') {
              const submenu = rootItem.setSubmenu();
              populateNoteMenu(submenu);
            } else {
              populateNoteMenu(menu, `${this.t('menuRootTitle')}: `);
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

    this.registerDomEvent(this.statusBarEl, 'keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const file = this.app.workspace.getActiveFile();
      if (file instanceof TFile && file.extension.toLowerCase() === 'md') {
        void this.toggleCurrentNote(file);
      }
    });

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.updateUiIndicators()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.updateUiIndicators()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.updateUiIndicators()));
  }

  shouldShowHeaderButton() {
    if (this.settings.headerButtonVisibility === 'hidden') return false;
    if (this.settings.headerButtonVisibility === 'always') return true;
    return Boolean(Platform?.isMobile);
  }

  buildTooltipForFile(file) {
    const resolved = this.resolveMathState(file);
    let reason = this.t('reasonDefault');
    if (resolved.source === 'note') {
      reason = this.t('reasonNote');
    } else if (resolved.source === 'folder') {
      reason = this.t('reasonFolder', { detail: resolved.detail });
    } else if (resolved.source === 'tag') {
      reason = this.t('reasonTag', { detail: resolved.detail });
    }

    return {
      resolved,
      tooltip: this.t('statusTooltip', {
        mode: this.getModeLabel(resolved.mode),
        reason,
      }),
    };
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
    this.statusBarEl.style.display = '';
    this.statusBarEl.setText(
      this.t('statusBarPrefix', { mode: this.getModeShortLabel(resolved.mode) }),
    );
    this.statusBarEl.toggleClass('is-math-disabled', resolved.mode !== 'enabled');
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
      buttonEl.setAttribute('aria-label', tooltip);
      buttonEl.setAttribute('title', tooltip);
    }
  }

  updateUiIndicators() {
    this.updateStatusBar();
    this.syncHeaderButtons();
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

        if (changed) {
          void this.persistData().catch((error) => {
            console.error(`[Math Preview Control] ${this.t('consoleRename')}`, error);
          });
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

        if (changed) {
          void this.persistData().catch((error) => {
            console.error(`[Math Preview Control] ${this.t('consoleDelete')}`, error);
          });
          this.refreshAllEditors();
          this.updateUiIndicators();
        }
      }),
    );

    this.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
        if (this.settings.disabledTags.length === 0) return;
        this.refreshEditorsForFile(file);
        this.updateUiIndicators();
      }),
    );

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

  resolveMathState(file) {
    if (!(file instanceof TFile)) {
      return { mode: 'enabled', disabled: false, source: 'default', detail: null };
    }

    const noteRule = this.settings.noteOverrides[file.path];
    if (isValidMode(noteRule)) {
      return {
        mode: noteRule,
        disabled: noteRule !== 'enabled',
        source: 'note',
        detail: file.path,
      };
    }

    const ancestors = getAncestorFolderPaths(file.path);
    for (const folderPath of ancestors) {
      const folderRule = this.settings.folderRules[folderPath];
      if (isValidMode(folderRule)) {
        return {
          mode: folderRule,
          disabled: folderRule !== 'enabled',
          source: 'folder',
          detail: folderPath,
        };
      }
    }

    const matchedTag = this.findMatchingDisabledTag(file);
    if (matchedTag) {
      const tagMode = isValidOffMode(this.settings.tagMode) ? this.settings.tagMode : 'disabled';
      return {
        mode: tagMode,
        disabled: true,
        source: 'tag',
        detail: `#${matchedTag}`,
      };
    }

    const defaultMode = isValidMode(this.settings.defaultMode)
      ? this.settings.defaultMode
      : 'enabled';
    return {
      mode: defaultMode,
      disabled: defaultMode !== 'enabled',
      source: 'default',
      detail: null,
    };
  }

  createEditorExtensions() {
    const codeMirror = window.CodeMirror;
    if (!codeMirror || typeof codeMirror.getMode !== 'function') {
      throw new Error('window.CodeMirror.getMode is unavailable');
    }

    // HyperMD's math option is an internal Obsidian integration, not a stable public API.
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

    // Table-only HyperMD wrapper: uses noMathMode on table rows so dollar signs
    // never break table widget boundaries, and native mathMode on all non-table lines.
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
    const blockMathCompartment = new Compartment();
    const plugin = this;

    const controllerExtension = ViewPlugin.fromClass(
      class MathPreviewController {
        constructor(view) {
          this.view = view;
          this.destroyed = false;
          this.appliedMode = 'enabled';
          this.refreshQueued = false;
          this.tableSyncQueued = false;
          this.isMutatingTables = false;
          this.observer = null;
          plugin.controllers.add(this);
          this.scheduleRefresh();
        }

        shouldSyncTables() {
          return this.appliedMode !== 'enabled';
        }

        update(update) {
          const oldFile = getEditorFile(update.startState);
          const newFile = getEditorFile(update.state);
          const oldLivePreview = isLivePreview(update.startState);
          const newLivePreview = isLivePreview(update.state);

          if (oldFile?.path !== newFile?.path || oldLivePreview !== newLivePreview) {
            this.scheduleRefresh();
          } else if (
            this.shouldSyncTables() &&
            !isNestedTableCellEditor(this.view) &&
            (update.docChanged || update.viewportChanged || update.selectionSet)
          ) {
            this.scheduleTableSync();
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
              const targetMode =
                file && isInLivePreview(this.view)
                  ? plugin.resolveMathState(file).mode
                  : 'enabled';

              const modeChanged = targetMode !== this.appliedMode;
              const scrollAnchor = modeChanged && isRootEditor ? this.captureScrollAnchor() : null;

              if (modeChanged) {
                if (targetMode === 'enabled' && isRootEditor) {
                  this.disconnectObserver();
                  this.restoreTableWidgets();
                }

                this.appliedMode = targetMode;

                let langExtension = [];
                if (!isRootEditor) {
                  // Nested table cell editor: disable math for any non-enabled mode.
                  langExtension = targetMode !== 'enabled' ? Prec.high(noMathExtension) : [];
                } else if (targetMode === 'disabled' || targetMode === 'inline-only') {
                  langExtension = Prec.high(noMathExtension);
                } else if (targetMode === 'tables-only') {
                  langExtension = Prec.high(tableNoMathExtension);
                }

                const mathWidgetExtension =
                  isRootEditor && targetMode === 'inline-only' ? blockMathPreviewField : [];

                this.view.dispatch({
                  effects: [
                    mathCompartment.reconfigure(langExtension),
                    blockMathCompartment.reconfigure(mathWidgetExtension),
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
                  });
                }
              }

              if (isRootEditor) {
                if (this.shouldSyncTables()) {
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
          if (!widgets.length) return;

          this.isMutatingTables = true;
          try {
            const doc = this.view.state.doc;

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
                  const rawSpans = mdCell ? extractMathSpansFromCell(mdCell) : [];

                  mathElements.forEach((mathEl, mathIndex) => {
                    const rawText = rawSpans[mathIndex] || extractMathFallback(mathEl);
                    if (!rawText) return;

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
                  });
                });
              });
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

        destroy() {
          this.destroyed = true;
          this.disconnectObserver();
          this.restoreTableWidgets();
          plugin.controllers.delete(this);
        }
      },
    );

    this.registerEditorExtension([
      mathCompartment.of([]),
      blockMathCompartment.of([]),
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

    this.settings.noteOverrides[file.path] = nextMode;

    try {
      await this.persistData();
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      new Notice(
        this.t('noticeModeChanged', {
          name: file.basename,
          mode: this.getModeLabel(nextMode),
        }),
      );
    } catch (error) {
      if (hadPrevious) this.settings.noteOverrides[file.path] = previousValue;
      else delete this.settings.noteOverrides[file.path];
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      console.error(`[Math Preview Control] ${this.t('consoleToggle')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeToggleError', { name: file.basename })}`);
    }
  }

  async resetNoteOverride(file) {
    if (!Object.prototype.hasOwnProperty.call(this.settings.noteOverrides, file.path)) return;
    const previous = this.settings.noteOverrides[file.path];
    delete this.settings.noteOverrides[file.path];

    try {
      await this.persistData();
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      new Notice(this.t('noticeResetNote', { name: file.basename }));
    } catch (error) {
      this.settings.noteOverrides[file.path] = previous;
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      console.error(`[Math Preview Control] ${this.t('consoleToggle')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeToggleError', { name: file.basename })}`);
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
      new Notice(this.t('noticeOverridesCleared', { count }));
    } catch (error) {
      this.settings.noteOverrides = previous;
      this.refreshAllEditors();
      this.updateUiIndicators();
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
      throw error;
    }

    this.refreshAllEditors();
    this.updateUiIndicators();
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
  findMarkdownTableNearLine,
  findDisplayMathBlocks,
  getAncestorFolderPaths,
  isDescendantPath,
  parseTagList,
};

