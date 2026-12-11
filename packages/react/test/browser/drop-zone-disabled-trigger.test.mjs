import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, holdFileChooserInterception, launchBrowser, pageShell, startServer } from './harness.mjs';

// A FileTrigger inside a disabled DropZone, or inside an enabled zone within a disabled one, is disabled with it,
// whatever its own disabled prop says: Tab skips it, whatever its child, a press never opens the picker, and it is
// announced as disabled. It dims once, with the zone, and under forced colours a disabled DropZone and a disabled
// FileTrigger, in a zone or not, draw in GrayText at full opacity, so they read as disabled beside an enabled zone and
// trigger. Re-enabling the zone gives each trigger back its own state. Runs in every engine named by
// MUXUI_BROWSER_ENGINES (see harness.mjs); the forced-colour test skips engines without it. Each Mux UI scheme runs
// under the matching system palette, so GrayText is read in both.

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
        h(FileTrigger, { disabled: false, onSelect: record('element') }, h('button', null, 'Browse')),
        // A trigger's own disabled still applies once the zone is enabled.
        h(FileTrigger, { disabled: true, onSelect: record('own') }, 'Own disabled'),
        // Elements focusable by their own tabIndex or href.
        h(FileTrigger, { onSelect: record('div') }, h('div', { role: 'button', tabIndex: 0 }, 'Div trigger')),
        h(FileTrigger, { onSelect: record('link') }, h('a', { href: '#link' }, 'Link trigger')),
        // An enabled zone inside a disabled one still takes drops, but its trigger follows the outer zone.
        h(DropZone, { 'aria-label': 'Inner upload' },
          h(FileTrigger, { onSelect: record('nested') }, 'Nested images'))),
      h('button', { id: 'after', tabIndex: 0 }, 'After'),
      h(FileTrigger, { disabled: true }, h('button', null, 'Standalone disabled')),
      h(FileTrigger, null, h('button', null, 'Standalone enabled')),
      // An enabled zone, after After so the Tab walks never reach it, for the forced-colour contrast.
      h(DropZone, { 'aria-label': 'Enabled upload' }, 'Drop files here'));
  }
  createRoot(document.getElementById('root')).render(h(Scenario));
  document.documentElement.dataset.ready = 'true';`;

const triggerCount = 8;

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

// The outer zone renders first, and every trigger in a zone is a descendant of it.
async function open(browser, { query = '', media } = {}) {
  const page = await browser.newPage();
  page.setDefaultTimeout(5_000);
  // Emulate before loading, so a trigger's colour transition does not run while it is read.
  if (media) await page.emulateMedia(media);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${server.url}/drop-zone-trigger.html${query}`, { waitUntil: 'load' });
  await page.waitForFunction((count) => document.documentElement.dataset.ready === 'true' && document.querySelectorAll('.muxui-file-trigger').length === count, triggerCount);
  await awaitFontsAndFrames(page);
  return { page, errors };
}

const zoneDisabled = (page, disabled) => page.evaluate((value) => window.setZoneDisabled(value), disabled)
  .then(() => page.waitForFunction((value) => document.querySelector('.muxui-drop-zone').hasAttribute('data-muxui-state-disabled') === value, disabled));

// What Tab reaches from Before up to After, named by text, or by tag for a zone's own unlabelled drop button.
async function tabOrder(page) {
  await page.locator('#before').focus();
  const reached = [];
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    const name = await page.evaluate(() => document.activeElement?.textContent.trim() || document.activeElement?.tagName);
    if (name === 'After') return reached;
    reached.push(name);
  }
  return reached;
}

// Each trigger's computed opacity, keyed by its text.
const opacities = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.muxui-drop-zone .muxui-file-trigger')]
  .map((node) => [node.textContent.trim(), getComputedStyle(node).opacity])));

for (const engine of browserEngines()) {
  test(`a FileTrigger inside a disabled DropZone is disabled with it in ${engine}`, { timeout: 60_000 }, async () => {
    const browser = await launchBrowser(engine);
    try {
      const { page, errors } = await open(browser);
      try {
        const byText = (name) => page.locator('.muxui-drop-zone .muxui-file-trigger').filter({ hasText: name });

        // The inner zone is enabled, so only its own drop button stays in the Tab order.
        assert.deepEqual(await tabOrder(page), ['BUTTON'], 'Tab passes over every trigger in the disabled zone');
        const triggers = [['Choose images', 'button'], ['Browse', 'button'], ['Div trigger', 'button'], ['Link trigger', 'link'], ['Nested images', 'button']];
        for (const [name, role] of triggers) {
          const trigger = byText(name);
          // The zone's aria-disabled already reaches the accessibility tree, so the trigger's own state is read too.
          assert.equal(await trigger.getAttribute('aria-disabled') ?? String(await trigger.evaluate((node) => node.disabled)), 'true', `${name} is itself disabled`);
          assert.equal(await page.getByRole(role, { name, disabled: true }).count(), 1, `${name} is disabled in the accessibility tree`);
          // A native button cannot take focus once disabled; an element trigger can by script, so its keys are pressed.
          await trigger.focus();
          const focused = await trigger.evaluate((node) => node === document.activeElement);
          assert.equal(focused, role === 'link' || name === 'Div trigger', `${name} takes programmatic focus only as an element trigger`);
          if (focused) {
            await page.keyboard.press('Enter');
            await page.keyboard.press('Space');
          }
          // An assistive-technology click is the remaining way in.
          await trigger.evaluate((node) => node.click());
        }
        assert.deepEqual(await page.evaluate(() => [window.inputClicks, window.selections]), [0, []], 'no press opens the picker');

        // The zone carries the dimming; the triggers inside it do not dim again.
        assert.deepEqual(await opacities(page), { 'Choose images': '1', Browse: '1', 'Own disabled': '1', 'Div trigger': '1', 'Link trigger': '1', 'Nested images': '1' }, 'the triggers dim once, with the zone');

        await zoneDisabled(page, false);
        // An enabled trigger's Pressable gives the link a tabindex, so WebKit reaches it too.
        const enabledOrder = ['BUTTON', 'Choose images', 'Browse', 'Div trigger', 'Link trigger', 'BUTTON', 'Nested images'];
        assert.deepEqual(await tabOrder(page), enabledOrder, 'Tab reaches the enabled triggers and skips the one disabled by its own prop');
        assert.equal(await page.getByRole('button', { name: 'Own disabled', disabled: true }).count(), 1, 'the trigger disabled by its own prop stays disabled');
        assert.deepEqual(await opacities(page), { 'Choose images': '1', Browse: '1', 'Own disabled': '0.45', 'Div trigger': '1', 'Link trigger': '1', 'Nested images': '1' }, 'outside a disabled zone only the trigger disabled by its own prop dims');
        const file = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('png') };
        // Interception stays on across every press, not just each wait (see the harness).
        const releaseChooser = await holdFileChooserInterception(page);
        try {
          const pressed = [['Choose images', 'Enter'], ['Browse', 'Space'], ['Div trigger', 'Enter'], ['Nested images', 'Space']];
          for (const [index, [name, key]] of pressed.entries()) {
            const clicks = await page.evaluate(() => window.inputClicks);
            await byText(name).focus();
            const chooser = page.waitForEvent('filechooser').catch((error) => {
              throw new Error(`${name} (${key}) opened no file chooser`, { cause: error });
            });
            await page.keyboard.press(key);
            await (await chooser).setFiles(file);
            // The page has recorded this selection before the next trigger is pressed.
            await page.waitForFunction((count) => window.selections.length === count, index + 1);
            // One press clicks the hidden input once. A second click was seen on Space under React Aria 3.51, most likely
            // its usePress taking the click a native button fires on Space's key up for a second press, which 3.54 skips.
            assert.equal(await page.evaluate(() => window.inputClicks) - clicks, 1, `${name} (${key}) clicks the hidden input once`);
          }
        } finally {
          releaseChooser();
        }
        assert.deepEqual(await page.evaluate(() => window.selections), [['text', 'photo.png'], ['element', 'photo.png'], ['div', 'photo.png'], ['nested', 'photo.png']]);

        // Disabling the zone again takes the triggers back out.
        await zoneDisabled(page, true);
        assert.deepEqual(await tabOrder(page), ['BUTTON'], 'Tab passes over the triggers once the zone is disabled again');
        assert.deepEqual(errors, [], errors.join('\n'));
      } finally {
        await page.close();
      }
    } finally {
      await browser.close();
    }
  });

  test(`a disabled DropZone and FileTrigger take GrayText at full opacity under forced colours in ${engine}`, { timeout: 60_000, skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, async () => {
    const browser = await launchBrowser(engine);
    try {
      for (const scheme of ['light', 'dark']) {
        const { page } = await open(browser, { query: `?scheme=${scheme}`, media: { forcedColors: 'active', colorScheme: scheme } });
        try {
          const read = await page.evaluate(() => {
            const probe = document.body.appendChild(document.createElement('span'));
            probe.style.color = 'GrayText';
            const grayText = getComputedStyle(probe).color;
            probe.remove();
            // A Mux Button draws its edge as an outline; a native button as a border.
            const paint = (name, edge) => {
              const node = [...document.querySelectorAll('.muxui-file-trigger')].find((candidate) => candidate.textContent.trim() === name);
              const style = getComputedStyle(node);
              return { text: style.color, edge: style[edge], opacity: style.opacity };
            };
            // The outer, disabled zone renders first and the enabled zone last.
            const zones = [...document.querySelectorAll('.muxui-drop-zone')];
            const zone = (node) => {
              const style = getComputedStyle(node);
              return { text: style.color, edge: style.borderTopColor, edgeStyle: style.borderTopStyle, opacity: style.opacity, disabled: node.hasAttribute('data-muxui-state-disabled') };
            };
            return {
              grayText,
              zones: [zone(zones[0]), zone(zones.at(-1))],
              zoned: [paint('Choose images', 'outlineColor'), paint('Browse', 'borderTopColor')],
              standalone: paint('Standalone disabled', 'borderTopColor'),
              enabled: paint('Standalone enabled', 'borderTopColor'),
            };
          });
          const [disabledZone, enabledZone] = read.zones;
          assert.deepEqual([disabledZone.disabled, enabledZone.disabled], [true, false], 'the outer zone is disabled and the last one enabled');
          assert.deepEqual(
            { text: disabledZone.text, edge: disabledZone.edge, edgeStyle: disabledZone.edgeStyle, opacity: disabledZone.opacity },
            { text: read.grayText, edge: read.grayText, edgeStyle: 'dashed', opacity: '1' },
            `in ${scheme} the disabled zone is GrayText at full opacity with a dashed edge`,
          );
          assert.notEqual(enabledZone.text, read.grayText, `in ${scheme} the enabled zone's text is not GrayText`);
          assert.notEqual(enabledZone.edge, read.grayText, `in ${scheme} the enabled zone's edge is not GrayText`);
          const expected = { text: read.grayText, edge: read.grayText, opacity: '1' };
          assert.deepEqual(read.zoned, [expected, expected], `in ${scheme} the triggers in the disabled zone are GrayText at full opacity`);
          assert.deepEqual(read.standalone, expected, `in ${scheme} a FileTrigger disabled by its own prop is GrayText at full opacity`);
          assert.notEqual(read.enabled.text, read.grayText, `in ${scheme} an enabled FileTrigger's text is not GrayText`);
          assert.notEqual(read.enabled.edge, read.grayText, `in ${scheme} an enabled FileTrigger's edge is not GrayText`);
        } finally {
          await page.close();
        }
      }
    } finally {
      await browser.close();
    }
  });
}
