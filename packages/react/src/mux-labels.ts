import React from 'react';

/**
 * Every string Mux UI components write on their own: accessible names, visible text and live-region announcements.
 * Keys name the component first, then the purpose. A string that embeds a runtime value, such as a count or an item's
 * name, is a function of that value. React Aria's own strings follow `locale` instead.
 */
export type MuxLabels = {
  activityActions: string;
  activityQueued: string;
  activityRunning: string;
  activityCompleted: string;
  activityFailed: string;
  activityCancelled: string;
  activityEmpty: string;
  activityItemCount: (count: number) => string;
  /** The status announcement: the activity's label and its status text, which is undefined while it has no items. */
  activityAnnouncement: (parts: { label: string; status?: string }) => string;
  /** The time after an item's status, with the space that separates them, such as ` in 3s`. */
  activityTime: (time: string) => string;
  alertDialogClose: string;
  bannerDismiss: string;
  bannerName: string;
  breadcrumbsName: string;
  calendarNextMonth: string;
  calendarPreviousMonth: string;
  /** The hidden lead-in before an added line's code, punctuation included. */
  codeBlockAddedLine: string;
  /** The hidden lead-in before a removed line's code, punctuation included. */
  codeBlockRemovedLine: string;
  codeBlockChanges: string;
  codeBlockCode: string;
  codeBlockCoarseNotice: string;
  codeBlockCopied: string;
  codeBlockCopiedAnnouncement: string;
  codeBlockCopy: string;
  codeBlockCopyDiff: string;
  codeBlockCopyFailed: string;
  codeBlockCopyDiffFailed: string;
  codeBlockLineCounts: (counts: { added: number; removed: number }) => string;
  codeBlockLineNumbersLegend: string;
  colorModeDark: string;
  colorModeLight: string;
  colorModeSystem: string;
  colorModePickerName: string;
  colorModeToggleName: string;
  comboBoxShowOptions: string;
  commandPaletteClear: string;
  commandPaletteClose: string;
  commandPaletteRemoveChip: string;
  commandPaletteResults: string;
  commandPaletteSearch: string;
  dataDiffAdded: string;
  /** The hidden lead-in before an updated cell's old value, punctuation included. */
  dataDiffBefore: string;
  /** The hidden lead-in before an updated cell's new value, punctuation included. */
  dataDiffAfter: string;
  dataDiffRemoved: string;
  dataDiffUnchanged: string;
  dataDiffUpdated: string;
  dataDiffApply: (count: number) => string;
  dataDiffApplying: string;
  dataDiffDescription: string;
  dataDiffEmpty: string;
  /** The hidden lead-in of a row, punctuation included: its label and its change text. */
  dataDiffRowSummary: (parts: { row: string; change: string }) => string;
  dataDiffSelectAll: string;
  /** The name of a row's checkbox: the row's label and its change text. */
  dataDiffSelectRow: (parts: { row: string; change: string }) => string;
  /** The live summary of the selection: how many selected rows each change kind has. All three are 0 when nothing is selected. */
  dataDiffTotals: (counts: { removals: number; additions: number; updates: number }) => string;
  datePickerOpenCalendar: string;
  dialogClose: string;
  dropZonePrompt: string;
  fileTriggerLabel: string;
  headerNavCloseNavigation: string;
  headerNavNavigationName: string;
  headerNavOpenNavigation: string;
  inputTagsName: string;
  lightboxClose: string;
  lightboxName: string;
  lightboxNext: string;
  lightboxPrevious: string;
  messageActions: string;
  messageFollowUps: string;
  messageSourceCount: (count: number) => string;
  messageStreaming: string;
  multiSelectClearSearch: string;
  multiSelectEmptyDescription: string;
  multiSelectEmptyTitle: string;
  multiSelectOptions: string;
  multiSelectPlaceholder: string;
  multiSelectReset: string;
  multiSelectSearch: string;
  multiSelectSelectAll: string;
  multiSelectSelectedCount: (count: number) => string;
  /** The hidden state text of the trigger; called only when the field is required or invalid. */
  multiSelectStatus: (state: { required: boolean; invalid: boolean }) => string;
  progressBarLoading: string;
  promptComposerAttach: string;
  promptComposerAttachments: string;
  promptComposerCommands: string;
  promptComposerDictation: string;
  promptComposerInput: string;
  promptComposerModel: string;
  promptComposerPending: string;
  promptComposerRemoveAttachment: (attachment: string) => string;
  promptComposerSend: string;
  promptComposerSources: string;
  promptComposerStop: string;
  promptComposerSuggestionHint: string;
  searchFieldClear: string;
  selectPlaceholder: string;
  sidebarAccountOffline: string;
  sidebarAccountOnline: string;
  sidebarAccountOptions: string;
  sidebarCloseNavigation: string;
  sidebarDismiss: string;
  sidebarNavigationName: string;
  sidebarOpenNavigation: string;
  sidebarSearch: string;
  sidebarToggle: string;
  skeletonLoading: string;
  tabsScrollDown: string;
  tabsScrollLeft: string;
  tabsScrollRight: string;
  tabsScrollUp: string;
  tagSelectName: string;
  tagSelectRemove: (tag: string) => string;
  textEditorAlignCenter: string;
  textEditorAlignLeft: string;
  textEditorAlignRight: string;
  textEditorBold: string;
  textEditorBulletList: string;
  textEditorCancel: string;
  textEditorCharactersLeft: (count: number) => string;
  textEditorColorPicker: string;
  textEditorCustomColorName: string;
  textEditorCustomColor: string;
  textEditorDescribeEdits: string;
  textEditorDiscard: string;
  textEditorDismiss: string;
  textEditorEditFailed: string;
  textEditorEditPending: string;
  textEditorEditReady: string;
  textEditorFewerActions: string;
  textEditorFontFamily: string;
  textEditorFontSize: string;
  textEditorGenerate: string;
  textEditorImagePrompt: string;
  textEditorInsertImage: string;
  textEditorInsertLink: string;
  textEditorItalic: string;
  textEditorKeep: string;
  textEditorLinkPrompt: string;
  textEditorMoreActions: string;
  textEditorSelectionActions: string;
  textEditorSelectionToolbar: string;
  textEditorSend: string;
  textEditorStrikethrough: string;
  textEditorTextColor: string;
  textEditorToolbar: string;
  textEditorTryAgain: string;
  textEditorUnderline: string;
  themePickerName: string;
  themePickerRandomName: string;
  themePickerRandom: string;
  toastDismiss: string;
  toastFallbackTitle: string;
  toastRegion: string;
  treeToggle: string;
};

const plural = (count: number, one: string, other: string) => `${count} ${count === 1 ? one : other}`;

/** The English labels components use where no MuxProvider supplies one. */
export const MUXUI_DEFAULT_LABELS: Readonly<MuxLabels> = /*#__PURE__*/ Object.freeze<MuxLabels>({
  activityActions: 'Activity actions',
  activityQueued: 'Queued',
  activityRunning: 'Running',
  activityCompleted: 'Completed',
  activityFailed: 'Failed',
  activityCancelled: 'Cancelled',
  activityEmpty: 'No activity.',
  activityItemCount: (count) => plural(count, 'item', 'items'),
  activityAnnouncement: ({ label, status }) => `${label}: ${status ?? 'No activity'}.`,
  activityTime: (time) => ` in ${time}`,
  alertDialogClose: 'Close',
  bannerDismiss: 'Dismiss notice',
  bannerName: 'Notice',
  breadcrumbsName: 'Breadcrumbs',
  calendarNextMonth: 'Next month',
  calendarPreviousMonth: 'Previous month',
  codeBlockAddedLine: 'Added line: ',
  codeBlockRemovedLine: 'Removed line: ',
  codeBlockChanges: 'Code changes',
  codeBlockCode: 'Code',
  codeBlockCoarseNotice: 'Large change shown as removed and added lines.',
  codeBlockCopied: 'Copied',
  codeBlockCopiedAnnouncement: 'Code copied.',
  codeBlockCopy: 'Copy code',
  codeBlockCopyDiff: 'Copy updated code',
  codeBlockCopyFailed: 'Could not copy code. Select and copy the code manually.',
  codeBlockCopyDiffFailed: 'Could not copy updated code. Clipboard access failed.',
  codeBlockLineCounts: ({ added, removed }) => `${added} added lines, ${removed} removed lines`,
  codeBlockLineNumbersLegend: 'Original line numbers are in the first column. Updated line numbers are in the second.',
  colorModeDark: 'Dark',
  colorModeLight: 'Light',
  colorModeSystem: 'System',
  colorModePickerName: 'Color mode',
  colorModeToggleName: 'Toggle dark mode',
  comboBoxShowOptions: 'Show options',
  commandPaletteClear: 'Clear',
  commandPaletteClose: 'Close',
  commandPaletteRemoveChip: 'Remove chip',
  commandPaletteResults: 'Command results',
  commandPaletteSearch: 'Search commands',
  dataDiffAdded: 'Added',
  dataDiffBefore: 'Before: ',
  dataDiffAfter: 'After: ',
  dataDiffRemoved: 'Removed',
  dataDiffUnchanged: 'Unchanged',
  dataDiffUpdated: 'Updated',
  dataDiffApply: (count) => `Apply ${plural(count, 'change', 'changes')}`,
  dataDiffApplying: 'Applying…',
  dataDiffDescription: 'Select changes to apply',
  dataDiffEmpty: 'No rows to review.',
  dataDiffRowSummary: ({ row, change }) => `${change} row, ${row}: `,
  dataDiffSelectAll: 'Select all proposed changes',
  dataDiffSelectRow: ({ row, change }) => `Select ${row} (${change.toLowerCase()})`,
  dataDiffTotals: ({ removals, additions, updates }) => [
    removals && plural(removals, 'removal', 'removals'),
    additions && plural(additions, 'addition', 'additions'),
    updates && plural(updates, 'update', 'updates'),
  ].filter(Boolean).join(' · ') || 'No changes selected',
  datePickerOpenCalendar: 'Open calendar',
  dialogClose: 'Close dialog',
  dropZonePrompt: 'Drop files here',
  fileTriggerLabel: 'Choose files',
  headerNavCloseNavigation: 'Close navigation',
  headerNavNavigationName: 'Navigation',
  headerNavOpenNavigation: 'Open navigation',
  inputTagsName: 'Tags',
  lightboxClose: 'Close',
  lightboxName: 'Lightbox',
  lightboxNext: 'Next',
  lightboxPrevious: 'Previous',
  messageActions: 'Message actions',
  messageFollowUps: 'Follow-ups',
  messageSourceCount: (count) => plural(count, 'source', 'sources'),
  messageStreaming: 'Response in progress.',
  multiSelectClearSearch: 'Clear search',
  multiSelectEmptyDescription: 'Please try a different search term.',
  multiSelectEmptyTitle: 'No results found',
  multiSelectOptions: 'Options',
  multiSelectPlaceholder: 'Select',
  multiSelectReset: 'Reset',
  multiSelectSearch: 'Search',
  multiSelectSelectAll: 'Select all',
  multiSelectSelectedCount: (count) => `${count} selected`,
  multiSelectStatus: ({ required, invalid }) => [required && 'Required', invalid && 'Invalid'].filter(Boolean).join(', '),
  progressBarLoading: 'Loading',
  promptComposerAttach: 'Attach files',
  promptComposerAttachments: 'Attachments',
  promptComposerCommands: 'Commands',
  promptComposerDictation: 'Start dictation',
  promptComposerInput: 'Message',
  promptComposerModel: 'Model',
  promptComposerPending: 'Response in progress.',
  promptComposerRemoveAttachment: (attachment) => `Remove ${attachment}`,
  promptComposerSend: 'Send message',
  promptComposerSources: 'Sources',
  promptComposerStop: 'Stop response',
  promptComposerSuggestionHint: 'Use Up and Down to choose a suggestion, Enter to insert, and Escape to dismiss.',
  searchFieldClear: 'Clear search',
  selectPlaceholder: 'Select an option',
  sidebarAccountOffline: 'offline',
  sidebarAccountOnline: 'online',
  sidebarAccountOptions: 'Account options',
  sidebarCloseNavigation: 'Close navigation',
  sidebarDismiss: 'Dismiss',
  sidebarNavigationName: 'Navigation',
  sidebarOpenNavigation: 'Open navigation',
  sidebarSearch: 'Search',
  sidebarToggle: 'Toggle sidebar',
  skeletonLoading: 'Loading',
  tabsScrollDown: 'Scroll tabs down',
  tabsScrollLeft: 'Scroll tabs left',
  tabsScrollRight: 'Scroll tabs right',
  tabsScrollUp: 'Scroll tabs up',
  tagSelectName: 'Tags',
  tagSelectRemove: (tag) => `Remove ${tag}`,
  textEditorAlignCenter: 'Align center',
  textEditorAlignLeft: 'Align left',
  textEditorAlignRight: 'Align right',
  textEditorBold: 'Bold',
  textEditorBulletList: 'Bullet list',
  textEditorCancel: 'Cancel',
  textEditorCharactersLeft: (count) => `${plural(count, 'character', 'characters')} left`,
  textEditorColorPicker: 'Text color picker',
  textEditorCustomColorName: 'Custom color',
  textEditorCustomColor: 'Custom',
  textEditorDescribeEdits: 'Describe edits',
  textEditorDiscard: 'Discard',
  textEditorDismiss: 'Dismiss',
  textEditorEditFailed: "Couldn't complete the edit",
  textEditorEditPending: 'Editing…',
  textEditorEditReady: 'Edit ready to review',
  textEditorFewerActions: 'Show fewer actions',
  textEditorFontFamily: 'Font family',
  textEditorFontSize: 'Font size',
  textEditorGenerate: 'Generate with AI',
  textEditorImagePrompt: 'Enter image URL',
  textEditorInsertImage: 'Insert image',
  textEditorInsertLink: 'Insert link',
  textEditorItalic: 'Italic',
  textEditorKeep: 'Keep',
  textEditorLinkPrompt: 'Enter URL',
  textEditorMoreActions: 'More actions',
  textEditorSelectionActions: 'Selection actions',
  textEditorSelectionToolbar: 'Selection formatting',
  textEditorSend: 'Send',
  textEditorStrikethrough: 'Strikethrough',
  textEditorTextColor: 'Text color',
  textEditorToolbar: 'Formatting',
  textEditorTryAgain: 'Try again',
  textEditorUnderline: 'Underline',
  themePickerName: 'Theme',
  themePickerRandomName: 'Random theme',
  themePickerRandom: 'Random',
  toastDismiss: 'Dismiss notification',
  toastFallbackTitle: 'Notification',
  toastRegion: 'Notifications',
  treeToggle: 'Toggle',
});

/** @internal The resolved labels; MuxProvider sets them. */
export const MuxLabelsContext = /*#__PURE__*/ React.createContext<MuxLabels>(MUXUI_DEFAULT_LABELS);

/** @internal The labels the nearest MuxProvider resolved, or the English defaults outside one. */
export function useMuxLabels(): MuxLabels {
  return React.useContext(MuxLabelsContext);
}
