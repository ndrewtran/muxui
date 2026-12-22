import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import React, { act } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createDom } from './support/dom.mjs';

const installDom = (markup) => createDom(markup, { globals: ['File', 'Blob', 'FileReader'], layoutStubs: true });

const moduleEnvironment = installDom();
const { Button: AriaButton, UNSTABLE_ToastQueue } = await import('react-aria-components');
const {
  Dialog,
  DropZone,
  FileTrigger,
  Popover,
  PreviewTrigger,
  Toast,
  ToastProvider,
  Tooltip,
  useToast,
} = await import('../src/overlays.ts');
moduleEnvironment.restore();

function closedOverlayTree() {
  return React.createElement(ToastProvider, null,
    React.createElement('div', null,
      React.createElement(DropZone, { 'aria-label': 'Drop files' }),
      React.createElement(FileTrigger, null),
      React.createElement(Dialog, { title: 'Details', trigger: React.createElement('button', null, 'Open dialog') }, 'Dialog body'),
      React.createElement(Popover, { 'aria-label': 'Actions', trigger: React.createElement('button', null, 'Open actions') }, 'Popover body'),
      React.createElement(PreviewTrigger, { 'aria-label': 'Preview', trigger: React.createElement('button', null, 'Show preview') }, 'Preview body'),
      React.createElement(Tooltip, { content: 'Helpful text', trigger: React.createElement('button', null, 'Show help') }),
      React.createElement(Toast, { message: 'Queued after hydration' })));
}

test('R1.4 overlay owners use RAC lifecycle primitives and expose MuxUI names only', async () => {
  const packageRoot = resolve(import.meta.dirname, '..');
  const source = await readFile(resolve(packageRoot, 'src/overlays.ts'), 'utf8');
  const index = await readFile(resolve(packageRoot, 'generated/index.mjs'), 'utf8');
  // The index names the overlay types; tsc declares them in overlays.d.ts, which ships beside it.
  const types = (await Promise.all(['index.d.ts', 'overlays.d.ts'].map((name) => readFile(resolve(packageRoot, 'generated', name), 'utf8')))).join('\n');
  assert.match(source, /from 'react-aria-components'/u);
  assert.match(source, /AriaDropZone|AriaFileTrigger|AriaModalOverlay|AriaPopover|AriaPreviewTrigger|AriaTooltipTrigger|UNSTABLE_ToastRegion/u);
  assert.doesNotMatch(source, /createPortal|document\.addEventListener|window\.setTimeout|setInterval/u);
  assert.doesNotMatch(index, /export .*Modal\b|UNSTABLE_/u);
  assert.doesNotMatch(types, /react-aria-components|react-stately|UNSTABLE_/u);
  for (const name of ['DropZone', 'FileTrigger', 'Dialog', 'Popover', 'PreviewTrigger', 'Toast', 'ToastProvider', 'useToast', 'Tooltip']) assert.match(index, new RegExp(`\\b${name}\\b`));
});

test('R1.4 families are SSR and hydration safe and reject missing accessible content', async () => {
  const server = renderToString(closedOverlayTree());
  assert.match(server, /muxui-drop-zone/u);
  assert.match(server, /muxui-file-trigger/u);
  assert.doesNotMatch(server, /muxui-dialog__backdrop|muxui-popover(?!__trigger)|muxui-preview-trigger|muxui-tooltip|muxui-toast(?!__motion-origin)/u);
  assert.throws(() => renderToString(React.createElement(Dialog, { title: ' ' })), /Dialog requires a title or accessible name/u);
  assert.throws(() => renderToString(React.createElement(Popover, { 'aria-label': ' ', trigger: React.createElement('button', null, 'Open') }, 'Body')), /Popover requires an accessible name/u);
  assert.throws(() => renderToString(React.createElement(PreviewTrigger, { trigger: React.createElement('button', null, 'Preview') }, 'Body')), /PreviewTrigger requires an accessible name/u);
  assert.throws(() => renderToString(React.createElement(Tooltip, { content: '', trigger: React.createElement('button', null, 'Help') })), /Tooltip requires content/u);
  assert.throws(() => renderToString(React.createElement(ToastProvider, null, React.createElement(Toast, { message: '' }))), /Toast requires a message/u);

  const env = installDom(`<div id="root">${server}</div>`);
  let root;
  try {
    await act(async () => { root = hydrateRoot(document.querySelector('#root'), closedOverlayTree()); });
    assert.match(document.body.textContent, /Queued after hydration/u);
    await act(async () => root.unmount());
    await Promise.resolve();
    assert.equal(document.querySelector('.muxui-toast'), null);
  } finally {
    env.restore();
  }
});

test('PreviewTrigger names RAC\'s own non-modal dialog popover and cleans up its portal', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const outerRef = React.createRef();
  try {
    await act(async () => root.render(React.createElement(PreviewTrigger, {
      'aria-label': 'Preview details',
      className: 'custom-preview',
      defaultOpen: true,
      ref: outerRef,
      trigger: React.createElement('button', null, 'Show preview'),
    }, 'Preview body')));

    const outer = document.body.querySelector('.muxui-preview-trigger');
    assert.ok(outer);
    assert.equal(outerRef.current, outer);
    assert.equal(outer.classList.contains('custom-preview'), true);
    const dialogs = document.body.querySelectorAll('[role="dialog"]');
    assert.equal(dialogs.length, 1);
    assert.equal(dialogs[0], outer);
    assert.equal(outer.getAttribute('aria-label'), 'Preview details');
    assert.equal(outer.hasAttribute('aria-modal'), false);
    const content = outer.querySelector('.muxui-preview-trigger__content');
    assert.ok(content);
    assert.equal(content.hasAttribute('role'), false);
    assert.equal(content.textContent, 'Preview body');
    assert.equal(document.body.querySelector('[data-testid="underlay"]'), null);

    await act(async () => root.render(React.createElement(PreviewTrigger, {
      'aria-labelledby': 'preview-heading',
      defaultOpen: true,
      trigger: React.createElement('button', null, 'Show preview'),
    }, React.createElement('h2', { id: 'preview-heading' }, 'Preview heading'))));
    const labelledDialog = document.body.querySelector('[role="dialog"]');
    assert.equal(labelledDialog.classList.contains('muxui-preview-trigger'), true);
    assert.equal(labelledDialog.getAttribute('aria-labelledby'), 'preview-heading');
    assert.equal(labelledDialog.hasAttribute('aria-label'), false);

    await act(async () => root.unmount());
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);
    assert.equal(document.body.querySelector('[role="dialog"]'), null);
  } finally {
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});

test('Dialog and Toast close controls use decorative Lucide X icons', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  try {
    await act(async () => root.render(React.createElement(ToastProvider, null,
      React.createElement(CaptureManager),
      React.createElement(Dialog, { title: 'Details', defaultOpen: true }, 'Dialog body'))));
    const dialogClose = document.body.querySelector('.muxui-dialog__close');
    assert.ok(dialogClose);
    assert.equal(dialogClose.getAttribute('aria-label'), 'Close dialog');
    assert.equal(dialogClose.querySelector('svg')?.classList.contains('lucide-x'), true);
    assert.equal(dialogClose.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
    assert.equal(dialogClose.querySelector('svg')?.getAttribute('focusable'), 'false');

    await act(async () => manager.add('Saved', { duration: 60000 }));
    const toastDismiss = document.body.querySelector('.muxui-toast__dismiss');
    assert.ok(toastDismiss);
    assert.equal(toastDismiss.getAttribute('aria-label'), 'Dismiss notification');
    assert.equal(toastDismiss.querySelector('svg')?.classList.contains('lucide-x'), true);
    assert.equal(toastDismiss.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
    assert.equal(toastDismiss.querySelector('svg')?.getAttribute('focusable'), 'false');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Dialog dismissable false rejects trigger toggles after opening', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const changes = [];
  try {
    await act(async () => root.render(React.createElement(Dialog, {
      title: 'Details',
      dismissable: false,
      onOpenChange: (open) => changes.push(open),
      trigger: React.createElement('button', { id: 'dialog-trigger' }, 'Open dialog'),
    }, 'Dialog body')));
    const trigger = document.querySelector('#dialog-trigger');
    await act(async () => trigger.click());
    assert.ok(document.body.querySelector('.muxui-dialog'));
    assert.deepEqual(changes, [true]);
    await act(async () => trigger.click());
    assert.ok(document.body.querySelector('.muxui-dialog'));
    assert.deepEqual(changes, [true]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Dialog dismissable false still closes through explicit close actions', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const changes = [];
  const dialog = (props) => React.createElement(Dialog, {
    title: 'Confirm',
    dismissable: false,
    onOpenChange: (open) => changes.push(open),
    actions: React.createElement(AriaButton, { slot: 'close', id: 'close-action' }, 'OK'),
    ...props,
  }, 'Dialog body');
  const pressEscape = () => document.body.querySelector('.muxui-dialog').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  try {
    // Uncontrolled with a trigger: Escape and the trigger toggle are rejected,
    // but the close-slot action closes it.
    await act(async () => root.render(dialog({ trigger: React.createElement('button', { id: 'dialog-trigger' }, 'Open') })));
    await act(async () => document.querySelector('#dialog-trigger').click());
    assert.ok(document.body.querySelector('.muxui-dialog'));
    await act(async () => pressEscape());
    await act(async () => document.querySelector('#dialog-trigger').click());
    assert.ok(document.body.querySelector('.muxui-dialog'));
    assert.deepEqual(changes, [true]);
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [true, false]);
    assert.equal(document.body.querySelector('[role="dialog"]'), null);

    // Uncontrolled without a trigger.
    changes.length = 0;
    await act(async () => root.render(dialog({ key: 'standalone', defaultOpen: true })));
    await act(async () => pressEscape());
    assert.ok(document.body.querySelector('.muxui-dialog'));
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [false]);
    assert.equal(document.body.querySelector('[role="dialog"]'), null);

    // Controlled: the owner receives the explicit close request and decides.
    changes.length = 0;
    await act(async () => root.render(dialog({ key: 'controlled', open: true })));
    await act(async () => pressEscape());
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [false]);
    assert.ok(document.body.querySelector('.muxui-dialog'), 'a controlled owner keeps it open by not updating open');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.4 label guards reject empty hosts, fragments, and arrays while preserving valid labels', () => {
  for (const empty of [React.createElement('span'), React.createElement(React.Fragment), []]) {
    assert.throws(() => renderToString(React.createElement(Dialog, { title: empty })), /Dialog requires a title or accessible name/u);
    assert.throws(() => renderToString(React.createElement(Tooltip, { content: empty, trigger: React.createElement('button', null, 'Help') })), /Tooltip requires content/u);
    assert.throws(() => renderToString(React.createElement(ToastProvider, null, React.createElement(Toast, { message: empty }))), /Toast requires a message/u);
  }
  assert.doesNotThrow(() => renderToString(React.createElement(Dialog, { title: 0 })));
  assert.doesNotThrow(() => renderToString(React.createElement(Dialog, { title: React.createElement('span', { 'aria-label': 'Details' }) })));
  function CustomTitle() { return React.createElement('span', null, 'Custom title'); }
  assert.doesNotThrow(() => renderToString(React.createElement(Dialog, { title: React.createElement(CustomTitle) })));
});

test('DropZone and FileTrigger normalize browser inputs to Mux UI-owned values', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const drops = [];
  const activations = [];
  const selections = [];
  try {
    await act(async () => root.render(React.createElement(DropZone, { 'aria-label': 'Upload', onDrop: (event) => drops.push(event), onActivate: (event) => activations.push(event) }, 'Drop here')));
    const pasteTarget = host.querySelector('.muxui-drop-zone button');
    await act(async () => pasteTarget.focus());
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        types: ['text/plain'],
        items: [{ kind: 'string', type: 'text/plain' }],
        getData: (type) => type === 'text/plain' ? 'MuxUI clipboard text' : '',
      },
    });
    await act(async () => document.dispatchEvent(pasteEvent));
    assert.equal(drops.length, 1);
    assert.notEqual(drops[0], pasteEvent);
    assert.deepEqual(Object.keys(drops[0]).sort(), ['dropOperation', 'items', 'type', 'x', 'y']);
    assert.deepEqual({ type: drops[0].type, x: drops[0].x, y: drops[0].y, dropOperation: drops[0].dropOperation }, { type: 'drop', x: 0, y: 0, dropOperation: 'copy' });
    assert.equal(drops[0].items[0].kind, 'text');
    assert.deepEqual([...drops[0].items[0].types], ['text/plain']);
    assert.equal(await drops[0].items[0].getText('text/plain'), 'MuxUI clipboard text');
    const dropButton = host.querySelector('.muxui-drop-zone button');
    await act(async () => dropButton.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
    assert.deepEqual(activations, [{ type: 'activate', x: 0, y: 0 }]);

    await act(async () => root.render(React.createElement(FileTrigger, {
      acceptedFileTypes: ['.txt', 'text/plain'],
      allowsMultiple: true,
      acceptDirectory: true,
      onSelect: (files) => selections.push(files),
    }, 'Choose files')));
    const input = host.querySelector('input[type="file"]');
    assert.equal(input.getAttribute('accept'), '.txt,text/plain');
    assert.equal(input.multiple, true);
    assert.equal(input.getAttribute('webkitdirectory'), '');
    assert.ok(host.querySelector('.muxui-file-trigger'));
    const file = new File(['fixture'], 'fixture.txt', { type: 'text/plain' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    Object.defineProperty(input, 'files', { configurable: true, value: null });
    await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
    assert.equal(Array.isArray(selections[0]), true);
    assert.deepEqual(selections[0], [file]);
    assert.deepEqual(selections[1], []);
    // Native picker cancellation has no change event and therefore no callback.
    assert.equal(selections.length, 2);
    await act(async () => root.render(React.createElement(FileTrigger, {
      disabled: true,
      onSelect: (files) => selections.push(files),
    }, 'Choose files')));
    const disabledInput = host.querySelector('input[type="file"]');
    Object.defineProperty(disabledInput, 'files', { configurable: true, value: [file] });
    await act(async () => disabledInput.dispatchEvent(new Event('change', { bubbles: true })));
    assert.equal(selections.length, 2);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('a disabled DropZone disables the FileTrigger inside it in server markup, through an enabled zone too', () => {
  const h = React.createElement;
  const markup = renderToString(h(DropZone, { 'aria-label': 'Upload', disabled: true },
    h(FileTrigger, null, 'Choose files'),
    h(DropZone, { 'aria-label': 'Inner upload' }, h(FileTrigger, null, h('div', { role: 'button', tabIndex: 0 }, 'Browse')))));
  const trigger = (tag) => markup.match(new RegExp(`<${tag}[^>]*class="[^"]*muxui-file-trigger[^"]*"[^>]*>`, 'u'))?.[0] ?? '';
  assert.match(trigger('button'), /\sdisabled=""/u);
  assert.match(trigger('div'), /\saria-disabled="true"/u);
  assert.match(trigger('div'), /\stabindex="-1"/u);
});

test('DropZone root carries aria-disabled only while disabled', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const activations = [];
  try {
    await act(async () => root.render(React.createElement(DropZone, { 'aria-label': 'Upload', disabled: true, onActivate: (event) => activations.push(event) }, 'Drop here')));
    const dropZone = host.querySelector('.muxui-drop-zone');
    assert.ok(dropZone);
    assert.equal(dropZone.getAttribute('data-muxui-state-disabled'), 'true');
    assert.equal(dropZone.getAttribute('aria-disabled'), 'true');
    const dropButton = dropZone.querySelector('button');
    await act(async () => dropButton.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
    assert.deepEqual(activations, []);

    await act(async () => root.render(React.createElement(DropZone, { 'aria-label': 'Upload' }, 'Drop here')));
    assert.equal(dropZone.getAttribute('data-muxui-state-disabled'), null);
    assert.equal(dropZone.hasAttribute('aria-disabled'), false);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('DropZone names its drop button from aria-label or aria-labelledby, with no empty or dangling reference', async () => {
  const cases = [
    [{}, undefined],
    [{ 'aria-label': 'Upload' }, undefined],
    [{ 'aria-labelledby': 'hint' }, ['self', 'hint']],
    [{ 'aria-label': 'Upload', 'aria-labelledby': 'hint' }, ['self', 'hint']],
    // An empty or blank aria-labelledby names nothing, so it adds no self-reference.
    [{ 'aria-labelledby': '' }, undefined],
    [{ 'aria-label': 'Upload', 'aria-labelledby': ' \t ' }, undefined],
  ];
  const tree = (props) => React.createElement('div', null, React.createElement('span', { id: 'hint' }, 'Images only'), React.createElement(DropZone, props, 'Drop here'));
  const references = (button) => {
    const value = button.getAttribute('aria-labelledby');
    return value === null ? undefined : value.split(' ').map((id) => id === button.id ? 'self' : id);
  };
  for (const [props, expected] of cases) {
    const label = JSON.stringify(props);
    // The server cannot know whether a label slot will render, so it must not point at one that never does.
    const server = installDom(`<div id="root">${renderToString(tree(props))}</div>`);
    try {
      assert.deepEqual(references(document.querySelector('.muxui-drop-zone button')), expected, `${label} in server markup`);
    } finally {
      server.restore();
    }
    const env = installDom();
    const root = createRoot(document.querySelector('#root'));
    try {
      await act(async () => root.render(tree(props)));
      assert.deepEqual(references(document.querySelector('.muxui-drop-zone button')), expected, `${label} in the client DOM`);
    } finally {
      await act(async () => root.unmount());
      env.restore();
    }
  }
});

// DropZone's onActivate identifies RAC's drop button by this structure.
test('React Aria DropZone keeps its hidden drop button as the root\'s first grandchild', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  try {
    await act(async () => root.render(React.createElement(DropZone, { 'aria-label': 'Upload' }, React.createElement('button', { id: 'consumer' }, 'Browse'))));
    const dropZone = host.querySelector('.muxui-drop-zone');
    const wrapper = dropZone.firstElementChild;
    const dropButton = wrapper?.firstElementChild;
    const message = 'React Aria DropZone no longer renders <root><VisuallyHidden><button/></VisuallyHidden>...</root>; update DropZone\'s onActivate target check in src/overlays.ts';
    assert.equal(dropButton?.tagName, 'BUTTON', message);
    assert.equal(wrapper.childElementCount, 1, message);
    assert.equal(wrapper.contains(host.querySelector('#consumer')), false, message);
    assert.equal(dropButton.getAttribute('aria-label'), 'Upload', message);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('DropZone activates only from its own drop button, not from a nested FileTrigger', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const activations = [];
  try {
    await act(async () => root.render(React.createElement(DropZone, { 'aria-label': 'Upload', onActivate: (event) => activations.push(event) },
      'Drop here or ',
      React.createElement(FileTrigger, { onSelect: () => {} }, React.createElement('button', { id: 'browse' }, 'Browse')))));
    const browse = host.querySelector('#browse');
    const input = host.querySelector('input[type="file"]');
    let pickerOpens = 0;
    input.addEventListener('click', () => { pickerOpens += 1; });

    // Keyboard press: the button click and FileTrigger's programmatic input click.
    await act(async () => browse.focus());
    await act(async () => {
      browse.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      browse.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    // Mouse press.
    await act(async () => {
      browse.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', detail: 1 }));
      browse.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', detail: 1 }));
      browse.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, detail: 1 }));
    });
    assert.equal(pickerOpens, 2, 'both presses open the file picker');
    assert.deepEqual(activations, []);

    const dropButton = host.querySelector('.muxui-drop-zone > :first-child > button');
    await act(async () => dropButton.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })));
    assert.equal(activations.length, 1);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Popover dismissable false prevents Escape and outside-press dismissal', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  try {
    await act(async () => root.render(React.createElement(Popover, {
      'aria-label': 'Actions',
      trigger: React.createElement('button', null, 'Open actions'),
      defaultOpen: true,
      dismissable: false,
    }, 'Popover body')));
    const popover = document.body.querySelector('.muxui-popover');
    assert.ok(popover);

    await act(async () => {
      popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    assert.ok(document.body.querySelector('.muxui-popover'));

    await act(async () => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    assert.ok(document.body.querySelector('.muxui-popover'));
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Popover dismissable false rejects hidden dismiss buttons and trigger toggles', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const changes = [];
  const popover = (props) => React.createElement(Popover, {
    'aria-label': 'Actions',
    trigger: React.createElement('button', { id: 'popover-trigger' }, 'Open actions'),
    dismissable: false,
    onOpenChange: (open) => changes.push(open),
    ...props,
  }, 'Popover body');
  try {
    await act(async () => root.render(popover({ defaultOpen: true })));
    const dismissButtons = [...document.body.querySelectorAll('.muxui-popover__positioner button')].filter((button) => button.getAttribute('aria-label') === 'Dismiss');
    assert.equal(dismissButtons.length, 2, 'RAC renders its visually hidden dismiss buttons');
    for (const button of dismissButtons) await act(async () => button.click());
    assert.ok(document.body.querySelector('.muxui-popover'));
    assert.deepEqual(changes, []);

    await act(async () => root.render(popover({ key: 'non-modal', modal: false })));
    const trigger = document.querySelector('#popover-trigger');
    await act(async () => trigger.click());
    assert.ok(document.body.querySelector('.muxui-popover'));
    await act(async () => trigger.click());
    await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    assert.ok(document.body.querySelector('.muxui-popover'));
    assert.deepEqual(changes, [true]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('Popover dismissable false still closes through a close-slot button in its content', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const { Button: MuxUIButton } = await import('../src/button.ts');
  const changes = [];
  const popover = (props, closeButton = React.createElement(AriaButton, { slot: 'close', id: 'close-action' }, 'Done')) => React.createElement(Popover, {
    'aria-label': 'Actions',
    trigger: React.createElement('button', { id: 'popover-trigger' }, 'Open actions'),
    dismissable: false,
    onOpenChange: (open) => changes.push(open),
    ...props,
  }, React.createElement('button', { id: 'plain-action' }, 'Plain'), closeButton);
  const pressEscape = () => document.body.querySelector('.muxui-popover').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  try {
    // Uncontrolled: accidental dismissal is rejected, the close slot closes it.
    await act(async () => root.render(popover({})));
    await act(async () => document.querySelector('#popover-trigger').click());
    await act(async () => pressEscape());
    await act(async () => document.querySelector('#plain-action').click());
    assert.ok(document.body.querySelector('.muxui-popover'));
    assert.deepEqual(changes, [true]);
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [true, false]);
    assert.equal(document.body.querySelector('.muxui-popover'), null);

    // A MuxUI Button in the close slot works the same way, in non-modal mode too.
    changes.length = 0;
    await act(async () => root.render(popover({ key: 'mux', modal: false, defaultOpen: true }, React.createElement(MuxUIButton, { slot: 'close', id: 'close-action' }, 'Done'))));
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [false]);
    assert.equal(document.body.querySelector('.muxui-popover'), null);

    // Controlled: the owner receives the explicit close request and decides.
    changes.length = 0;
    await act(async () => root.render(popover({ key: 'controlled', open: true })));
    await act(async () => pressEscape());
    await act(async () => document.querySelector('#close-action').click());
    assert.deepEqual(changes, [false]);
    assert.ok(document.body.querySelector('.muxui-popover'), 'a controlled owner keeps it open by not updating open');
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('R1.4 overlay geometry accepts only the bounded Mux contract', () => {
  const trigger = React.createElement('button', null, 'Open');
  assert.throws(() => renderToString(React.createElement(Popover, { 'aria-label': 'Actions', trigger, offset: Number.NaN }, 'Body')), TypeError);
  assert.throws(() => renderToString(React.createElement(Popover, { 'aria-label': 'Actions', trigger, placement: 'left' }, 'Body')), TypeError);
  assert.throws(() => renderToString(React.createElement(Popover, { 'aria-label': 'Actions', trigger, shouldFlip: 'yes' }, 'Body')), TypeError);
  assert.throws(() => renderToString(React.createElement(Popover, { 'aria-label': 'Actions', trigger, containerPadding: -1 }, 'Body')), TypeError);
  assert.throws(() => renderToString(React.createElement(PreviewTrigger, { 'aria-label': 'Preview', trigger, delay: -1 }, 'Body')), TypeError);
  assert.throws(() => renderToString(React.createElement(Tooltip, { trigger, content: 'Help', crossOffset: Infinity })), TypeError);
  assert.throws(() => renderToString(React.createElement(ToastProvider, { maxVisible: Number.NaN })), TypeError);
  assert.throws(() => renderToString(React.createElement(ToastProvider, { placement: 'middle' })), TypeError);
  assert.doesNotThrow(() => renderToString(React.createElement(Popover, {
    'aria-label': 'Actions', trigger, placement: 'start', offset: 0, crossOffset: -2, shouldFlip: false, containerPadding: 0,
  }, 'Body')));
});

test('timed overlays mask and cancel disabled interactions without disabling triggers', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const changes = [];
  const previewTrigger = (props = {}) => React.createElement(PreviewTrigger, {
    'aria-label': 'Preview', trigger: React.createElement('button', { id: 'preview-trigger' }, 'Preview'), onOpenChange: (open) => changes.push(open), ...props,
  }, 'Preview body');
  try {
    await act(async () => root.render(previewTrigger()));
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);
    const openTrigger = document.querySelector('#preview-trigger');
    await act(async () => openTrigger.focus());
    assert.equal(document.activeElement, openTrigger);
    await act(async () => root.render(previewTrigger({ disabled: true })));
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);
    assert.deepEqual(changes, [false]);
    const disabledTrigger = document.querySelector('#preview-trigger');
    assert.equal(document.activeElement, disabledTrigger);
    assert.equal(disabledTrigger.disabled, false);
    assert.equal(disabledTrigger.hasAttribute('aria-disabled'), false, 'the working trigger is not announced as disabled');
    assert.equal(disabledTrigger.hasAttribute('data-muxui-state-disabled'), false);
    act(() => disabledTrigger.focus());
    assert.equal(document.activeElement, disabledTrigger);

    await act(async () => root.render(previewTrigger({ defaultOpen: true })));
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);
    await act(async () => root.render(previewTrigger({ delay: 100 })));
    const pendingTrigger = document.querySelector('#preview-trigger');
    await act(async () => {
      pendingTrigger.blur();
      pendingTrigger.focus();
    });
    await act(async () => root.render(previewTrigger({ delay: 100, disabled: true })));
    assert.deepEqual(changes, [false, false]);
    await act(async () => root.render(previewTrigger({ delay: 100 })));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 125)));
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);

    const controlledChanges = [];
    const controlled = (disabled) => React.createElement(PreviewTrigger, {
      key: 'controlled', 'aria-label': 'Controlled preview', open: true, disabled, trigger: React.createElement('button', { id: 'controlled-preview' }, 'Preview'), onOpenChange: (open) => controlledChanges.push(open),
    }, 'Preview body');
    await act(async () => root.render(controlled(false)));
    assert.ok(document.body.querySelector('.muxui-preview-trigger'));
    await act(async () => root.render(controlled(true)));
    assert.equal(document.body.querySelector('.muxui-preview-trigger'), null);
    assert.deepEqual(controlledChanges, [false]);
    await act(async () => root.render(controlled(true)));
    assert.deepEqual(controlledChanges, [false]);
    await act(async () => root.render(controlled(false)));
    assert.ok(document.body.querySelector('.muxui-preview-trigger'));

    const tooltipChanges = [];
    const tooltip = (disabled) => React.createElement(Tooltip, {
      content: 'Helpful text', disabled, trigger: React.createElement('button', { id: 'tooltip-trigger' }, 'Help'), onOpenChange: (open) => tooltipChanges.push(open),
    });
    await act(async () => root.render(tooltip(false)));
    const tooltipTrigger = document.querySelector('#tooltip-trigger');
    await act(async () => tooltipTrigger.focus());
    assert.equal(document.activeElement, tooltipTrigger);
    await act(async () => root.render(tooltip(true)));
    assert.equal(document.activeElement, document.querySelector('#tooltip-trigger'));
    assert.equal(document.querySelector('#tooltip-trigger').hasAttribute('aria-disabled'), false);
    assert.equal(document.querySelector('#tooltip-trigger').hasAttribute('data-muxui-state-disabled'), false);
    assert.equal(document.querySelector('#tooltip-trigger').disabled, false);
    assert.deepEqual(tooltipChanges, [true, false]);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('ToastProvider pauses auto-dismiss timers before clearing on teardown', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const originalPauseAll = UNSTABLE_ToastQueue.prototype.pauseAll;
  const originalClear = UNSTABLE_ToastQueue.prototype.clear;
  const calls = [];
  UNSTABLE_ToastQueue.prototype.pauseAll = function pauseAll(...args) {
    calls.push('pauseAll');
    return originalPauseAll.apply(this, args);
  };
  UNSTABLE_ToastQueue.prototype.clear = function clear(...args) {
    calls.push('clear');
    return originalClear.apply(this, args);
  };
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  try {
    await act(async () => root.render(React.createElement(ToastProvider, null, React.createElement(CaptureManager))));
    await act(async () => manager.add('Pending teardown', { duration: 60000 }));
    assert.ok(document.body.querySelector('.muxui-toast'));
    await act(async () => root.unmount());
    await Promise.resolve();
    assert.deepEqual(calls.slice(-2), ['pauseAll', 'clear']);
  } finally {
    UNSTABLE_ToastQueue.prototype.pauseAll = originalPauseAll;
    UNSTABLE_ToastQueue.prototype.clear = originalClear;
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});

test('Toast rejects maxVisible below one and durations setTimeout cannot honor', async () => {
  for (const maxVisible of [0, 0.5, -1, Number.NaN, Infinity]) {
    assert.throws(() => renderToString(React.createElement(ToastProvider, { maxVisible })), TypeError, `maxVisible ${maxVisible}`);
  }
  assert.doesNotThrow(() => renderToString(React.createElement(ToastProvider, { maxVisible: 1.5 })));
  for (const duration of [-1, Number.NaN, Infinity, 2 ** 31]) {
    assert.throws(() => renderToString(React.createElement(ToastProvider, null, React.createElement(Toast, { message: 'Saved', duration }))), TypeError, `duration ${duration}`);
  }
  assert.doesNotThrow(() => renderToString(React.createElement(ToastProvider, null, React.createElement(Toast, { message: 'Saved', duration: 2 ** 31 - 1 }))));

  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let manager;
  let dismissed = 0;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  try {
    await act(async () => root.render(React.createElement(ToastProvider, { maxVisible: 1 }, React.createElement(CaptureManager))));
    assert.throws(() => manager.add('Saved', { duration: Infinity }), /Toast duration must be finite/u);
    assert.throws(() => manager.add('Saved', { duration: 2 ** 31 }), /Toast duration must not exceed/u);
    assert.equal(document.body.querySelector('.muxui-toast'), null);
    await act(async () => manager.add('Visible toast', { duration: 25, onDismiss: () => { dismissed += 1; } }));
    assert.ok(document.body.querySelector('.muxui-toast'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    assert.equal(dismissed, 1);
    assert.equal(document.body.querySelector('.muxui-toast'), null);
  } finally {
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});

test('title-less useToast notifications have an accessible RAC name', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  try {
    await act(async () => root.render(React.createElement(ToastProvider, null, React.createElement(CaptureManager))));
    await act(async () => manager.add('Saved', { duration: 60000 }));
    const toast = document.body.querySelector('.muxui-toast');
    assert.ok(toast);
    assert.equal(toast.getAttribute('role'), 'alertdialog');
    const labelledBy = toast.getAttribute('aria-labelledby');
    assert.ok(labelledBy);
    const title = document.getElementById(labelledBy);
    assert.ok(title);
    assert.equal(title.classList.contains('muxui-toast__title-fallback'), true);
    assert.equal(title.textContent, 'Notification');
    const content = toast.querySelector('.muxui-toast__content');
    const dismiss = toast.querySelector('.muxui-toast__dismiss');
    assert.ok(content);
    assert.ok(dismiss);
    assert.equal(content.parentElement, toast);
    assert.equal(dismiss.parentElement, toast);
    assert.equal(content.contains(dismiss), false);
    assert.equal(dismiss.getAttribute('aria-label'), 'Dismiss notification');
    assert.equal(dismiss.querySelector('svg')?.classList.contains('lucide-x'), true);
    assert.equal(dismiss.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
    assert.equal(dismiss.querySelector('svg')?.getAttribute('focusable'), 'false');
    const styles = await readFile(resolve(import.meta.dirname, '../generated/styles.css'), 'utf8');
    assert.match(styles, /:where\([\s\S]*\.muxui-toast__dismiss[\s\S]*border:\s*0;[\s\S]*outline:\s*1px solid transparent;[\s\S]*appearance:\s*none;/u);
    assert.match(styles, /\.muxui-toast__dismiss\s*\{[^}]*aspect-ratio:\s*1;[\s\S]*min-height:\s*auto;[\s\S]*padding:\s*var\(--muxui-semantic-layout-inset-tight\);[\s\S]*border-radius:\s*var\(--muxui-semantic-shape-option-radius\)/u);
    assert.match(styles, /\.muxui-dialog__close\s*\{[^}]*aspect-ratio:\s*1;[\s\S]*min-height:\s*auto;[\s\S]*padding:\s*var\(--muxui-semantic-layout-inset-tight\);[\s\S]*border-radius:\s*var\(--muxui-semantic-shape-option-radius\)/u);
    assert.match(styles, /\.muxui-toast\s*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto/u);
    assert.match(styles, /\.muxui-toast__content\s*\{[^}]*display:\s*grid/u);
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test('declarative Toast teardown cancels its timer without settling onDismiss', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const activeTimers = new Set();
  globalThis.setTimeout = (...args) => {
    const handle = originalSetTimeout(...args);
    activeTimers.add(handle);
    return handle;
  };
  globalThis.clearTimeout = (handle) => {
    activeTimers.delete(handle);
    return originalClearTimeout(handle);
  };
  let dismissed = 0;
  try {
    await act(async () => root.render(
      React.createElement(React.StrictMode, null,
        React.createElement(ToastProvider, null,
          React.createElement(Toast, { message: 'Declarative toast', duration: 60000, onDismiss: () => { dismissed += 1; } }))
      )
    ));
    await Promise.resolve();
    assert.equal(dismissed, 0);
    assert.equal(activeTimers.size, 1);
    const toast = document.body.querySelector('.muxui-toast');
    assert.ok(toast);
    assert.equal(toast.getAttribute('role'), 'alertdialog');
    const labelledBy = toast.getAttribute('aria-labelledby');
    assert.ok(labelledBy);
    const title = document.getElementById(labelledBy);
    assert.ok(title);
    assert.equal(title.classList.contains('muxui-toast__title-fallback'), true);
    assert.equal(title.textContent, 'Notification');

    await act(async () => root.unmount());
    await Promise.resolve();
    assert.equal(activeTimers.size, 0);
    assert.equal(dismissed, 0);
    assert.equal(document.body.querySelector('.muxui-toast'), null);
  } finally {
    for (const handle of activeTimers) originalClearTimeout(handle);
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});

test('Toast keeps one stable MuxUI manager and settles accepted dismissals once', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  let manager;
  function CaptureManager() {
    manager = useToast();
    return null;
  }
  let dismissed = 0;
  try {
    await act(async () => root.render(React.createElement(React.StrictMode, null,
      React.createElement(ToastProvider, null, React.createElement(CaptureManager)))));
    await Promise.resolve();
    assert.ok(manager);
    assert.throws(() => manager.add('   '), /Toast requires a message/u);
    let firstKey;
    await act(async () => { firstKey = manager.add('Saved', { title: 'Complete', duration: 60000, onDismiss: () => { dismissed += 1; } }); });
    const toast = document.body.querySelector('.muxui-toast');
    assert.ok(toast);
    assert.equal(toast.getAttribute('role'), 'alertdialog');
    assert.match(toast.textContent, /Complete.*Saved/u);
    assert.ok(toast.querySelector('[role="alert"]'));
    await act(async () => manager.remove(firstKey));
    await act(async () => manager.remove(firstKey));
    assert.equal(dismissed, 1);

    await act(async () => { manager.add('Pending teardown', { duration: 60000, onDismiss: () => { dismissed += 1; } }); });
    await act(async () => { root.unmount(); await Promise.resolve(); });
    await Promise.resolve();
    assert.equal(dismissed, 1);
    assert.equal(document.body.querySelector('.muxui-toast'), null);
  } finally {
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});

test('declarative Toast updates in place across parent renders without re-enqueueing', async () => {
  const env = installDom();
  const host = document.querySelector('#root');
  const root = createRoot(host);
  const originalSetTimeout = globalThis.setTimeout;
  let toastTimers = 0;
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay > 50000) toastTimers += 1;
    return originalSetTimeout(callback, delay, ...args);
  };
  const dismissals = [];
  let rerender;
  function Parent() {
    const [count, setCount] = React.useState(0);
    rerender = () => setCount((value) => value + 1);
    // Inline callbacks and JSX get a new identity on every render.
    return React.createElement(Toast, {
      message: React.createElement('strong', null, count < 2 ? 'Saved' : 'Saved again'),
      title: 'Status',
      duration: 60000,
      onDismiss: () => dismissals.push(count),
    });
  }
  try {
    await act(async () => root.render(React.createElement(ToastProvider, null, React.createElement(Parent))));
    const toast = document.body.querySelector('.muxui-toast');
    assert.ok(toast);
    const timersAfterMount = toastTimers;
    const alert = toast.querySelector('[role="alert"]');
    const mutations = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(toast, { childList: true, subtree: true, characterData: true });
    await act(async () => rerender());
    await act(async () => { await Promise.resolve(); });
    assert.equal(document.body.querySelector('.muxui-toast'), toast, 'the same toast node stays mounted');
    assert.equal(toast.querySelector('[role="alert"]'), alert);
    assert.equal(document.body.querySelectorAll('.muxui-toast').length, 1);
    assert.deepEqual(mutations.filter((record) => record.type !== 'attributes'), [], 'unchanged content produces no child-list or character-data mutations');
    assert.equal(toastTimers, timersAfterMount, 'the auto-dismiss timer is not reset');

    await act(async () => rerender());
    await act(async () => { await Promise.resolve(); });
    observer.disconnect();
    assert.equal(document.body.querySelector('.muxui-toast'), toast);
    assert.match(toast.textContent, /Saved again/u, 'new content updates in place');
    assert.equal(toastTimers, timersAfterMount);

    await act(async () => toast.querySelector('.muxui-toast__dismiss').click());
    assert.deepEqual(dismissals, [2], 'the latest onDismiss settles once');
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    if (host.isConnected && host.hasChildNodes()) await act(async () => root.unmount());
    env.restore();
  }
});
