import assert from 'node:assert/strict';
import test from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createDom } from './support/dom.mjs';

// Every label is replaced by a marker, §key or §key(args) for a function, and a broad set of components is rendered in the
// states that show their strings. No English default may remain in the text or the attributes, and every key must show its
// marker somewhere, or be listed below with the reason the render cannot reach it.

const h = React.createElement;
const scaffold = createDom('<div id="root"></div>', { layoutStubs: true });
const { MUXUI_DEFAULT_LABELS } = await import('../src/mux-labels.ts');
const { MuxProvider } = await import('../src/mux-provider.ts');
const { Breadcrumbs, ProgressBar } = await import('../src/components.ts');
const { DatePicker, DateRangePicker, SearchField } = await import('../src/fields.ts');
const { Calendar, RangeCalendar } = await import('../src/calendar.ts');
const { ComboBox } = await import('../src/combo-box.ts');
const { Select } = await import('../src/select.ts');
const { Tree } = await import('../src/tree.ts');
const { Tabs } = await import('../src/tabs.ts');
const { Dialog, DropZone, FileTrigger, Toast, ToastProvider } = await import('../src/overlays.ts');
const { Activity } = await import('../src/supplemental/activity.ts');
const { AlertDialog } = await import('../src/supplemental/alert-dialog.ts');
const { Banner } = await import('../src/supplemental/banner.ts');
const { CodeBlock } = await import('../src/supplemental/code-block.ts');
const { ColorModePicker } = await import('../src/supplemental/color-mode-picker.ts');
const { ColorModeToggle } = await import('../src/supplemental/color-mode-toggle.ts');
const { CommandPalette } = await import('../src/supplemental/command-palette.ts');
const { DataDiff } = await import('../src/supplemental/data-diff.ts');
const { HeaderNav } = await import('../src/supplemental/header-nav.ts');
const { InputTags } = await import('../src/supplemental/input-tags.ts');
const { Lightbox, LightboxBackdrop, LightboxClose, LightboxContent, LightboxNext, LightboxPopup, LightboxPrevious } = await import('../src/supplemental/lightbox.ts');
const { Message } = await import('../src/supplemental/message.ts');
const { MultiSelect } = await import('../src/supplemental/multi-select.ts');
const { PromptComposer } = await import('../src/supplemental/prompt-composer.ts');
const { Sidebar } = await import('../src/supplemental/sidebar.ts');
const { Skeleton } = await import('../src/supplemental/skeleton.ts');
const { TagSelect } = await import('../src/supplemental/tag-select.ts');
const { TextEditor } = await import('../src/text-editor/index.ts');
// ThemePicker imports the generated themes module, so it renders from the built package with that package's provider.
const generated = await import('../generated/index.mjs');
scaffold.restore();

const markers = Object.fromEntries(Object.entries(MUXUI_DEFAULT_LABELS).map(([key, value]) => [key, typeof value === 'function'
  ? (argument) => `§${key}(${JSON.stringify(argument)})`
  : `§${key}`]));
const stringKeys = Object.keys(MUXUI_DEFAULT_LABELS).filter((key) => typeof MUXUI_DEFAULT_LABELS[key] === 'string');
const blanks = (value) => Object.fromEntries(stringKeys.map((key) => [key, value]));

// Keys no render below reaches, each with the reason.
const UNREACHED = {
  lightboxName: 'the popup renders only while an item is selected, and that item\'s label (or key) names it; this is the fallback for a popup without one',
};

// Text no MuxLabels key owns, each allowed only on the elements that render it. Fixture data is not ASCII, so it needs none.
const visuallyHidden = (node) => Boolean(node.parentElement?.getAttribute('style')?.includes('clip-path: inset(50%)'));
const ALLOWED = [
  { reason: 'React Aria\'s visually hidden Dismiss button at the edges of a popover or modal', where: (node, text) => text === 'Dismiss' && node.tagName === 'BUTTON' && visuallyHidden(node) },
  { reason: 'React Aria\'s visually hidden Next button after a calendar grid', where: (node, text) => text === 'Next' && node.tagName === 'BUTTON' && visuallyHidden(node) && Boolean(node.closest('.muxui-calendar, .muxui-range-calendar')) },
  { reason: 'React Aria\'s name for the clear button of a search field (CommandPalette.ClearButton)', where: (node, text) => text === 'Clear search' && node.matches('.muxui-command-palette__clear-button') },
  { reason: 'React Aria\'s date text inside a calendar: its heading, weekday and day names, and its names for the calendar and its cells', where: (node) => Boolean(node.closest('.muxui-calendar, .muxui-range-calendar')) },
  { reason: 'React Aria\'s date field segments, their placeholders and names', where: (node) => Boolean(node.closest('.muxui-date-picker, .muxui-date-range-picker')) },
  { reason: 'React Aria\'s hidden instructions for a range calendar, which it keeps in the body and refers to from the calendar\'s cells', where: (node) => node.parentElement === node.ownerDocument.body && Boolean(node.id) && Boolean(node.ownerDocument.querySelector(`.muxui-calendar [aria-describedby~="${node.id}"]`)) },
  { reason: 'theme preset names, which are data', where: (node) => Boolean(node.closest('.muxui-theme-picker__option')) },
  { reason: 'TextEditor font names, which are data', where: (node) => node.tagName === 'OPTION' && Boolean(node.closest('.muxui-text-editor__select')) },
  { reason: 'colour values, which name the TextEditor swatches', where: (node, text) => node.matches('.muxui-text-editor__color-swatch') && /^#[0-9a-f]{6}$/u.test(text) },
];

const strip = (text) => text.replace(/§\w+(?:\([^)]*\))?/gu, '');
const USER_FACING = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'placeholder', 'alt'];

let labels = markers;
let found = [];
/** The text a label renders as under the current table, for selectors: a blank one shows English. */
const label = (key) => (typeof labels[key] === 'string' && labels[key].trim() ? labels[key] : MUXUI_DEFAULT_LABELS[key]);

/** Records every text node and user-facing attribute in the page, with the allow-list entry that covers it, if any. */
function collect() {
  const walker = document.createTreeWalker(document.documentElement, 0x1 | 0x4);
  const record = (node, text) => found.push({ text, allowed: ALLOWED.find(({ where }) => where(node, text.trim())) });
  for (let node = walker.currentNode; node; node = walker.nextNode()) {
    if (node.nodeType === 3) {
      if (!['STYLE', 'SCRIPT'].includes(node.parentElement?.tagName)) record(node.parentElement, node.data);
    } else for (const name of USER_FACING) if (node.hasAttribute(name)) record(node, node.getAttribute(name));
  }
}

async function scenario(element, interact = async () => {}, Provider = MuxProvider) {
  const env = createDom('<button id="outside">ж</button><div id="root"></div>', { layoutStubs: true, globals: ['File', 'Blob', 'DataTransfer', 'HTMLInputElement'] });
  const emptyRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
  window.Range.prototype.getClientRects = () => [];
  window.Range.prototype.getBoundingClientRect = emptyRect;
  window.prompt = (message) => { found.push({ text: message }); return null; };
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(h(Provider, { locale: 'en-US', labels }, element)));
    await interact();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    collect();
  } finally {
    await act(async () => root.unmount());
    await new Promise((resolve) => setTimeout(resolve, 10));
    env.restore();
  }
}

const click = (selector) => act(async () => document.querySelector(selector).click());
// React loads before jsdom, so it never sees native input events and reads a typed value on keyup instead.
const type = (node, value) => act(async () => {
  node.focus();
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
  node.setSelectionRange?.(value.length, value.length);
  node.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'a', bubbles: true }));
});
const tick = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });

const items = [{ id: 'a', label: 'ä1' }, { id: 'b', label: 'ö2' }];

/** Renders every scenario under `table` and returns what the pages showed. */
async function renderAll(table) {
  labels = table;
  found = [];
  // Core families.
  await scenario(h(React.Fragment, null,
    h(Calendar, { 'aria-label': 'ж1' }),
    h(RangeCalendar, { 'aria-label': 'ж2' }),
    h(SearchField, { 'aria-label': 'ж3', defaultValue: 'я' }),
    h(ComboBox, { 'aria-label': 'ж4', items }),
    h(Breadcrumbs, { items: [{ label: 'ä' }, { label: 'ö' }] }),
    h(ProgressBar, { label: 'ж5' }),
    h(DropZone, { 'aria-label': 'ж6' }),
    h(FileTrigger, null),
    h(Select, { 'aria-label': 'ж7', items }),
    h(Tree, { 'aria-label': 'ж8', items: [{ id: 'p', label: 'ä', children: [{ id: 'c', label: 'ö' }] }] })));
  await scenario(h(DatePicker, { 'aria-label': 'ж9', defaultOpen: true }));
  await scenario(h(DateRangePicker, { 'aria-label': 'ж10', defaultOpen: true }));
  await scenario(h(Dialog, { title: 'ж11', defaultOpen: true }, 'ä'));
  await scenario(h(ToastProvider, null, h(Toast, { message: 'ж12', duration: 0 })));

  // Tabs show their scroll buttons only when the list overflows, which jsdom never measures.
  for (const orientation of ['horizontal', 'vertical']) {
    const restoreSizes = [];
    await scenario(h(Tabs, { 'aria-label': 'ж13', variant: 'overflow', orientation, items: ['ä', 'ö', 'ü'] }), async () => {
      const proto = window.HTMLElement.prototype;
      for (const [name, value] of [['scrollWidth', 900], ['scrollHeight', 900], ['clientWidth', 100], ['clientHeight', 100]]) {
        restoreSizes.push([name, Object.getOwnPropertyDescriptor(window.Element.prototype, name)]);
        Object.defineProperty(proto, name, { configurable: true, get: () => value });
      }
      await act(async () => window.dispatchEvent(new window.Event('resize')));
      await tick();
    });
  }

  // Supplemental families.
  await scenario(h(React.Fragment, null,
    h(Activity, { label: 'ж14', items: [
      { id: '1', label: 'ä', status: 'queued', time: '3', actions: [{ id: 'r', label: 'ö', onAction: () => {} }] },
      { id: '2', label: 'ä', status: 'running' },
      { id: '3', label: 'ä', status: 'completed' },
      { id: '4', label: 'ä', status: 'failed' },
      { id: '5', label: 'ä', status: 'cancelled' },
    ], actions: [{ id: 'all', label: 'ü', onAction: () => {} }] }),
    h(Activity, { label: 'ж15', items: [] }),
    h(Banner, { dismissible: true }, 'ä'),
    h(Banner, { placement: 'inline', role: 'status', dismissible: true }, 'ä'),
    h(ColorModePicker),
    h(ColorModeToggle),
    h(ColorModeToggle, { appearance: 'icon' }),
    h(DataDiff, { label: 'ж16', columns: [{ id: 'v', label: 'ä' }], rows: [
      { id: '1', label: 'ä', kind: 'added', values: { v: 'ё' } },
      { id: '2', label: 'ö', kind: 'removed', values: { v: 'ё' } },
      { id: '3', label: 'ü', kind: 'updated', before: { v: 'ё' }, after: { v: 'й' } },
      { id: '4', label: 'å', kind: 'unchanged', values: { v: 'ё' } },
    ] }),
    h(DataDiff, { label: 'ж17', columns: [{ id: 'v', label: 'ä' }], rows: [], pending: true }),
    h(DataDiff, { label: 'ж18', columns: [{ id: 'v', label: 'ä' }], rows: [{ id: '1', label: 'ä', kind: 'added', values: { v: 'ё' } }], defaultSelectedIds: [] }),
    h(InputTags.Root, { label: h('span', null, 'ж19'), defaultValue: ['ä'] }),
    h(TagSelect.Root, { items, defaultSelectedKeys: new Set(['a']) }),
    h(Message, { actions: [{ id: 'c', label: 'ä', onAction: () => {} }], sources: [{ id: 's', label: 'ö', href: 'https://example.com' }], followUps: [{ id: 'f', label: 'ü' }], onFollowUp: () => {}, streaming: true }, 'ä'),
    h(Skeleton.Root, null)));
  await scenario(h(React.Fragment, null,
    h(CodeBlock, { mode: 'diff', before: 'ä\nö', after: 'ä\nü', lineNumbers: true, copyable: true }),
    h(CodeBlock, { mode: 'diff', before: Array.from({ length: 501 }, (_, index) => `ä${index}`).join('\n'), after: Array.from({ length: 501 }, (_, index) => `ö${index}`).join('\n') })));
  // Copying fails without a clipboard, and succeeds with one.
  for (const mode of ['code', 'diff']) {
    await scenario(h(CodeBlock, mode === 'code' ? { source: 'ä', copyable: true } : { mode, before: 'ä', after: 'ö', copyable: true }), async () => {
      await click('.muxui-code-block__copy');
      await tick();
    });
  }
  await scenario(h(CodeBlock, { source: 'ä', copyable: true }), async () => {
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.resolve() } });
    await click('.muxui-code-block__copy');
    await tick();
  });
  await scenario(h(AlertDialog.Root, { defaultOpen: true },
    h(AlertDialog.Trigger, null, 'ä'),
    h(AlertDialog.Backdrop, null, h(AlertDialog.Popup, null, h(AlertDialog.Content, null, h(AlertDialog.Title, null, 'ä'), h(AlertDialog.Close, null))))));
  await scenario(h(CommandPalette.Root, { defaultOpen: true },
    h(CommandPalette.Backdrop, null, h(CommandPalette.Popup, { 'aria-label': 'ж20' },
      h(CommandPalette.Close, null),
      h(CommandPalette.Content, null,
        h(CommandPalette.SearchField, null, h(CommandPalette.Input), h(CommandPalette.ClearButton, null)),
        h(CommandPalette.Chips, null, h(CommandPalette.Chip, null, 'ä', h(CommandPalette.ChipRemove, null))),
        h(CommandPalette.ListBox, null, h(CommandPalette.Item, { id: 'x', textValue: 'ä' }, 'ä')))))));
  await scenario(h(Lightbox, { items: [{ key: 'ä1' }, { key: 'ö2' }], defaultOpen: true, defaultSelectedKey: 'ä1', renderContent: () => 'ä' },
    h(LightboxBackdrop, null, h(LightboxPopup, null, h(LightboxContent), h(LightboxPrevious), h(LightboxNext), h(LightboxClose)))));
  await scenario(h(HeaderNav.Root, null, h(HeaderNav.MobileTrigger, null, h('a', { href: '#a' }, 'ä'))), () => click('.muxui-header-nav__mobile-trigger'));
  await scenario(h(Sidebar.Provider, null,
    h(Sidebar.Toggle),
    h(Sidebar.Root, null,
      h(Sidebar.Header, null, h(Sidebar.Search)),
      h(Sidebar.AccountCard, { name: 'ä', email: 'ö', status: 'online' }),
      h(Sidebar.AccountCard, { name: 'ä', email: 'ö', status: 'offline' }),
      h(Sidebar.FeatureCard, { title: 'ä', onDismiss: () => {} }))));
  await scenario(h(Sidebar.MobileTrigger, null, h('a', { href: '#a' }, 'ä')), () => click('.muxui-sidebar__mobile-trigger'));
  await scenario(h(MultiSelect.Root, { 'aria-label': 'ж22', required: true, invalid: true, items, defaultSelectedKeys: new Set(['a']) }), async () => {
    await click('.muxui-multi-select__trigger');
    await tick();
  });
  await scenario(h(MultiSelect.Root, { 'aria-label': 'ж23', items: [] }), async () => {
    await click('.muxui-multi-select__trigger');
    await tick();
    await type(document.querySelector('.muxui-multi-select__search-input'), 'ä');
    await tick();
  });
  for (const symbol of ['@', '/']) {
    await scenario(h(PromptComposer, {
      sources: [{ id: 's', label: 'ä' }], commands: [{ id: 'c', label: 'ö' }],
      attachments: [{ id: 'f', label: 'ü' }], onRemoveAttachment: () => {}, onFilesSelected: () => {},
      models: [{ id: 'm', label: 'å' }], onModelChange: () => {}, onDictation: () => {}, onSend: () => {},
    }), async () => {
      await type(document.querySelector('textarea'), symbol);
      await tick();
    });
  }
  await scenario(h(PromptComposer, { pending: true, onStop: () => {} }));
  await scenario(h(generated.ThemePicker, { onRandomChange: () => {} }), undefined, generated.MuxProvider);

  // TextEditor: the advanced toolbar, its color dialog and its prompts, a bubble menu, a limit, and the selection bar's phases.
  await scenario(h(TextEditor, { 'aria-label': 'ж24', toolbar: 'advanced', limit: 10 }), async () => {
    await click(`[aria-label="${label('textEditorTextColor')}"]`);
    await tick();
    await click(`[aria-label="${label('textEditorInsertLink')}"]`);
    await click(`[aria-label="${label('textEditorInsertImage')}"]`);
  });
  const document_ = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'äöü åäö' }] }] };
  // The Markdown preset's toolbar and bubble menu, which show Strikethrough in place of Underline.
  await scenario(h(TextEditor, { 'aria-label': 'ж26', toolbar: 'simple', bubbleMenu: true, preset: 'markdown', defaultValue: document_ }), async () => {
    const pm = document.querySelector('.ProseMirror');
    await act(async () => { pm.focus(); pm.editor.commands.setTextSelection({ from: 1, to: 4 }); });
    await tick();
  });
  for (const outcome of ['pending', 'error', 'review']) {
    let controller;
    await scenario(h(TextEditor, {
      'aria-label': 'ж25', toolbar: false, bubbleMenu: true, defaultValue: document_,
      selectionActions: [{ id: 'x', label: 'ä' }, { id: 'y', label: 'ö', overflow: true }],
      onSelectionRequest: (_request, actions) => {
        controller = actions;
        if (outcome === 'error') throw new Error('x');
        return new Promise(() => {});
      },
    }), async () => {
      const pm = document.querySelector('.ProseMirror');
      await act(async () => { pm.focus(); pm.editor.commands.setTextSelection({ from: 1, to: 4 }); });
      await tick();
      await act(async () => pm.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })));
      if (outcome === 'pending') {
        await type(document.querySelector('.muxui-text-editor__selection-input'), 'ä');
        collect();
        await type(document.querySelector('.muxui-text-editor__selection-input'), '');
        collect();
        await click(`[aria-label="${label('textEditorMoreActions')}"]`);
        collect();
      }
      const action = [...document.querySelectorAll('.muxui-text-editor__selection-actions button')].find((node) => node.textContent.trim() === 'ä');
      await act(async () => action.click());
      await tick();
      if (outcome === 'review') {
        await act(async () => { controller.replace('å'); });
        await tick();
      }
    });
  }

  return found;
}

test('every label a component shows comes from MuxProvider: no English remains and every key shows its marker', async () => {
  const shown = await renderAll(markers);
  const keys = new Set(shown.flatMap(({ text }) => [...text.matchAll(/§(\w+)/gu)].map(([, key]) => key)));
  const missing = Object.keys(MUXUI_DEFAULT_LABELS).filter((key) => !keys.has(key) && !(key in UNREACHED));
  assert.deepEqual(missing, [], 'every key shows its marker');
  assert.deepEqual(Object.keys(UNREACHED).filter((key) => keys.has(key)), [], 'an unreached key that now shows is taken off the list');
  // With the markers taken out, no text or user-facing attribute holds an ASCII word unless an allow-list entry covers it.
  const english = [...new Set(shown.filter(({ text, allowed }) => !allowed && /[A-Za-z]/u.test(strip(text))).map(({ text }) => text))];
  assert.deepEqual(english, [], 'no English text without a label');
  // Punctuation written beside a label stays in English: a text or attribute that holds a marker holds nothing else.
  const beside = [...new Set(shown.filter(({ text }) => /§\w/u.test(text) && strip(text).trim() !== '').map(({ text }) => text))];
  assert.deepEqual(beside, [], 'no text written beside a label');
  const used = new Set(shown.map(({ allowed }) => allowed).filter(Boolean));
  assert.deepEqual(ALLOWED.filter((entry) => !used.has(entry)).map(({ reason }) => reason), [], 'each allow-list entry is still needed');
});

test('a blank label, empty or whitespace, keeps the English default', async () => {
  for (const value of ['', ' ']) {
    const shown = (await renderAll(blanks(value))).map(({ text }) => text);
    const hidden = stringKeys.filter((key) => !(key in UNREACHED) && !shown.some((text) => text.includes(MUXUI_DEFAULT_LABELS[key].trim())));
    assert.deepEqual(hidden, [], JSON.stringify(value));
  }
});
