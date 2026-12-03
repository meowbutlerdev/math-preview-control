const {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  Menu,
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
const POPOVER_MODES = new Set(['hover-and-cursor', 'hover', 'cursor', 'off']);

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
  readFrontmatterProperty: false,
  disabledTags: [],
  tagMode: 'disabled',
  folderRules: {},
  noteOverrides: {},
};

const STRINGS = {
  en: {
    tabGeneral: 'General',
    tabSmart: 'Smart Guard',
    tabRules: 'Rules & Overrides',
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
    smartHeading: 'Smart Math Guard & Hover Preview',
    smartDesc: 'Prevent accidental dollar signs from breaking lines or tables when Math Preview is On, and inspect raw LaTeX expressions in a temporary popover when Math Preview is Off.',
    guardSingleLineName: 'Prevent single-$ multiline bleed',
    guardSingleLineDesc: 'Require inline $...$ expressions to close on the same line so unclosed dollars (such as %1$@) never merge adjacent list items or break Markdown tables.',
    smartPatternName: 'Ignore non-math $ patterns',
    smartPatternDesc: 'Automatically skip common non-math patterns such as currency ($19/mo, $10 ~ $20, US$100, HK$50, S$20), format specifiers (%1$@, %2$u), shell/script variables ($HOME, ${VAR}, $env:PATH), and regex capture groups ($1, $2).',
    customIgnorePatternsName: 'Custom non-math $ prefixes',
    customIgnorePatternsDesc: 'Add $ tokens or prefixes (e.g. $emit, $props, $state, $.) to skip in Smart Math Guard and table cells. Applied when “Ignore non-math $ patterns” is enabled.',
    customIgnorePatternsPlaceholder: 'e.g. $emit, $props, $.',
    customIgnorePatternsEmpty: 'No custom prefixes configured.',
    customIgnorePatternRequired: 'Enter a valid $ prefix first (e.g. $emit or $.).',
    hoverPreviewName: 'Temporary math preview popover',
    hoverPreviewDesc: 'Show a floating rendered preview when hovering over or placing the cursor inside a valid LaTeX expression while Math Preview is disabled.',
    popoverHoverAndCursor: 'Hover & cursor (default)',
    popoverHoverOnly: 'Mouse hover only',
    popoverCursorOnly: 'Cursor position only',
    popoverOff: 'Off',
    modeEnabled: 'On (default rendering)',
    modeDisabled: 'Off (disable all)',
    modeTablesOnly: 'Tables only (disable in tables)',
    modeInlineOnly: 'Inline only (disable $, keep $$ blocks)',
    modeShortEnabled: 'On',
    modeShortDisabled: 'Off',
    modeShortTablesOnly: 'Tables Off',
    modeShortInlineOnly: 'Inline Off',
    rulesHeading: 'Automatic rules (frontmatter, folders & tags)',
    rulesDesc: 'Priority order: Per-note override → Frontmatter (optional) → Deepest folder rule → Tag rule → Vault default. You can also right-click any note or folder in the File Explorer.',
    readFrontmatterName: 'Read frontmatter property (math-preview)',
    readFrontmatterDesc: 'Optional read-only rule. When enabled, notes with a math-preview property (on, off, tables-only, or inline-only) use that mode unless overridden per note. The plugin never writes to frontmatter.',
    disabledTagsName: 'Apply mode for tags',
    disabledTagsDesc: 'Add tags (with or without #; comma-separated input supported). Notes with any matching tag or nested subtag use the tag mode below.',
    disabledTagsPlaceholder: 'e.g. no-math, i18n',
    disabledTagsEmpty: 'No tags configured.',
    tagRequired: 'Enter a valid tag first.',
    tagModeName: 'Tag rule mode',
    tagModeDesc: 'Live Preview math mode applied to notes matching the tags above.',
    addFolderRuleName: 'Add folder rule',
    addFolderRuleDesc: 'Enter a vault folder path (or right-click a folder in the File Explorer). Deepest matching folder rule wins.',
    addFolderRulePlaceholder: 'e.g. Dev/Localization',
    addButton: 'Add',
    removeButton: 'Remove',
    removeChipLabel: 'Remove {item}',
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
    overridesEmpty: 'No per-note overrides saved.',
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
    commandSetEnabled: 'Set Current Note to On (Default Math Rendering)',
    commandSetDisabled: 'Set Current Note to Off (Disable All Math Preview)',
    commandSetTablesOnly: 'Set Current Note to Tables-Only Mode (Disable Math in Tables)',
    commandSetInlineOnly: 'Set Current Note to Inline-Only Mode (Keep $$ Blocks)',
    commandResetOverride: 'Reset Math Preview Override for Current Note',
    commandEscapeSelection: 'Escape Non-Math $ in Selection',
    commandDisableAll: 'Disable Math Preview for All Notes in Vault',
    commandEnableAll: 'Enable Math Preview for All Notes in Vault',
    menuRootTitle: 'Math Preview',
    menuActiveSource: 'Active: {reason}',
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
    statusTooltip: 'Live Preview math: {mode} ({reason}). Click to toggle, right-click to choose mode.',
    reasonNote: 'this note override',
    reasonFrontmatter: 'frontmatter: {detail}',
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
    noticeEscapedDollars: 'Escaped {count} non-math $ character(s) in selection.',
    noticeNoDollarsToEscape: 'No unescaped non-math $ characters found in selection.',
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
    tabGeneral: '일반',
    tabSmart: '스마트 보호',
    tabRules: '규칙 및 예외',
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
    smartHeading: '스마트 수식 보호 및 임시 미리보기 팝오버',
    smartDesc: '수식을 켠 상태에서 의도치 않은 $ 기호로 줄이나 표가 깨지는 것을 막아 주고, 수식을 꺼 둔 상태에서도 실제 LaTeX 식을 팝오버로 잠깐 확인할 수 있습니다.',
    guardSingleLineName: '단일 $ 줄바꿈 침범 방지',
    guardSingleLineDesc: '인라인 $...$ 수식이 같은 줄에서 닫힐 때만 렌더링해, %1$@ 등 닫히지 않은 $가 다음 목록·문단·표를 삼키는 현상을 차단합니다.',
    smartPatternName: '비수식 $ 패턴 자동 예외',
    smartPatternDesc: '통화($19/mo, $10 ~ $20, US$100, HK$50, S$20), 포맷 지정자(%1$@, %2$u), 셸·스크립트 변수($HOME, ${VAR}, $env:PATH), 정규식 캡처 그룹($1, $2) 같은 비수식 패턴을 자동으로 건너뜁니다.',
    customIgnorePatternsName: '사용자 정의 비수식 $ 접두어',
    customIgnorePatternsDesc: '스마트 수식 보호 및 표 셀에서 건너뛸 $ 키워드나 접두어를 추가합니다(예: $emit, $props, $state, $.). “비수식 $ 패턴 자동 예외”가 켜져 있을 때 적용됩니다.',
    customIgnorePatternsPlaceholder: '예: $emit, $props, $.',
    customIgnorePatternsEmpty: '등록된 사용자 정의 접두어가 없습니다.',
    customIgnorePatternRequired: '유효한 $ 접두어를 먼저 입력하세요(예: $emit 또는 $.).',
    hoverPreviewName: '호버/커서 임시 미리보기 팝오버',
    hoverPreviewDesc: '수식 미리보기가 꺼진 영역에서 실제 LaTeX 식에 마우스를 올리거나 커서를 두면 작은 팝오버로 렌더링 결과를 보여 줍니다.',
    popoverHoverAndCursor: '호버 및 커서 위치 (기본값)',
    popoverHoverOnly: '마우스 호버만',
    popoverCursorOnly: '커서 위치만',
    popoverOff: '끔',
    modeEnabled: '켜기 (기본 렌더링)',
    modeDisabled: '전체 끄기',
    modeTablesOnly: '표 내부만 끄기',
    modeInlineOnly: '인라인($)만 끄기 (블록 $$ 유지)',
    modeShortEnabled: '켬',
    modeShortDisabled: '끔',
    modeShortTablesOnly: '표 끔',
    modeShortInlineOnly: '인라인 끔',
    rulesHeading: '자동 규칙 (Frontmatter, 폴더 및 태그)',
    rulesDesc: '우선순위: 노트별 설정 → Frontmatter(선택) → 가장 가까운 폴더 규칙 → 태그 규칙 → 보관함 기본값. 파일 탐색기에서 노트나 폴더를 우클릭해서도 바로 설정할 수 있습니다.',
    readFrontmatterName: 'Frontmatter 속성 읽기 (math-preview)',
    readFrontmatterDesc: '선택적 읽기 전용 규칙입니다. 켜면 노트의 math-preview 속성(on, off, tables-only, inline-only)을 읽어 적용하며, 노트 개별 설정이 있으면 그 설정이 우선합니다. 플러그인은 frontmatter를 자동으로 수정하지 않습니다.',
    disabledTagsName: '규칙을 적용할 태그',
    disabledTagsDesc: '태그를 추가하세요(# 생략 가능, 쉼표로 여러 개 동시 입력 가능). 해당 태그나 하위 태그가 포함된 노트에 아래 모드가 자동 적용됩니다.',
    disabledTagsPlaceholder: '예: no-math, i18n',
    disabledTagsEmpty: '등록된 태그가 없습니다.',
    tagRequired: '유효한 태그를 먼저 입력하세요.',
    tagModeName: '태그 규칙 적용 모드',
    tagModeDesc: '위 태그가 포함된 노트에 적용할 실시간 미리보기 수식 모드입니다.',
    addFolderRuleName: '폴더 규칙 추가',
    addFolderRuleDesc: '보관함 폴더 경로를 입력하거나 파일 탐색기에서 폴더를 우클릭해 설정하세요. 가장 깊은 하위 폴더 규칙이 우선 적용됩니다.',
    addFolderRulePlaceholder: '예: Dev/Localization',
    addButton: '추가',
    removeButton: '삭제',
    removeChipLabel: '{item} 삭제',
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
    overridesEmpty: '저장된 노트별 예외 설정이 없습니다.',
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
    commandSetEnabled: '현재 노트를 켜기(기본 렌더링) 모드로 설정',
    commandSetDisabled: '현재 노트를 전체 끄기 모드로 설정',
    commandSetTablesOnly: '현재 노트를 표 내부만 끄기 모드로 설정',
    commandSetInlineOnly: '현재 노트를 인라인($)만 끄기(블록 $$ 유지) 모드로 설정',
    commandResetOverride: '현재 노트의 수식 미리보기 예외 초기화',
    commandEscapeSelection: '선택 영역의 비수식 $ 안전 이스케이프',
    commandDisableAll: '보관함의 모든 노트에서 수식 미리보기 끄기',
    commandEnableAll: '보관함의 모든 노트에서 수식 미리보기 켜기',
    menuRootTitle: '수식 미리보기',
    menuActiveSource: '적용 중: {reason}',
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
    statusTooltip: '실시간 미리보기 수식: {mode} ({reason}). 클릭해 전환, 우클릭해 모드를 선택합니다.',
    reasonNote: '노트 개별 설정',
    reasonFrontmatter: 'frontmatter 속성: {detail}',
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
    noticeEscapedDollars: '선택 영역에서 비수식 $ {count}개를 안전하게 이스케이프했습니다.',
    noticeNoDollarsToEscape: '선택 영역에 이스케이프할 비수식 $가 없습니다.',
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

// --- Smart pattern detection & inline/block math scanning ---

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

function isFormatSpecifierDollar(text, dollarIndex) {
  // Matches POSIX / Swift / printf positional specifiers like %1$@, %2$u, %1$lld, %1$.2f
  const prefix = text.slice(Math.max(0, dollarIndex - 12), dollarIndex);
  return /%\d+$/.test(prefix);
}

function isShellVariableDollar(text, dollarIndex) {
  const rest = text.slice(dollarIndex);
  // ${VAR}, ${app.name}, or $(cmd)
  if (/^\$\{[A-Za-z_][A-Za-z0-9_.-]*\}/.test(rest)) return true;
  if (/^\$\(/.test(rest)) return true;
  // PowerShell scoped variables: $env:PATH, $global:var
  if (/^\$[A-Za-z_][A-Za-z0-9_]*:[A-Za-z0-9_]+/.test(rest)) return true;
  // PHP object property access: $this->prop, $user->name
  if (/^\$[a-z][A-Za-z0-9_]*->[A-Za-z_]/.test(rest)) return true;
  // Shell path variables: $home/bin, $dir/file.txt
  if (/^\$[a-z][A-Za-z0-9_]{1,}\/[A-Za-z0-9_.-]+/.test(rest)) return true;
  // $HOME, $API_KEY, $_TEMP, $_var (2+ uppercase or leading underscore followed by delimiter/end)
  if (/^\$(?:[A-Z][A-Z0-9_]{1,}|_[A-Za-z0-9_]+)(?=$|[\s/\\.,:;!?)'"\]}>])/.test(rest)) {
    return true;
  }
  // Regex capture groups followed by non-math delimiter/end: ($1), '$1', $1, $1/foo, $1.
  if (/^\$\d{1,2}(?=$|[/\\,;!?)'"\]}>]|\.(?=$|\s))/.test(rest)) {
    return true;
  }
  return false;
}

function isPrefixedCurrencyDollar(text, dollarIndex) {
  if (dollarIndex <= 0) return false;
  const prefix = text.slice(Math.max(0, dollarIndex - 3), dollarIndex);
  // 2-letter currency prefixes: US$, CA$, AU$, NZ$, HK$, NT$, TW$, SG$, MX$
  if (/(?:^|[^A-Za-z])(?:US|CA|AU|NZ|HK|NT|TW|SG|MX)$/.test(prefix)) {
    return true;
  }
  // 1-letter currency prefixes (require following digit to avoid math variables like $A$ or $S$): S$30, R$50, C$20, A$15
  if (
    /\d/.test(text[dollarIndex + 1] || '') &&
    /(?:^|[^A-Za-z0-9_])(?:S|R|C|A|B|Z)$/.test(prefix)
  ) {
    return true;
  }
  return false;
}

function isCustomIgnoredDollar(text, dollarIndex, customPatterns) {
  if (!Array.isArray(customPatterns) || customPatterns.length === 0) return false;
  for (const token of customPatterns) {
    if (typeof token !== 'string' || token.length < 2 || token[0] !== '$') continue;
    if (!text.startsWith(token, dollarIndex)) continue;
    if (/[A-Za-z0-9_]$/.test(token)) {
      const nextChar = text[dollarIndex + token.length] || '';
      if (/[A-Za-z0-9_]/.test(nextChar)) continue;
    }
    return true;
  }
  return false;
}

function isCurrencyAmountStart(text, dollarIndex) {
  if (isPrefixedCurrencyDollar(text, dollarIndex)) return true;
  const rest = text.slice(dollarIndex);
  // Comma-formatted currency: $1,200.50
  if (/^\$\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?(?=$|[\s/.,:;!?)'"\]}>])/.test(rest)) {
    return true;
  }
  // Unit-suffixed currency: $19/mo, $190/yr, $10k, $5M, $20 USD
  if (/^\$\d+(?:\.\d{1,2})?(?:\/(?:mo|yr|wk|day|hr|month|year|week|hour)|[kKmMbB]\b|\s*(?:USD|KRW|EUR|GBP|JPY|CAD|AUD)\b)/.test(rest)) {
    return true;
  }
  // Exact 2-decimal price not followed by math operators: $19.99
  if (/^\$\d+\.\d{2}(?=$|[\s/,:;!?)'"\]}>]|\.(?=$|\s))(?!\s*[+\-*/=<>^_\\])/.test(rest)) {
    return true;
  }
  // Currency range start: $5 ~ $10, $10 - $20, $5 to $10
  if (/^\$\d+(?:,\d{3})*(?:\.\d{1,2})?\s*(?:~|-|–|—|to)\s*\$\d+/i.test(rest)) {
    return true;
  }
  // Currency range end (second amount in a range like $5 ~ $10)
  const prefix = text.slice(Math.max(0, dollarIndex - 28), dollarIndex);
  if (
    /\$\d+(?:,\d{3})*(?:\.\d{1,2})?\s*(?:~|-|–|—|to)\s*$/i.test(prefix) &&
    /^\$\d+(?:,\d{3})*(?:\.\d{1,2})?(?=$|[\s/.,:;!?)'"\]}>])/.test(rest)
  ) {
    return true;
  }
  return false;
}

function isLikelyNonMathContent(tex) {
  if (typeof tex !== 'string') return true;
  const trimmed = tex.trim();
  if (!trimmed) return true;
  // Contains positional format specifier tail like @' into %2
  if (/^[@a-zA-Z0-9._-]+['"]?\s+/.test(trimmed) && /%\d+$/.test(trimmed)) return true;
  // Looks like currency prose span: "19/mo or " or "10 to " or "10 ~ "
  if (/^\d+(?:[.,]\d+)?(?:\s*(?:\/(?:mo|yr|month|year)|to|or|and|~|-|–|—)\s*)/i.test(trimmed)) {
    if (!/[\\^_{}=<>]/.test(trimmed)) return true;
  }
  return false;
}

function findInlineMathInLine(lineText, lineFrom, useSmartFilter = true, customPatterns = []) {
  if (typeof lineText !== 'string' || !lineText.includes('$')) return [];
  const matches = [];
  let i = 0;

  while (i < lineText.length) {
    const ch = lineText[i];

    // Skip inline code spans (`...`).
    if (ch === '`' && !isEscaped(lineText, i)) {
      let ticks = 1;
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') ticks += 1;
      const closeIndex = lineText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        i = closeIndex + ticks;
        continue;
      }
    }

    if (ch === '$' && !isEscaped(lineText, i)) {
      if (lineText[i + 1] === '$') {
        i += 2;
        continue;
      }

      if (
        useSmartFilter &&
        (isFormatSpecifierDollar(lineText, i) ||
          isShellVariableDollar(lineText, i) ||
          isCurrencyAmountStart(lineText, i) ||
          isCustomIgnoredDollar(lineText, i, customPatterns))
      ) {
        i += 1;
        continue;
      }

      const nextChar = lineText[i + 1];
      if (nextChar && !/\s/.test(nextChar)) {
        let j = i + 1;
        let foundClose = -1;
        while (j < lineText.length) {
          if (
            lineText[j] === '$' &&
            !isEscaped(lineText, j) &&
            lineText[j - 1] &&
            !/\s/.test(lineText[j - 1]) &&
            !(lineText[j + 1] && /\d/.test(lineText[j + 1])) &&
            !(useSmartFilter && isFormatSpecifierDollar(lineText, j)) &&
            !(useSmartFilter && isPrefixedCurrencyDollar(lineText, j)) &&
            !(useSmartFilter && isCustomIgnoredDollar(lineText, j, customPatterns))
          ) {
            foundClose = j;
            break;
          }
          j += 1;
        }
        if (foundClose !== -1 && foundClose > i + 1) {
          const tex = lineText.slice(i + 1, foundClose);
          if (!useSmartFilter || !isLikelyNonMathContent(tex)) {
            matches.push({
              from: lineFrom + i,
              to: lineFrom + foundClose + 1,
              tex,
              display: false,
            });
          }
          i = foundClose + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return matches;
}

function stripBlockquotePrefix(text) {
  if (typeof text !== 'string') return { prefix: '', content: '', quoteDepth: 0 };
  const match = text.match(/^(\s*(?:>\s*)+)(.*)$/);
  if (!match) return { prefix: '', content: text, quoteDepth: 0 };
  const prefix = match[1];
  const quoteDepth = (prefix.match(/>/g) || []).length;
  return { prefix, content: match[2], quoteDepth };
}

function findDisplayMathBlocks(doc) {
  const blocks = [];
  const totalLines = doc.lines;
  let lineNo = 1;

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
    const { prefix, content, quoteDepth } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();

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

    // Single-line display math block: $$...$$ (including inside callouts/blockquotes)
    const singleLineMatch = content.match(/^\s*\$\$(.+?)\$\$\s*$/);
    if (singleLineMatch && singleLineMatch[1].trim().length > 0) {
      blocks.push({
        from: quoteDepth > 0 ? line.from + prefix.length : line.from,
        to: line.to,
        tex: singleLineMatch[1].trim(),
        display: true,
        inBlockquote: quoteDepth > 0,
        isMultiline: false,
      });
      lineNo += 1;
      continue;
    }

    // Multi-line display math block: opening $$ on its own line (including inside callouts/blockquotes).
    if (/^\s*\$\$\s*$/.test(content)) {
      let endLineNo = -1;
      const bodyLines = [];
      for (let j = lineNo + 1; j <= totalLines; j += 1) {
        const nextLine = doc.line(j);
        if (quoteDepth > 0) {
          const nextQuote = stripBlockquotePrefix(nextLine.text);
          if (nextQuote.quoteDepth < quoteDepth) {
            break;
          }
          if (/^\s*\$\$\s*$/.test(nextQuote.content)) {
            endLineNo = j;
            break;
          }
          bodyLines.push(nextQuote.content);
        } else {
          if (/^\s*\$\$\s*$/.test(nextLine.text)) {
            endLineNo = j;
            break;
          }
          bodyLines.push(nextLine.text);
        }
      }

      if (endLineNo !== -1) {
        const tex = bodyLines.join('\n').trim();
        if (tex.length > 0) {
          blocks.push({
            from: quoteDepth > 0 ? line.from + prefix.length : line.from,
            to: doc.line(endLineNo).to,
            tex,
            display: true,
            inBlockquote: quoteDepth > 0,
            isMultiline: true,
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

function findTableLineNumbers(doc) {
  const tableLines = new Set();
  const totalLines = doc.lines;
  let lineNo = 1;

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
    const trimmed = doc.line(lineNo).text.trim();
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

    if (
      !inFence &&
      lineNo > 1 &&
      isTableDelimiterLine(trimmed) &&
      isTableCandidateLine(doc.line(lineNo - 1).text)
    ) {
      tableLines.add(lineNo - 1);
      tableLines.add(lineNo);
      let nextLine = lineNo + 1;
      while (nextLine <= totalLines && isTableCandidateLine(doc.line(nextLine).text)) {
        tableLines.add(nextLine);
        nextLine += 1;
      }
      lineNo = nextLine;
      continue;
    }

    lineNo += 1;
  }

  return tableLines;
}

function findNonTableInlineMath(doc, blockRanges, useSmartFilter, customPatterns = []) {
  const tableLines = findTableLineNumbers(doc);
  const matches = [];
  const totalLines = doc.lines;
  let lineNo = 1;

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
    const trimmed = line.text.trim();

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

    if (!inFence && !tableLines.has(lineNo)) {
      const insideBlock = blockRanges.some(
        (b) => line.from <= b.to && line.to >= b.from,
      );
      if (!insideBlock) {
        for (const m of findInlineMathInLine(line.text, line.from, useSmartFilter, customPatterns)) {
          matches.push(m);
        }
      }
    }

    lineNo += 1;
  }

  return matches;
}

function findMathAtPosition(doc, pos, options = {}) {
  if (typeof pos !== 'number' || pos < 0 || pos > doc.length) return null;
  const {
    allowBlock = true,
    allowInline = true,
    useSmartFilter = true,
    customPatterns = [],
  } = options;

  if (allowBlock) {
    const blocks = findDisplayMathBlocks(doc);
    for (const block of blocks) {
      if (pos >= block.from && pos <= block.to) {
        return block;
      }
    }
  }

  if (allowInline) {
    const line = doc.lineAt(pos);
    const inlineMatches = findInlineMathInLine(line.text, line.from, useSmartFilter, customPatterns);
    for (const item of inlineMatches) {
      if (pos >= item.from && pos <= item.to) {
        return item;
      }
    }
  }

  return null;
}

function buildTextLineDoc(fullText) {
  const lineList = [];
  let offset = 0;
  let number = 1;

  while (offset <= fullText.length) {
    const nlIndex = fullText.indexOf('\n', offset);
    if (nlIndex === -1) {
      const raw = fullText.slice(offset);
      const text = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      lineList.push({ number, from: offset, to: offset + text.length, text });
      break;
    }
    const hasCr = nlIndex > offset && fullText[nlIndex - 1] === '\r';
    const lineEnd = hasCr ? nlIndex - 1 : nlIndex;
    lineList.push({
      number,
      from: offset,
      to: lineEnd,
      text: fullText.slice(offset, lineEnd),
    });
    offset = nlIndex + 1;
    number += 1;
  }

  return {
    length: fullText.length,
    lines: lineList.length,
    line(n) {
      return lineList[n - 1];
    },
  };
}

function findProtectedInlineRangesInLine(lineText, lineFrom, customPatterns = []) {
  const ranges = [];
  let i = 0;

  // 1. Protect inline code spans (`...`).
  while (i < lineText.length) {
    if (lineText[i] === '`' && !isEscaped(lineText, i)) {
      let ticks = 1;
      while (i + ticks < lineText.length && lineText[i + ticks] === '`') ticks += 1;
      const closeIndex = lineText.indexOf('`'.repeat(ticks), i + ticks);
      if (closeIndex !== -1) {
        ranges.push({ from: lineFrom + i, to: lineFrom + closeIndex + ticks });
        i = closeIndex + ticks;
        continue;
      }
    }
    i += 1;
  }

  // 2. Protect inline $$...$$ spans (e.g. inside table cells or paragraphs).
  i = 0;
  while (i < lineText.length - 1) {
    const globalPos = lineFrom + i;
    if (ranges.some((r) => globalPos >= r.from && globalPos < r.to)) {
      i += 1;
      continue;
    }
    if (lineText[i] === '$' && lineText[i + 1] === '$' && !isEscaped(lineText, i)) {
      let j = i + 2;
      let foundClose = -1;
      while (j < lineText.length - 1) {
        if (lineText[j] === '$' && lineText[j + 1] === '$' && !isEscaped(lineText, j)) {
          foundClose = j;
          break;
        }
        j += 1;
      }
      if (foundClose !== -1 && lineText.slice(i + 2, foundClose).trim().length > 0) {
        ranges.push({ from: lineFrom + i, to: lineFrom + foundClose + 2 });
        i = foundClose + 2;
        continue;
      }
      i += 2;
      continue;
    }
    i += 1;
  }

  // 3. Protect valid inline $...$ math expressions.
  for (const m of findInlineMathInLine(lineText, lineFrom, true, customPatterns)) {
    ranges.push({ from: m.from, to: m.to });
  }

  return ranges;
}

function escapeNonMathDollarsInSelection(fullText, selFrom, selTo, customPatterns = []) {
  if (typeof fullText !== 'string') return { text: '', count: 0 };
  const start = Math.max(0, Math.min(selFrom, fullText.length));
  const end = Math.max(start, Math.min(selTo, fullText.length));
  const selected = fullText.slice(start, end);
  if (start >= end || !selected.includes('$')) {
    return { text: selected, count: 0 };
  }

  const doc = buildTextLineDoc(fullText);
  const displayBlocks = findDisplayMathBlocks(doc);
  const positionsToEscape = [];

  let frontmatterEndLine = 0;
  if (doc.lines >= 2 && doc.line(1).text.trim() === '---') {
    for (let j = 2; j <= doc.lines; j += 1) {
      if (doc.line(j).text.trim() === '---') {
        frontmatterEndLine = j;
        break;
      }
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let lineNo = 1; lineNo <= doc.lines; lineNo += 1) {
    const line = doc.line(lineNo);
    if (lineNo <= frontmatterEndLine) continue;

    const { content } = stripBlockquotePrefix(line.text);
    const trimmed = content.trim();
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
        continue;
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && trimmed === marker) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
        continue;
      }
    }

    if (inFence) continue;
    if (line.to <= start) continue;
    if (line.from >= end) break;
    if (!line.text.includes('$')) continue;

    const protectedRanges = findProtectedInlineRangesInLine(line.text, line.from, customPatterns);
    for (const block of displayBlocks) {
      if (block.from <= line.to && block.to >= line.from) {
        protectedRanges.push({ from: block.from, to: block.to });
      }
    }

    const scanStart = Math.max(0, start - line.from);
    const scanEnd = Math.min(line.text.length, end - line.from);

    for (let idx = scanStart; idx < scanEnd; idx += 1) {
      if (line.text[idx] !== '$') continue;
      if (isEscaped(line.text, idx)) continue;

      const globalPos = line.from + idx;
      const isProtected = protectedRanges.some(
        (r) => globalPos >= r.from && globalPos < r.to,
      );
      if (isProtected) continue;

      positionsToEscape.push(globalPos);
    }
  }

  if (positionsToEscape.length === 0) {
    return { text: selected, count: 0 };
  }

  let result = '';
  let cursor = start;
  for (const pos of positionsToEscape) {
    result += fullText.slice(cursor, pos) + '\\$';
    cursor = pos + 1;
  }
  result += fullText.slice(cursor, end);

  return { text: result, count: positionsToEscape.length };
}

function parseRawMathString(rawText) {
  if (typeof rawText !== 'string') return null;
  const trimmed = rawText.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
    const tex = trimmed.slice(2, -2).trim();
    if (!tex || isLikelyNonMathContent(tex)) return null;
    return { tex, display: true };
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2) {
    const tex = trimmed.slice(1, -1).trim();
    if (!tex || isLikelyNonMathContent(tex)) return null;
    return { tex, display: false };
  }
  return null;
}

// --- MathJax widgets for block & guarded inline rendering ---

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

class InlineMathWidget extends WidgetType {
  constructor(tex, pos) {
    super();
    this.tex = tex;
    this.pos = pos;
  }

  eq(other) {
    return other instanceof InlineMathWidget && other.tex === this.tex;
  }

  toDOM(view) {
    const container = document.createElement('span');
    container.className = 'mpc-inline-math math math-inline is-loaded';

    const renderIntoContainer = () => {
      try {
        if (typeof renderMath === 'function') {
          const rendered = renderMath(this.tex, false);
          container.textContent = '';
          container.appendChild(rendered);
          if (typeof finishRenderMath === 'function') {
            void finishRenderMath();
          }
          return true;
        }
      } catch (_error) {
        // Fall back to raw text if MathJax fails to render.
      }
      return false;
    };

    if (!renderIntoContainer()) {
      container.textContent = `$${this.tex}$`;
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

function createMathPreviewField(includeInline, useSmartFilter, customPatterns = []) {
  const build = (state) => {
    if (!isLivePreview(state)) return Decoration.none;
    const blocks = findDisplayMathBlocks(state.doc);
    const inlineMatches = includeInline
      ? findNonTableInlineMath(state.doc, blocks, useSmartFilter, customPatterns)
      : [];

    if (!blocks.length && !inlineMatches.length) return Decoration.none;

    const ranges = state.selection.ranges;
    const decorations = [];

    for (const block of blocks) {
      const cursorInside = ranges.some(
        (range) => range.from <= block.to && range.to >= block.from,
      );
      if (cursorInside) continue;

      const replaceSpec = {
        widget: new BlockMathWidget(block.tex, block.from),
      };
      if (!block.inBlockquote || block.isMultiline) {
        replaceSpec.block = true;
      }
      decorations.push(
        Decoration.replace(replaceSpec).range(block.from, block.to),
      );
    }

    for (const item of inlineMatches) {
      const cursorInside = ranges.some(
        (range) => range.from <= item.to && range.to >= item.from,
      );
      if (cursorInside) continue;

      decorations.push(
        Decoration.replace({
          widget: new InlineMathWidget(item.tex, item.from),
        }).range(item.from, item.to),
      );
    }

    return Decoration.set(decorations, true);
  };

  return StateField.define({
    create: build,
    update(decorations, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        isLivePreview(tr.startState) !== isLivePreview(tr.state)
      ) {
        return build(tr.state);
      }
      return decorations;
    },
    provide: (field) => EditorView.decorations.from(field),
  });
}

const blockMathPreviewField = createMathPreviewField(false, true);
const guardedMathPreviewFieldSmart = createMathPreviewField(true, true);
const guardedMathPreviewFieldBasic = createMathPreviewField(true, false);

// --- Floating temporary math preview popover ---

class MathPreviewPopover {
  constructor() {
    this.el = null;
    this.contentEl = null;
    this.currentKey = '';
  }

  ensureElement() {
    if (this.el && this.el.isConnected) return this.el;
    if (typeof document === 'undefined' || !document.body) return null;
    this.el = document.createElement('div');
    this.el.className = 'mpc-math-popover is-hidden';
    this.contentEl = document.createElement('div');
    this.contentEl.className = 'mpc-math-popover-content';
    this.el.appendChild(this.contentEl);
    document.body.appendChild(this.el);
    return this.el;
  }

  show(tex, display, anchorRect) {
    if (!tex || !anchorRect) {
      this.hide();
      return;
    }
    const el = this.ensureElement();
    if (!el || !this.contentEl) return;

    const key = `${display ? 'D' : 'I'}:${tex}`;
    if (this.currentKey !== key) {
      this.currentKey = key;
      this.contentEl.textContent = '';

      const renderInto = () => {
        try {
          if (typeof renderMath === 'function') {
            const rendered = renderMath(tex, Boolean(display));
            this.contentEl.textContent = '';
            this.contentEl.appendChild(rendered);
            if (typeof finishRenderMath === 'function') {
              void Promise.resolve(finishRenderMath()).then(() => {
                if (this.currentKey === key && el.isConnected && !el.classList.contains('is-hidden')) {
                  this.positionNear(anchorRect);
                }
              });
            }
            return true;
          }
        } catch (_error) {
          // Ignore MathJax rendering errors.
        }
        return false;
      };

      if (!renderInto()) {
        this.contentEl.textContent = display ? `$$${tex}$$` : `$${tex}$`;
        void ensureMathJaxLoaded().then(() => {
          if (this.currentKey === key && el.isConnected && !el.classList.contains('is-hidden')) {
            renderInto();
            this.positionNear(anchorRect);
          }
        });
      }
    }

    el.classList.remove('is-hidden');
    this.positionNear(anchorRect);
  }

  positionNear(rect) {
    if (!this.el || typeof window === 'undefined') return;
    const margin = 10;
    const popRect = this.el.getBoundingClientRect();
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;

    let left = rect.left;
    if (left + popRect.width > vw - margin) {
      left = Math.max(margin, vw - popRect.width - margin);
    }
    left = Math.max(margin, left);

    let top = rect.top - popRect.height - 8;
    if (top < margin) {
      top = rect.bottom + 8;
    }
    if (top + popRect.height > vh - margin) {
      top = Math.max(margin, vh - popRect.height - margin);
    }

    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  hide() {
    this.currentKey = '';
    if (this.el) {
      this.el.classList.add('is-hidden');
    }
  }

  destroy() {
    this.currentKey = '';
    if (this.el) {
      this.el.remove();
      this.el = null;
      this.contentEl = null;
    }
  }
}

// --- Markdown table & inline math helpers for Live Preview table widgets ---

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

function isStreamTableLine(lineText) {
  if (typeof lineText !== 'string') return false;
  const trimmed = lineText.trim();
  if (!trimmed) return false;
  if (/^(`{3,}|~{3,})/.test(trimmed)) return false;
  if (isTableDelimiterLine(trimmed)) return true;
  if (trimmed.startsWith('|') && trimmed.indexOf('|', 1) !== -1) return true;
  return false;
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

function extractMathSpanDetailsFromCell(cellText, customPatterns = []) {
  if (typeof cellText !== 'string' || !cellText.includes('$')) return [];

  const spans = [];
  let i = 0;

  while (i < cellText.length) {
    const ch = cellText[i];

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
          const raw = cellText.slice(i, foundClose + 2);
          spans.push({ raw, tex: cellText.slice(i + 2, foundClose), display: true, isFalsePositive: false });
          i = foundClose + 2;
          continue;
        }
        i += 2;
        continue;
      }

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
          const raw = cellText.slice(i, foundClose + 1);
          const tex = cellText.slice(i + 1, foundClose);
          const isFalsePositive =
            isFormatSpecifierDollar(cellText, i) ||
            isFormatSpecifierDollar(cellText, foundClose) ||
            isPrefixedCurrencyDollar(cellText, i) ||
            isPrefixedCurrencyDollar(cellText, foundClose) ||
            isShellVariableDollar(cellText, i) ||
            isCurrencyAmountStart(cellText, i) ||
            isCustomIgnoredDollar(cellText, i, customPatterns) ||
            isCustomIgnoredDollar(cellText, foundClose, customPatterns) ||
            isLikelyNonMathContent(tex);
          spans.push({ raw, tex, display: false, isFalsePositive });
          i = foundClose + 1;
          continue;
        }
      }
    }

    i += 1;
  }

  return spans;
}

function extractMathSpansFromCell(cellText, customPatterns = []) {
  return extractMathSpanDetailsFromCell(cellText, customPatterns).map((item) => item.raw);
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
    this.activeTab = 'general';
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

    // Custom non-math $ prefixes card (input + chip list inside one card).
    const customCard = containerEl.createDiv({ cls: 'mpc-card-group' });
    let pendingPrefixInput = '';
    const addCustomPrefixes = async () => {
      const parsed = parseCustomIgnorePatterns(pendingPrefixInput);
      if (parsed.length === 0) {
        new Notice(this.plugin.t('customIgnorePatternRequired'));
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

    new Setting(customCard)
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

    this.renderChipList(
      customCard,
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
  }

  renderRulesTab(containerEl) {
    // Automatic rules section.
    new Setting(containerEl)
      .setName(this.plugin.t('rulesHeading'))
      .setDesc(this.plugin.t('rulesDesc'))
      .setHeading();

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

    // Tag rules card (input + chip list + tag mode inside one card).
    const tagCard = containerEl.createDiv({ cls: 'mpc-card-group' });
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

    new Setting(tagCard)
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

    this.renderChipList(
      tagCard,
      this.plugin.settings.disabledTags,
      (tag) => `#${tag}`,
      'disabledTagsEmpty',
      async (target) => {
        const previous = this.plugin.settings.disabledTags;
        this.plugin.settings.disabledTags = previous.filter((t) => t !== target);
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
      },
    );

    const tagFooter = tagCard.createDiv({ cls: 'mpc-card-footer' });
    new Setting(tagFooter)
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

    // Folder rules card (header + nested folder list inside one card).
    const folderCard = containerEl.createDiv({ cls: 'mpc-card-group' });
    let pendingFolderPath = '';
    let pendingFolderState = this.plugin.settings.preferredOffMode;
    const submitFolderRule = () => {
      const normalized = normalizeVaultPath(pendingFolderPath);
      if (!normalized) {
        new Notice(this.plugin.t('folderPathRequired'));
        return;
      }
      this.plugin.requestFolderRuleChange(normalized, pendingFolderState, () => {
        this.display();
      });
    };

    new Setting(folderCard)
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

    const folderEntries = Object.entries(this.plugin.settings.folderRules).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const folderSublist = folderCard.createDiv({ cls: 'mpc-card-sublist' });
    if (folderEntries.length === 0) {
      folderSublist.createEl('p', {
        text: this.plugin.t('folderRuleEmpty'),
        cls: 'mpc-card-empty',
      });
    } else {
      for (const [folderPath, mode] of folderEntries) {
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
                this.plugin.requestFolderRuleChange(folderPath, null, () => {
                  this.display();
                });
              });
          });
      }
    }

    // Per-note overrides section (card containing header + nested list).
    new Setting(containerEl)
      .setName(this.plugin.t('overridesHeading'))
      .setDesc(this.plugin.t('overridesDesc'))
      .setHeading();

    const overrideEntries = Object.entries(this.plugin.settings.noteOverrides).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    const overrideCount = overrideEntries.length;
    const overridesCard = containerEl.createDiv({ cls: 'mpc-card-group' });
    new Setting(overridesCard)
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

    const overridesSublist = overridesCard.createDiv({ cls: 'mpc-card-sublist' });
    if (overrideCount === 0) {
      overridesSublist.createEl('p', {
        text: this.plugin.t('overridesEmpty'),
        cls: 'mpc-card-empty',
      });
    } else {
      for (const [notePath, mode] of overrideEntries) {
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
                this.display();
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
  }
}

class MathPreviewControlPlugin extends Plugin {
  async onload() {
    this.isLoaded = true;
    this.controllers = new Set();
    this.viewActionButtons = new WeakMap();
    this.saveQueue = Promise.resolve();
    this.statusBarEl = null;
    this.settingTab = null;
    this.smartFieldCache = new Map();
    this.lastSerializedSnapshot = '';
    this.lastKnownDataStatKey = '';
    this.isSyncingFromDisk = false;
    this.lastDiskSyncCheckAt = 0;
    this.popover = new MathPreviewPopover();
    this.popoverOwner = null;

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
    this.settingTab = null;
    this.smartFieldCache?.clear();
    this.removeAllHeaderButtons();
  }

  getGuardedMathField(smartFilter) {
    if (!smartFilter) return guardedMathPreviewFieldBasic;
    const customPatterns = Array.isArray(this.settings?.customIgnorePatterns)
      ? this.settings.customIgnorePatterns
      : [];
    if (customPatterns.length === 0) return guardedMathPreviewFieldSmart;
    const cacheKey = customPatterns.join('\0');
    if (!this.smartFieldCache) this.smartFieldCache = new Map();
    let field = this.smartFieldCache.get(cacheKey);
    if (!field) {
      field = createMathPreviewField(true, true, [...customPatterns]);
      if (this.smartFieldCache.size > 12) this.smartFieldCache.clear();
      this.smartFieldCache.set(cacheKey, field);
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

    const customIgnorePatterns = parseCustomIgnorePatterns(raw.customIgnorePatterns);

    const hoverPreviewMode = POPOVER_MODES.has(raw.hoverPreviewMode)
      ? raw.hoverPreviewMode
      : DEFAULT_SETTINGS.hoverPreviewMode;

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
      showStatusBar,
      headerButtonVisibility,
      guardSingleLineMath,
      smartPatternFilter,
      customIgnorePatterns,
      hoverPreviewMode,
      readFrontmatterProperty,
      disabledTags,
      tagMode,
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
      showStatusBar: settingsObj.showStatusBar,
      headerButtonVisibility: settingsObj.headerButtonVisibility,
      guardSingleLineMath: settingsObj.guardSingleLineMath,
      smartPatternFilter: settingsObj.smartPatternFilter,
      customIgnorePatterns: [...settingsObj.customIgnorePatterns].sort(),
      hoverPreviewMode: settingsObj.hoverPreviewMode,
      readFrontmatterProperty: settingsObj.readFrontmatterProperty,
      disabledTags: [...settingsObj.disabledTags].sort(),
      tagMode: settingsObj.tagMode,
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

  registerSettingsTab() {
    this.settingTab = new MathPreviewControlSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);
  }

  refreshSettingTabIfVisible() {
    if (this.settingTab?.containerEl?.isConnected) {
      this.settingTab.display();
    }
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
    const { text, count } = escapeNonMathDollarsInSelection(
      fullText,
      selFrom,
      selTo,
      customPatterns,
    );

    if (count === 0) {
      new Notice(this.t('noticeNoDollarsToEscape'));
      return;
    }

    editor.replaceRange(text, fromPos, toPos);
    new Notice(this.t('noticeEscapedDollars', { count }));
  }

  populateNoteMathMenu(targetMenu, file, prefix = '') {
    const resolved = this.resolveMathState(file);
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
    this.registerEvent(this.app.workspace.on('layout-change', () => this.updateUiIndicators()));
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
    if (resolved.source === 'note') return this.t('reasonNote');
    if (resolved.source === 'frontmatter') {
      return this.t('reasonFrontmatter', { detail: resolved.detail });
    }
    if (resolved.source === 'folder') {
      return this.t('reasonFolder', { detail: resolved.detail });
    }
    if (resolved.source === 'tag') {
      return this.t('reasonTag', { detail: resolved.detail });
    }
    return this.t('reasonDefault');
  }

  buildTooltipForFile(file) {
    const resolved = this.resolveMathState(file);
    const reason = this.getResolvedReasonText(resolved);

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

  hideAllPopovers() {
    for (const controller of this.controllers) {
      controller.isHoveringMath = false;
    }
    this.popoverOwner = null;
    if (this.popover) this.popover.hide();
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
          this.refreshSettingTabIfVisible();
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

    const frontmatterMode = this.getFrontmatterMathMode(file);
    if (isValidMode(frontmatterMode)) {
      return {
        mode: frontmatterMode,
        disabled: frontmatterMode !== 'enabled',
        source: 'frontmatter',
        detail: 'math-preview',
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

        getPopoverOptionsForEditor(isCursorTrigger = false) {
          const isNested = isNestedTableCellEditor(this.view);
          if (this.appliedMode === 'enabled') {
            return null;
          }
          const customPatterns = plugin.settings.smartPatternFilter
            ? plugin.settings.customIgnorePatterns
            : [];
          if (isNested) {
            return { allowBlock: true, allowInline: true, useSmartFilter: true, customPatterns };
          }
          if (this.appliedMode === 'disabled') {
            return { allowBlock: true, allowInline: true, useSmartFilter: true, customPatterns };
          }
          if (this.appliedMode === 'inline-only') {
            // In inline-only mode, $ blocks become raw text when the cursor enters them,
            // so allow cursor popover on $ blocks while keeping hover restricted to inline math.
            return {
              allowBlock: Boolean(isCursorTrigger),
              allowInline: true,
              useSmartFilter: true,
              customPatterns,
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

        hidePopover(force = false) {
          this.isHoveringMath = false;
          if (force || plugin.popoverOwner === this) {
            plugin.popoverOwner = null;
            if (plugin.popover) plugin.popover.hide();
          }
        }

        handleMouseLeave() {
          this.isHoveringMath = false;
          if (!this.isCursorPopoverEnabled()) {
            this.hidePopover();
          } else {
            this.scheduleCursorPopover();
          }
        }

        handleScroll() {
          this.hidePopover(true);
        }

        handleFocus() {
          if (this.isCursorPopoverEnabled()) {
            this.scheduleCursorPopover();
          }
        }

        handleBlur() {
          if (!this.isHoveringMath) {
            this.hidePopover();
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

          // If the root editor receives mousemove bubbled from an active nested table cell editor,
          // let the nested cell controller handle it exclusively.
          if (!isNested && target?.closest?.('.cm-table-widget .cm-editor')) {
            return;
          }

          // 1. Check raw table-cell math elements (.mpc-raw-math-source).
          const rawTableSpan = target?.closest?.('.mpc-raw-math-source');
          if (rawTableSpan && this.appliedMode !== 'enabled') {
            const parsed = parseRawMathString(rawTableSpan.textContent);
            if (parsed) {
              this.isHoveringMath = true;
              this.showPopover(parsed.tex, parsed.display, rawTableSpan.getBoundingClientRect());
              return;
            }
          }

          // Do not run root-editor posAtCoords over table widgets (the table widget handles its own cells).
          if (!isNested && target?.closest?.('.cm-table-widget')) {
            if (this.isHoveringMath) {
              this.hidePopover();
            }
            return;
          }

          // 2. Check raw CM6 editor text when math is disabled in this editor.
          const opts = this.getPopoverOptionsForEditor(false);
          if (!opts) {
            if (this.isHoveringMath) {
              this.hidePopover();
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
                this.isHoveringMath = true;
                this.showPopover(match.tex, match.display, rect);
                return;
              }
            }
          }

          if (this.isHoveringMath) {
            this.isHoveringMath = false;
            if (this.isCursorPopoverEnabled()) {
              this.scheduleCursorPopover();
            } else {
              this.hidePopover();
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

        updateCursorPopover() {
          if (this.destroyed || !this.isCursorPopoverEnabled() || !isInLivePreview(this.view)) {
            if (!this.isHoveringMath) this.hidePopover();
            return;
          }

          const isNested = isNestedTableCellEditor(this.view);
          const activeEl = typeof document !== 'undefined' ? document.activeElement : null;

          // If focus is inside a nested table cell editor, let that cell's controller own the popover.
          if (!isNested && activeEl?.closest?.('.cm-table-widget .cm-editor')) {
            return;
          }

          const hasFocus =
            this.view.hasFocus ||
            Boolean(activeEl && this.view.dom && this.view.dom.contains(activeEl));

          if (!hasFocus) {
            if (!this.isHoveringMath) this.hidePopover();
            return;
          }

          const opts = this.getPopoverOptionsForEditor(true);
          if (!opts) {
            if (!this.isHoveringMath) this.hidePopover();
            return;
          }

          const head = this.view.state.selection.main.head;
          const match = findMathAtPosition(this.view.state.doc, head, opts);
          if (!match) {
            if (!this.isHoveringMath) this.hidePopover();
            return;
          }

          const rect = this.computeAnchorRect(match, head);
          if (rect) {
            this.showPopover(match.tex, match.display, rect);
          } else if (!this.isHoveringMath) {
            this.hidePopover();
          }
        }

        update(update) {
          const oldFile = getEditorFile(update.startState);
          const newFile = getEditorFile(update.state);
          const oldLivePreview = isLivePreview(update.startState);
          const newLivePreview = isLivePreview(update.state);

          if (oldFile?.path !== newFile?.path || oldLivePreview !== newLivePreview) {
            this.hidePopover();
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
              const useSmartGuard = inLivePreview && (guardSingle || smartFilter);
              const customKey = smartFilter
                ? (plugin.settings.customIgnorePatterns || []).join('\0')
                : '';

              const signature = `${inLivePreview ? 'LP' : 'SRC'}:${targetMode}:${guardSingle ? 1 : 0}:${smartFilter ? 1 : 0}:${customKey}`;
              const changed = signature !== this.appliedSignature;
              const scrollAnchor = changed && isRootEditor ? this.captureScrollAnchor() : null;

              if (changed) {
                this.hidePopover();
                if (isRootEditor) {
                  this.disconnectObserver();
                  this.restoreTableWidgets();
                }

                this.appliedSignature = signature;
                this.appliedMode = targetMode;

                let langExtension = [];
                let mathWidgetExtension = [];

                if (!inLivePreview) {
                  langExtension = [];
                  mathWidgetExtension = [];
                } else if (!isRootEditor) {
                  // Nested table cell editor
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
                  // Smart Math Guard: prevent multiline bleed & non-math false positives
                  // while keeping all valid LaTeX rendered.
                  langExtension = Prec.high(noMathExtension);
                  mathWidgetExtension = plugin.getGuardedMathField(smartFilter);
                }

                this.view.dispatch({
                  effects: [
                    mathCompartment.reconfigure(langExtension),
                    widgetCompartment.reconfigure(mathWidgetExtension),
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
                    if (this.isCursorPopoverEnabled()) {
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
          if (!widgets.length) return;

          const disableAllInTables = this.appliedMode !== 'enabled';
          const filterFalsePositivesOnly =
            this.appliedMode === 'enabled' && Boolean(plugin.settings.smartPatternFilter);

          if (!disableAllInTables && !filterFalsePositivesOnly) return;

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
                  const customPatterns = plugin.settings.smartPatternFilter
                    ? plugin.settings.customIgnorePatterns
                    : [];
                  const spanDetails = mdCell
                    ? extractMathSpanDetailsFromCell(mdCell, customPatterns)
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
          this.hidePopover();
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
      this.refreshEditorsForFile(file);
      this.updateUiIndicators();
      this.refreshSettingTabIfVisible();
      console.error(`[Math Preview Control] ${this.t('consoleToggle')}`, error);
      new Notice(`Math Preview Control: ${this.t('noticeToggleError', { name: file.basename })}`);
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
  findInlineMathInLine,
  findDisplayMathBlocks,
  stripBlockquotePrefix,
  findMathAtPosition,
  escapeNonMathDollarsInSelection,
  parseRawMathString,
  parseFrontmatterMathMode,
  isFormatSpecifierDollar,
  isShellVariableDollar,
  isPrefixedCurrencyDollar,
  isCustomIgnoredDollar,
  isCurrencyAmountStart,
  isLikelyNonMathContent,
  getAncestorFolderPaths,
  isDescendantPath,
  parseTagList,
  parseCustomIgnorePatterns,
};
