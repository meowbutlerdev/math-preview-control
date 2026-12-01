const {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  TFile,
  TFolder,
  normalizePath,
  editorInfoField,
  editorLivePreviewField,
} = require('obsidian');

const { Compartment, Prec } = require('@codemirror/state');
const { StreamLanguage, ensureSyntaxTree } = require('@codemirror/language');
const { ViewPlugin } = require('@codemirror/view');

const DEFAULT_SETTINGS = {
  interfaceLanguage: 'auto',
  defaultDisabled: false,
  showStatusBar: true,
  disabledTags: [],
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
    defaultDisabledName: 'Disable Math Preview by default',
    defaultDisabledDesc: 'When enabled, Live Preview Math Preview is disabled across the vault (including newly created notes) unless overridden by a folder rule or per-note setting.',
    showStatusBarName: 'Show status bar indicator',
    showStatusBarDesc: 'Show the current note’s Math Preview state in the bottom status bar and click to toggle it.',
    rulesHeading: 'Automatic rules (folders & tags)',
    rulesDesc: 'Priority order: Per-note override → Deepest folder rule → Tag rule → Vault default. You can also right-click any note or folder in the File Explorer.',
    disabledTagsName: 'Disable Math Preview for tags',
    disabledTagsDesc: 'Comma-separated tags (with or without #). Notes with any matching tag (including nested subtags) automatically disable Math Preview in Live Preview.',
    disabledTagsPlaceholder: 'e.g. no-math, i18n, code-docs',
    addFolderRuleName: 'Add folder rule',
    addFolderRuleDesc: 'Enter a vault folder path (or right-click a folder in the File Explorer). Deepest matching folder rule wins.',
    addFolderRulePlaceholder: 'e.g. Dev/Localization',
    ruleStateDisabled: 'Disable',
    ruleStateEnabled: 'Enable',
    addButton: 'Add',
    removeButton: 'Remove',
    folderRuleEntryDesc: 'Live Preview Math Preview: {state}',
    folderRuleEmpty: 'No folder rules configured. Right-click any folder in the File Explorer to add one quickly.',
    folderPathRequired: 'Enter a valid folder path first.',
    allNotesHeading: 'Vault-wide bulk actions',
    allNotesDesc: 'Set the vault default and clear all per-note overrides in one step. Folder rules and tag rules remain unchanged. Note content and frontmatter are never modified.',
    disableAllName: 'Disable Math Preview in all notes',
    disableAllDesc: 'Set the vault default to disabled and clear all per-note overrides.',
    disableAllButton: 'Disable for all notes',
    enableAllName: 'Enable Math Preview in all notes',
    enableAllDesc: 'Set the vault default to enabled and clear all per-note overrides.',
    enableAllButton: 'Enable for all notes',
    overridesHeading: 'Per-note overrides',
    overridesDesc: 'Use the Command Palette, status bar indicator, or File Explorer right-click menu to override individual notes. All preferences are stored in plugin data, never inside your notes.',
    clearOverridesName: 'Clear all per-note overrides',
    clearOverridesDesc: '{count} note override(s) currently saved.',
    clearOverridesButton: 'Clear overrides',
    modalDisableTitle: 'Disable Math Preview across the vault?',
    modalEnableTitle: 'Enable Math Preview across the vault?',
    modalDescription: 'This sets the vault default to {action} Math Preview in Live Preview and clears {count} per-note override(s).',
    modalStorage: 'Folder rules and tag rules are kept intact. No note content or frontmatter will be changed.',
    folderModalTitleDisable: 'Apply folder rule (Disable) to “{path}”?',
    folderModalTitleEnable: 'Apply folder rule (Enable) to “{path}”?',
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
    commandResetOverride: 'Reset Math Preview Override for Current Note',
    commandDisableAll: 'Disable Math Preview for All Notes in Vault',
    commandEnableAll: 'Enable Math Preview for All Notes in Vault',
    menuRootTitle: 'Math Preview',
    menuDisableNote: 'Disable for this note',
    menuEnableNote: 'Enable for this note',
    menuResetNote: 'Reset to inherited rule',
    menuDisableFolder: 'Disable for this folder',
    menuEnableFolder: 'Enable for this folder',
    menuClearFolderRule: 'Clear folder rule',
    statusBarOff: 'Math: Off',
    statusBarOn: 'Math: On',
    statusTooltip: 'Live Preview Math Preview: {state} ({reason}). Click to toggle for this note.',
    reasonNote: 'this note override',
    reasonFolder: 'folder rule: {detail}',
    reasonTag: 'tag rule: {detail}',
    reasonDefault: 'vault default',
    stateDisabled: 'Off',
    stateEnabled: 'On',
    actionDisable: 'disable',
    actionEnable: 'enable',
    actionDisabled: 'disabled',
    actionEnabled: 'enabled',
    noticeEnabled: 'Math Preview enabled for “{name}”.',
    noticeDisabled: 'Math Preview disabled for “{name}”.',
    noticeResetNote: 'Cleared per-note Math Preview override for “{name}”.',
    noticeFolderDisabled: 'Math Preview disabled for folder “{path}”.',
    noticeFolderEnabled: 'Math Preview enabled for folder “{path}”.',
    noticeFolderCleared: 'Cleared Math Preview rule for folder “{path}”.',
    noticeFolderDisabledOverwrite: 'Math Preview disabled for folder “{path}” ({count} child rule(s) overwritten).',
    noticeFolderEnabledOverwrite: 'Math Preview enabled for folder “{path}” ({count} child rule(s) overwritten).',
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
    defaultDisabledName: '기본적으로 수식 미리보기 끄기',
    defaultDisabledDesc: '켜면 폴더 규칙이나 노트별 예외 설정이 없는 모든 노트(새 노트 포함)에서 실시간 미리보기 수식 렌더링을 자동으로 끕니다.',
    showStatusBarName: '상태 표시줄에 표시',
    showStatusBarDesc: '하단 상태 표시줄에 현재 노트의 수식 미리보기 상태를 표시하고 클릭으로 바로 전환합니다.',
    rulesHeading: '자동 규칙 (폴더 및 태그)',
    rulesDesc: '우선순위: 노트별 설정 → 가장 가까운 폴더 규칙 → 태그 규칙 → 보관함 기본값. 파일 탐색기에서 노트나 폴더를 우클릭해서도 바로 설정할 수 있습니다.',
    disabledTagsName: '수식 미리보기를 끌 태그',
    disabledTagsDesc: '쉼표로 구분해 입력하세요(# 생략 가능). 해당 태그나 하위 태그가 포함된 노트는 실시간 미리보기에서 수식 렌더링이 자동으로 꺼집니다.',
    disabledTagsPlaceholder: '예: no-math, i18n, code-docs',
    addFolderRuleName: '폴더 규칙 추가',
    addFolderRuleDesc: '보관함 폴더 경로를 입력하거나 파일 탐색기에서 폴더를 우클릭해 설정하세요. 가장 깊은 하위 폴더 규칙이 우선 적용됩니다.',
    addFolderRulePlaceholder: '예: Dev/Localization',
    ruleStateDisabled: '끄기',
    ruleStateEnabled: '켜기',
    addButton: '추가',
    removeButton: '삭제',
    folderRuleEntryDesc: '실시간 미리보기 수식: {state}',
    folderRuleEmpty: '설정된 폴더 규칙이 없습니다. 파일 탐색기에서 폴더를 우클릭하면 빠르게 추가할 수 있습니다.',
    folderPathRequired: '유효한 폴더 경로를 먼저 입력하세요.',
    allNotesHeading: '보관함 전체 일괄 적용',
    allNotesDesc: '보관함 기본값을 변경하고 기존 노트별 예외 설정을 모두 초기화합니다. 폴더 규칙과 태그 규칙은 유지되며, 노트 원문이나 frontmatter는 변경하지 않습니다.',
    disableAllName: '모든 노트에서 수식 미리보기 끄기',
    disableAllDesc: '보관함 기본값을 끄기로 바꾸고 기존 노트별 예외 설정을 초기화합니다.',
    disableAllButton: '모든 노트에서 끄기',
    enableAllName: '모든 노트에서 수식 미리보기 켜기',
    enableAllDesc: '보관함 기본값을 켜기로 바꾸고 기존 노트별 예외 설정을 초기화합니다.',
    enableAllButton: '모든 노트에서 켜기',
    overridesHeading: '노트별 예외 설정',
    overridesDesc: '명령어 팔레트, 상태 표시줄, 또는 파일 탐색기 우클릭 메뉴에서 개별 노트의 상태를 바꿀 수 있습니다. 모든 설정은 노트가 아닌 플러그인 데이터에 저장됩니다.',
    clearOverridesName: '노트별 예외 설정 모두 초기화',
    clearOverridesDesc: '현재 노트별 예외 설정 {count}개가 저장되어 있습니다.',
    clearOverridesButton: '예외 초기화',
    modalDisableTitle: '보관함 전체에서 수식 미리보기를 끌까요?',
    modalEnableTitle: '보관함 전체에서 수식 미리보기를 켤까요?',
    modalDescription: '실시간 미리보기 수식 기본값을 {action} 설정하고, 기존 노트별 예외 설정 {count}개를 초기화합니다.',
    modalStorage: '폴더 규칙과 태그 규칙은 유지됩니다. 노트 내용이나 frontmatter는 변경하지 않습니다.',
    folderModalTitleDisable: '“{path}” 폴더에 수식 끄기를 적용할까요?',
    folderModalTitleEnable: '“{path}” 폴더에 수식 켜기를 적용할까요?',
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
    commandResetOverride: '현재 노트의 수식 미리보기 예외 초기화',
    commandDisableAll: '보관함의 모든 노트에서 수식 미리보기 끄기',
    commandEnableAll: '보관함의 모든 노트에서 수식 미리보기 켜기',
    menuRootTitle: '수식 미리보기',
    menuDisableNote: '이 노트에서 끄기',
    menuEnableNote: '이 노트에서 켜기',
    menuResetNote: '상위 규칙/기본값으로 되돌리기',
    menuDisableFolder: '이 폴더에서 끄기',
    menuEnableFolder: '이 폴더에서 켜기',
    menuClearFolderRule: '이 폴더 규칙 삭제',
    statusBarOff: '수식: 끔',
    statusBarOn: '수식: 켬',
    statusTooltip: '실시간 미리보기 수식: {state} ({reason}). 클릭해 현재 노트 상태를 전환합니다.',
    reasonNote: '노트 개별 설정',
    reasonFolder: '폴더 규칙: {detail}',
    reasonTag: '태그 규칙: {detail}',
    reasonDefault: '보관함 기본값',
    stateDisabled: '꺼짐',
    stateEnabled: '켜짐',
    actionDisable: '끄도록',
    actionEnable: '켜도록',
    actionDisabled: '비활성화',
    actionEnabled: '활성화',
    noticeEnabled: '“{name}” 노트에서 수식 미리보기를 켰습니다.',
    noticeDisabled: '“{name}” 노트에서 수식 미리보기를 껐습니다.',
    noticeResetNote: '“{name}” 노트의 개별 수식 설정을 초기화했습니다.',
    noticeFolderDisabled: '“{path}” 폴더에서 수식 미리보기를 껐습니다.',
    noticeFolderEnabled: '“{path}” 폴더에서 수식 미리보기를 켰습니다.',
    noticeFolderCleared: '“{path}” 폴더의 수식 미리보기 규칙을 삭제했습니다.',
    noticeFolderDisabledOverwrite: '“{path}” 폴더와 하위 항목에 수식 끄기를 일괄 적용했습니다(개별 설정 {count}개 정리).',
    noticeFolderEnabledOverwrite: '“{path}” 폴더와 하위 항목에 수식 켜기를 일괄 적용했습니다(개별 설정 {count}개 정리).',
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

function isRuleValue(value) {
  return value === 'disabled' || value === 'enabled';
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

    let titleKey = 'folderModalTitleClear';
    if (this.ruleValue === 'disabled') titleKey = 'folderModalTitleDisable';
    else if (this.ruleValue === 'enabled') titleKey = 'folderModalTitleEnable';

    contentEl.createEl('h2', {
      text: this.plugin.t(titleKey, { path: this.folderPath }),
    });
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
              this.plugin.updateStatusBar();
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
      .setName(this.plugin.t('defaultDisabledName'))
      .setDesc(this.plugin.t('defaultDisabledDesc'))
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.defaultDisabled)
          .onChange(async (value) => {
            const previous = this.plugin.settings.defaultDisabled;
            this.plugin.settings.defaultDisabled = value;
            try {
              await this.plugin.persistData();
              this.plugin.refreshAllEditors();
              this.plugin.updateStatusBar();
            } catch (error) {
              this.plugin.settings.defaultDisabled = previous;
              toggle.setValue(previous);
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
              this.plugin.updateStatusBar();
            } catch (error) {
              this.plugin.settings.showStatusBar = previous;
              toggle.setValue(previous);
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
              this.plugin.updateStatusBar();
            } catch (error) {
              this.plugin.settings.disabledTags = previous;
              console.error(`[Math Preview Control] ${this.plugin.t('consoleSettings')}`, error);
              new Notice(`Math Preview Control: ${this.plugin.t('noticeSaveError')}`);
            }
          });
      });

    let pendingFolderPath = '';
    let pendingFolderState = 'disabled';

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
        dropdown
          .addOption('disabled', this.plugin.t('ruleStateDisabled'))
          .addOption('enabled', this.plugin.t('ruleStateEnabled'))
          .setValue(pendingFolderState)
          .onChange((value) => {
            pendingFolderState = value === 'enabled' ? 'enabled' : 'disabled';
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
      for (const [folderPath, state] of folderEntries) {
        const stateLabel = this.plugin.t(
          state === 'disabled' ? 'stateDisabled' : 'stateEnabled',
        );
        new Setting(containerEl)
          .setName(folderPath)
          .setDesc(this.plugin.t('folderRuleEntryDesc', { state: stateLabel }))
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
    this.saveQueue = Promise.resolve();
    this.statusBarEl = null;

    await this.loadSettings();
    this.registerSettingsTab();
    this.registerCommands();
    this.registerContextMenus();
    this.registerStatusBar();
    this.registerVaultEvents();

    let noMathExtension;
    try {
      noMathExtension = this.createNoMathExtension();
    } catch (error) {
      console.error('[Math Preview Control] Could not create the no-math editor extension.', error);
      new Notice(`Math Preview Control: ${this.t('noticeEditorUnavailable')}`);
      return;
    }

    this.registerPerEditorExtension(noMathExtension);
    this.updateStatusBar();
  }

  onunload() {
    this.isLoaded = false;
    for (const controller of this.controllers) {
      controller.restoreTableWidgets();
      controller.disconnectObserver();
    }
    this.controllers.clear();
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

  async loadSettings() {
    const stored = (await this.loadData()) || {};

    const interfaceLanguage =
      stored.interfaceLanguage === 'ko' ||
      stored.interfaceLanguage === 'en' ||
      stored.interfaceLanguage === 'auto'
        ? stored.interfaceLanguage
        : DEFAULT_SETTINGS.interfaceLanguage;

    const defaultDisabled =
      typeof stored.defaultDisabled === 'boolean'
        ? stored.defaultDisabled
        : typeof stored.disableMathPreviewForNewNotes === 'boolean'
          ? stored.disableMathPreviewForNewNotes
          : DEFAULT_SETTINGS.defaultDisabled;

    const showStatusBar =
      typeof stored.showStatusBar === 'boolean'
        ? stored.showStatusBar
        : DEFAULT_SETTINGS.showStatusBar;

    const disabledTags = Array.isArray(stored.disabledTags)
      ? [...new Set(stored.disabledTags.map(normalizeTag).filter(Boolean))].sort()
      : [];

    const folderRules = {};
    if (stored.folderRules && typeof stored.folderRules === 'object') {
      for (const [rawPath, value] of Object.entries(stored.folderRules)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && isRuleValue(value)) {
          folderRules[normalized] = value;
        }
      }
    }

    const noteOverrides = {};
    if (stored.noteOverrides && typeof stored.noteOverrides === 'object') {
      for (const [rawPath, value] of Object.entries(stored.noteOverrides)) {
        const normalized = normalizeVaultPath(rawPath);
        if (normalized && normalized !== '/' && isRuleValue(value)) {
          noteOverrides[normalized] = value;
        }
      }
    } else if (Array.isArray(stored.disabledNotePaths)) {
      // Migrate legacy v1 draft data cleanly.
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
      defaultDisabled,
      showStatusBar,
      disabledTags,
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
      defaultDisabled: this.settings.defaultDisabled,
      showStatusBar: this.settings.showStatusBar,
      disabledTags: [...this.settings.disabledTags].sort(),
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

          const populateNoteMenu = (targetMenu, prefix = '') => {
            targetMenu.addItem((subItem) => {
              subItem
                .setTitle(`${prefix}${this.t(resolved.disabled ? 'menuEnableNote' : 'menuDisableNote')}`)
                .setIcon(resolved.disabled ? 'sigma' : 'code-2')
                .onClick(() => {
                  void this.toggleCurrentNote(file);
                });
            });

            if (hasOverride) {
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

          const populateFolderMenu = (targetMenu, prefix = '') => {
            if (existingRule !== 'disabled') {
              targetMenu.addItem((subItem) => {
                subItem
                  .setTitle(`${prefix}${this.t('menuDisableFolder')}`)
                  .setIcon('code-2')
                  .onClick(() => {
                    this.requestFolderRuleChange(folderPath, 'disabled');
                  });
              });
            }

            if (existingRule !== 'enabled') {
              targetMenu.addItem((subItem) => {
                subItem
                  .setTitle(`${prefix}${this.t('menuEnableFolder')}`)
                  .setIcon('sigma')
                  .onClick(() => {
                    this.requestFolderRuleChange(folderPath, 'enabled');
                  });
              });
            }

            if (existingRule) {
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

    this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.updateStatusBar()));
    this.registerEvent(this.app.workspace.on('file-open', () => this.updateStatusBar()));
    this.registerEvent(this.app.workspace.on('layout-change', () => this.updateStatusBar()));
  }

  updateStatusBar() {
    if (!this.statusBarEl) return;

    const file = this.app.workspace.getActiveFile();
    const isMarkdown = file instanceof TFile && file.extension.toLowerCase() === 'md';

    if (!this.settings.showStatusBar || !isMarkdown) {
      this.statusBarEl.style.display = 'none';
      return;
    }

    const resolved = this.resolveMathState(file);
    this.statusBarEl.style.display = '';
    this.statusBarEl.setText(this.t(resolved.disabled ? 'statusBarOff' : 'statusBarOn'));
    this.statusBarEl.toggleClass('is-math-disabled', resolved.disabled);

    let reason = this.t('reasonDefault');
    if (resolved.source === 'note') {
      reason = this.t('reasonNote');
    } else if (resolved.source === 'folder') {
      reason = this.t('reasonFolder', { detail: resolved.detail });
    } else if (resolved.source === 'tag') {
      reason = this.t('reasonTag', { detail: resolved.detail });
    }

    const stateLabel = this.t(resolved.disabled ? 'stateDisabled' : 'stateEnabled');
    const tooltip = this.t('statusTooltip', { state: stateLabel, reason });
    this.statusBarEl.setAttribute('aria-label', tooltip);
    this.statusBarEl.setAttribute('title', tooltip);
  }

  registerVaultEvents() {
    this.registerEvent(
      this.app.vault.on('rename', (file, oldPath) => {
        const normalizedOld = normalizeVaultPath(oldPath);
        const normalizedNew = normalizeVaultPath(file.path);
        const oldPrefix = normalizedOld === '/' ? '' : `${normalizedOld}/`;
        let changed = false;

        // Update per-note overrides.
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

        // Update folder rules.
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
        this.updateStatusBar();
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
          this.updateStatusBar();
        }
      }),
    );

    // Refresh editors when frontmatter or inline tags change.
    this.registerEvent(
      this.app.metadataCache.on('changed', (file) => {
        if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'md') return;
        if (this.settings.disabledTags.length === 0) return;
        this.refreshEditorsForFile(file);
        if (this.app.workspace.getActiveFile()?.path === file.path) {
          this.updateStatusBar();
        }
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      if (!this.isLoaded) return;
      void this.removeStalePaths().catch((error) => {
        console.error(`[Math Preview Control] ${this.t('consoleRemoveStale')}`, error);
      });
      this.updateStatusBar();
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
      this.updateStatusBar();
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
      return { disabled: false, source: 'default', detail: null };
    }

    const noteRule = this.settings.noteOverrides[file.path];
    if (isRuleValue(noteRule)) {
      return { disabled: noteRule === 'disabled', source: 'note', detail: file.path };
    }

    const ancestors = getAncestorFolderPaths(file.path);
    for (const folderPath of ancestors) {
      const folderRule = this.settings.folderRules[folderPath];
      if (isRuleValue(folderRule)) {
        return { disabled: folderRule === 'disabled', source: 'folder', detail: folderPath };
      }
    }

    const matchedTag = this.findMatchingDisabledTag(file);
    if (matchedTag) {
      return { disabled: true, source: 'tag', detail: `#${matchedTag}` };
    }

    return {
      disabled: this.settings.defaultDisabled,
      source: 'default',
      detail: null,
    };
  }

  isMathPreviewDisabled(file) {
    return this.resolveMathState(file).disabled;
  }

  createNoMathExtension() {
    const codeMirror = window.CodeMirror;
    if (!codeMirror || typeof codeMirror.getMode !== 'function') {
      throw new Error('window.CodeMirror.getMode is unavailable');
    }

    // HyperMD's math option is an internal Obsidian integration, not a stable public API.
    const hyperMode = codeMirror.getMode({}, {
      name: 'hypermd',
      math: false,
    });

    if (!hyperMode || typeof hyperMode.token !== 'function') {
      throw new Error('The HyperMD mode could not be created');
    }

    return StreamLanguage.define(hyperMode);
  }

  registerPerEditorExtension(noMathExtension) {
    const mathCompartment = new Compartment();
    const plugin = this;

    const controllerExtension = ViewPlugin.fromClass(
      class MathPreviewController {
        constructor(view) {
          this.view = view;
          this.destroyed = false;
          this.applied = false;
          this.refreshQueued = false;
          this.tableSyncQueued = false;
          this.isMutatingTables = false;
          this.observer = null;
          plugin.controllers.add(this);
          this.scheduleRefresh();
        }

        update(update) {
          const oldFile = getEditorFile(update.startState);
          const newFile = getEditorFile(update.state);
          const oldLivePreview = isLivePreview(update.startState);
          const newLivePreview = isLivePreview(update.state);

          if (oldFile?.path !== newFile?.path || oldLivePreview !== newLivePreview) {
            this.scheduleRefresh();
          } else if (
            this.applied &&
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
            // Re-trigger Live Preview widget decoration plugins even when the editor is unfocused
            // without scrolling the viewport to the cursor.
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
              const shouldDisable = Boolean(
                file &&
                  isInLivePreview(this.view) &&
                  plugin.isMathPreviewDisabled(file),
              );

              const stateChanged = shouldDisable !== this.applied;
              const isRootEditor = !isNestedTableCellEditor(this.view);
              const scrollAnchor = stateChanged && isRootEditor ? this.captureScrollAnchor() : null;

              if (stateChanged) {
                if (!shouldDisable && isRootEditor) {
                  this.disconnectObserver();
                  this.restoreTableWidgets();
                }

                this.applied = shouldDisable;
                this.view.dispatch({
                  effects: mathCompartment.reconfigure(
                    shouldDisable ? Prec.high(noMathExtension) : [],
                  ),
                  scrollIntoView: false,
                });

                this.forceLivePreviewRepaint(scrollAnchor);
                if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
                  window.requestAnimationFrame(() => {
                    if (this.destroyed) return;
                    if (!this.applied) {
                      this.forceLivePreviewRepaint(scrollAnchor);
                    } else if (scrollAnchor) {
                      this.syncTableWidgets();
                      this.restoreScrollAnchor(scrollAnchor);
                    }
                    if (scrollAnchor) {
                      window.requestAnimationFrame(() => {
                        this.restoreScrollAnchor(scrollAnchor);
                      });
                    }
                  });
                }
              }

              if (isRootEditor) {
                if (this.applied) {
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
            if (this.destroyed || !this.applied || this.isMutatingTables) return;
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
          if (this.destroyed || !this.applied || this.tableSyncQueued) return;
          this.tableSyncQueued = true;

          const run = () => {
            this.tableSyncQueued = false;
            if (this.destroyed || !this.applied) return;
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
                  // Do not interfere while a cell has an active nested CodeMirror editor.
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
    const nextState = resolved.disabled ? 'enabled' : 'disabled';
    const hadPrevious = Object.prototype.hasOwnProperty.call(this.settings.noteOverrides, file.path);
    const previousValue = this.settings.noteOverrides[file.path];

    this.settings.noteOverrides[file.path] = nextState;

    try {
      await this.persistData();
      this.refreshEditorsForFile(file);
      this.updateStatusBar();
      new Notice(
        this.t(nextState === 'enabled' ? 'noticeEnabled' : 'noticeDisabled', {
          name: file.basename,
        }),
      );
    } catch (error) {
      if (hadPrevious) this.settings.noteOverrides[file.path] = previousValue;
      else delete this.settings.noteOverrides[file.path];
      this.refreshEditorsForFile(file);
      this.updateStatusBar();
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
      this.updateStatusBar();
      new Notice(this.t('noticeResetNote', { name: file.basename }));
    } catch (error) {
      this.settings.noteOverrides[file.path] = previous;
      this.refreshEditorsForFile(file);
      this.updateStatusBar();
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
    } else if (isRuleValue(ruleValue)) {
      this.settings.folderRules[normalized] = ruleValue;
    } else {
      return;
    }

    try {
      await this.persistData();
      this.refreshAllEditors();
      this.updateStatusBar();

      if (ruleValue === null) {
        new Notice(
          this.t(
            clearedChildren > 0 ? 'noticeFolderClearedOverwrite' : 'noticeFolderCleared',
            { path: normalized, count: clearedChildren },
          ),
        );
      } else {
        const key =
          ruleValue === 'disabled'
            ? clearedChildren > 0
              ? 'noticeFolderDisabledOverwrite'
              : 'noticeFolderDisabled'
            : clearedChildren > 0
              ? 'noticeFolderEnabledOverwrite'
              : 'noticeFolderEnabled';
        new Notice(this.t(key, { path: normalized, count: clearedChildren }));
      }
    } catch (error) {
      this.settings.folderRules = previousFolders;
      this.settings.noteOverrides = previousOverrides;
      this.refreshAllEditors();
      this.updateStatusBar();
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
      this.updateStatusBar();
      new Notice(this.t('noticeOverridesCleared', { count }));
    } catch (error) {
      this.settings.noteOverrides = previous;
      this.refreshAllEditors();
      this.updateStatusBar();
      console.error(`[Math Preview Control] ${this.t('consoleSettings')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeSaveError')}`);
    }
  }

  async applyToAllNotes(disablePreview) {
    const previousDefault = this.settings.defaultDisabled;
    const previousOverrides = { ...this.settings.noteOverrides };
    const clearedCount = Object.keys(previousOverrides).length;

    this.settings.defaultDisabled = Boolean(disablePreview);
    this.settings.noteOverrides = {};

    try {
      await this.persistData();
    } catch (error) {
      this.settings.defaultDisabled = previousDefault;
      this.settings.noteOverrides = previousOverrides;
      this.refreshAllEditors();
      this.updateStatusBar();
      throw error;
    }

    this.refreshAllEditors();
    this.updateStatusBar();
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
  getAncestorFolderPaths,
  isDescendantPath,
  parseTagList,
};
