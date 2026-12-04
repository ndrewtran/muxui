import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A FileTrigger inside a disabled DropZone is disabled with it, whatever its own disabled prop says: Tab skips it, a
// press never opens the picker, and it is announced as disabled. It dims once, with the zone, and under forced colours
// it draws in GrayText at full opacity like the zone. Re-enabling the zone gives the trigger back its own state. Runs in
// every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs); the forced-colour test skips engines without it.

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { DropZone, FileTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const scheme = new URLSearchParams(location.search).get('scheme');
  if (scheme) document.documentElement.dataset.muxuiColorScheme = scheme;
  // Every press that would open the picker clicks the hidden file input first.
  window.inputClicks = 0;
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type === 'file') window.inputClicks += 1;
    return click.call(this);
  };
  window.selections = [];
  const record = (name) => (files) => window.selections.push([name, ...files.map((file) => file.name)]);
  function Scenario() {
    const [disabled, setDisabled] = React.useState(true);
    window.setZoneDisabled = setDisabled;
    // WebKit leaves a native button out of the Tab order unless it has a tabindex.
    return h('div', null,
      h('button', { id: 'before', tabIndex: 0 }, 'Before'),
      h(DropZone, { 'aria-label': 'Upload', disabled },
        h(FileTrigger, { onSelect: record('text') }, 'Choose images'),
        // The zone wins over an explicit disabled={false}.
        h(FileTrigger, { disabled: false, onSelect: record('element') }, h('button', { id: 'browse' }, 'Browse')),
        // A trigger's own disabled still applies once the zone is enabled.
        h(FileTrigger, { disabled: true, onSelect: record('own') }, 'Own disabled')),
      h('button', { id: 'after', tabIndex: 0 }, 'After'));
  }
  createRoot(document.getElementById('root')).render(h(Scenario));
  document.documentElement.dataset.ready = 'true';`;

let server;
before(async () => {
  server = await startServer({
    entries: ['src/overlays.ts'],
    pages: { '/drop-zone-trigger.html': pageShell({ body: '<div id="root"></div>', entry: '/drop-zone-trigger-entry.mjs' }) },
    modules: { '/drop-zone-trigger-entry.mjs': entry },
  });
});
after(async () => {
  await server?.close();
});

async function open(browser, query = '') {
  const page = await browser.newPage();
  page.setDefaultTimeout(5_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${server.url}/drop-zone-trigger.html${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true' && document.querySelectorAll('.muxui-file-trigger').length === 3);
  await awaitFontsAndFrames(page);
  return { page, errors };
}

const zoneDisabled = (page, disabled) => page.evaluate((value) => window.setZoneDisabled(value), disabled)
  .then(() => page.waitForFunction((value) => document.querySelector('.muxui-drop-zone').hasAttribute('data-muxui-state-disabled') === value, disabled));

// What Tab reaches from Before up to After, named by text, or by tag for the zone's own unlabelled drop button.
async function tabOrder(page) {
  await page.locator('#before').focus();
  const reached = [];
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => document.activeElement?.textContent.trim() || document.activeElement?.tagName);
    if (name === 'After') return reached;
    reached.push(name);
  }
  return reached;
}

for (const engine of browserEngines()) {
  test(`a FileTrigger inside a disabled DropZone is disabled with it in ${engine}`, { timeout: 60_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const { page, errors } = await open(browser);
      try {
        const text = page.getByRole('button', { name: 'Choose images' });
        const element = page.locator('#browse');

        assert.deepEqual(await tabOrder(page), [], 'Tab passes over the disabled zone and every trigger in it');
        for (const [name, trigger] of [['Choose images', text], ['Browse', element]]) {
          // The zone's aria-disabled already reaches the accessibility tree, so the button's own disabled state is read too.
          assert.equal(await trigger.evaluate((node) => node.disabled), true, `${name} is itself disabled`);
          assert.equal(await page.getByRole('button', { name, disabled: true }).count(), 1, `${name} is disabled in the accessibility tree`);
          // Programmatic focus and an assistive-technology click are the remaining ways in.
          await trigger.focus();
          await page.keyboard.press('Enter');
          await page.keyboard.press('Space');
          await trigger.evaluate((node) => node.click());
        }
        assert.deepEqual(await page.evaluate(() => [window.inputClicks, window.selections]), [0, []], 'no press opens the picker');

        // The zone carries the dimming; the triggers inside it do not dim again.
        const opacity = () => page.evaluate(() => ({
          zone: getComputedStyle(document.querySelector('.muxui-drop-zone')).opacity,
          triggers: [...document.querySelectorAll('.muxui-file-trigger')].map((node) => getComputedStyle(node).opacity),
        }));
        assert.deepEqual(await opacity(), { zone: '0.45', triggers: ['1', '1', '1'] }, 'the triggers dim once, with the zone');

        await zoneDisabled(page, false);
        assert.deepEqual((await tabOrder(page)).slice(-2), ['Choose images', 'Browse'], 'Tab reaches the enabled triggers and skips the one disabled by its own prop');
        assert.equal(await page.getByRole('button', { name: 'Own disabled', disabled: true }).count(), 1, 'the trigger disabled by its own prop stays disabled');
        assert.deepEqual(await opacity(), { zone: '1', triggers: ['1', '1', '0.45'] }, 'outside a disabled zone only the trigger disabled by its own prop dims');
        const file = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('png') };
        for (const [trigger, key] of [[text, 'Enter'], [element, 'Space']]) {
          await trigger.focus();
          const chooser = page.waitForEvent('filechooser');
          await page.keyboard.press(key);
          await (await chooser).setFiles(file);
        }
        await page.waitForFunction(() => window.selections.length === 2);
        assert.deepEqual(await page.evaluate(() => window.selections), [['text', 'photo.png'], ['element', 'photo.png']]);

        // Disabling the zone again takes the triggers back out.
        await zoneDisabled(page, true);
        assert.deepEqual(await tabOrder(page), [], 'Tab passes over the zone once it is disabled again');
        assert.deepEqual(errors, [], errors.join('\n'));
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  test(`a FileTrigger inside a disabled DropZone takes GrayText at full opacity under forced colours in ${engine}`, { timeout: 60_000, skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    const browser = await launchBrowser(engine);
    try {
      for (const scheme of ['light', 'dark']) {
        const page = await browser.newPage();
        try {
          await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
          await page.goto(`${server.url}/drop-zone-trigger.html?scheme=${scheme}`, { waitUntil: 'load' });
          await page.waitForFunction(() => document.documentElement.dataset.ready === 'true' && document.querySelectorAll('.muxui-file-trigger').length === 3);
          await awaitFontsAndFrames(page);
          const read = await page.evaluate(() => {
            const probe = document.body.appendChild(document.createElement('span'));
            probe.style.color = 'GrayText';
            const grayText = getComputedStyle(probe).color;
            probe.remove();
            // A Mux Button draws its edge as an outline; a native button as a border.
            const [text, element] = [...document.querySelectorAll('.muxui-file-trigger')].slice(0, 2).map((node) => getComputedStyle(node));
            return {
              grayText,
              text: { text: text.color, edge: text.outlineColor, opacity: text.opacity },
              element: { text: element.color, edge: element.borderTopColor, opacity: element.opacity },
            };
          });
          const expected = { text: read.grayText, edge: read.grayText, opacity: '1' };
          assert.deepEqual(read.text, expected, `in ${scheme} the text trigger is GrayText at full opacity`);
          assert.deepEqual(read.element, expected, `in ${scheme} the element trigger is GrayText at full opacity`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  });
}
