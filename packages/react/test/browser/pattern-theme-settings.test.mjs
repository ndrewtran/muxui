import assert from 'node:assert/strict';
import test from 'node:test';
import { MUXUI_THEME_PRESETS } from '../../generated/themes.mjs';
import { browserEngines, launchBrowser } from './harness.mjs';
import { assertUniqueIds, blockWidths, measureBox, measurePageFit, openBlock, patternVariant, ringWalk, startVariantServer, stopOf } from './pattern-probes.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// Cross-engine proof that the theme settings block, loaded from its canonical catalog
// source through the public `@muxui/react` and `@muxui/react/themes` entries, opens its
// popover from the Theme button, selects nothing on a page with no preset and the page's
// own preset on one that has it (applying nothing either way), applies a picked preset to the
// document root, rolls a preset each time Random turns on and names it in the foot, keeps it
// when Random turns off, restores
// the root's earlier theme when it unmounts, keeps its keyboard stops, and stays inside the
// viewport down to 360 (E-BL1-04). The open panel is a dark scope on a light page and on a
// dark one: it carries the page's preset, follows a pick while open, and its text stays
// readable on the panel. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const variant = await patternVariant('theme-settings', 'popover');
// The preset the block picks when Math.random returns `value`: one of the presets other than the `current` one.
const rolled = (value, current) => {
  const others = MUXUI_THEME_PRESETS.filter(({ id }) => id !== current);
  return others[Math.floor(value * others.length)];
};

const appliedTheme = (tab) => tab.evaluate(() => document.documentElement.getAttribute('data-muxui-theme'));
const expectTheme = (tab, id) => pollUntil(tab, (expected) => document.documentElement.getAttribute('data-muxui-theme') === expected, id, {
  message: `the document root carries ${id}`,
  report: () => document.documentElement.getAttribute('data-muxui-theme'),
});
const trigger = (tab) => tab.getByRole('button', { name: 'Theme', exact: true });
const open = async (tab) => {
  await trigger(tab).click();
  const dialog = tab.getByRole('dialog', { name: 'Theme settings' });
  await dialog.waitFor();
  return dialog;
};
// A radio's input is visually hidden, so a pointer press lands on its label.
const option = (dialog, value) => dialog.locator(`label:has(input[value="${value}"])`);
const randomToggle = (dialog) => dialog.getByRole('button', { name: 'Random theme', exact: true });
const randomOn = async (dialog) => (await randomToggle(dialog).getAttribute('aria-pressed')) === 'true';
const foot = (dialog) => dialog.getByRole('status');
// The theme radio values that are checked, in the popover.
const chosen = (dialog) => dialog.locator('.muxui-theme-picker input:checked').evaluateAll((inputs) => inputs.map((input) => input.value));
// The foot is one row: a label on the left, the theme's name on the right.
const NOTHING = ['Current theme', 'Page default'];
const expectFoot = async (dialog, label, name) => {
  assert.deepEqual(await foot(dialog).locator('span').allTextContents(), [label, name]);
};

// The scope attributes on the open panel's positioner.
const panelScope = (tab) => tab.evaluate(() => {
  const positioner = document.querySelector('.muxui-popover__positioner');
  return ['data-muxui-color-scheme', 'data-muxui-theme'].map((name) => positioner.getAttribute(name));
});

// The WCAG contrast ratio of every visible piece of text in the open panel against the opaque background it sits on.
// Colours go through a canvas, which reads any CSS colour syntax a computed value can take.
const panelTextContrast = (tab) => tab.evaluate(() => {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (css) => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = '#000';
    context.fillStyle = css;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data;
  };
  const luminance = ([red, green, blue]) => {
    const [r, g, b] = [red, green, blue].map((channel) => {
      const value = channel / 255;
      return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const backgroundOf = (element) => {
    for (let node = element; node; node = node.parentElement) {
      const color = rgba(getComputedStyle(node).backgroundColor);
      if (color[3] === 255) return color;
    }
    return rgba('white');
  };
  const panel = document.querySelector('.muxui-popover');
  return [...panel.querySelectorAll('*')]
    .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== ''))
    .filter((element) => { const box = element.getBoundingClientRect(); return box.width > 1 && box.height > 1 && getComputedStyle(element).visibility !== 'hidden'; })
    // The mode picker's selection highlight carries its own copy of each label, inverted and shown only over the selected segment.
    .filter((element) => !element.classList.contains('muxui-toggle-button-group__motion-label'))
    .map((element) => {
      const [light, dark] = [luminance(rgba(getComputedStyle(element).color)), luminance(backgroundOf(element))].sort((a, b) => b - a);
      return { text: element.textContent.trim(), ratio: (light + 0.05) / (dark + 0.05) };
    });
});

for (const engine of browserEngines()) {
  test(`theme settings keep their popover, theme, Random roll, and unmount behavior in ${engine}`, { timeout: 300_000 }, async (t) => {
    const { url, close } = await startVariantServer(variant);
    let browser;
    try {
      browser = await launchBrowser(engine);
      await warmUpServer(browser, `${url}/block.html`, '#root > *');

      await t.test('opens from the Theme button, selects nothing on a page with no preset, and applies a picked preset', async () => {
        const { context, tab, errors } = await openBlock(browser, url);
        try {
          assert.equal(await tab.getByRole('dialog').count(), 0, 'the popover starts closed');
          assert.equal(await appliedTheme(tab), null, 'the page keeps its own theme');

          const dialog = await open(tab);
          assert.equal(await dialog.getByRole('radiogroup', { name: 'Color mode' }).count(), 1);
          // The Theme heading names the theme grid, and Random is a toggle after it.
          assert.equal(await dialog.getByRole('radiogroup', { name: 'Theme' }).count(), 1);
          const labelledBy = await dialog.locator('.muxui-theme-picker [role="radiogroup"]').getAttribute('aria-labelledby');
          assert.equal(await dialog.locator(`[id="${labelledBy}"]`).textContent(), 'Theme');
          assert.equal(await randomToggle(dialog).count(), 1, 'the theme grid offers Random');
          assert.equal(await randomOn(dialog), false);
          // Random is the cell after the last preset: in its column of four, on the last preset's row.
          const cells = await dialog.locator('.muxui-theme-picker__option, .muxui-theme-picker__random').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON()));
          const random = cells.at(-1);
          const column = cells[(cells.length - 1) % 4];
          assert.ok(Math.abs(random.left - column.left) < 0.5 && Math.abs(random.top - cells.at(-2).top) < 0.5, `Random sits in cell ${cells.length}`);
          assert.deepEqual(await chosen(dialog), [], 'nothing is selected');
          await expectFoot(dialog, ...NOTHING);
          assert.equal(await appliedTheme(tab), null, 'opening applies nothing');

          // A pointer press on a preset applies it, marks it, and the foot names it.
          await option(dialog, 'monochrome-forest').click();
          await expectTheme(tab, 'monochrome-forest');
          assert.deepEqual(await chosen(dialog), ['monochrome-forest']);
          await expectFoot(dialog, 'Current theme', 'Forest');

          // The color mode picks the scheme on the same root, beside the theme.
          await dialog.getByRole('radio', { name: 'Dark' }).click();
          await pollUntil(tab, () => document.documentElement.getAttribute('data-muxui-color-scheme') === 'dark', undefined, { message: 'Dark sets the color scheme' });
          assert.equal(await appliedTheme(tab), 'monochrome-forest', 'a mode change keeps the theme');

          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });

      await t.test('is a dark scope on a light and a dark page that carries the page preset, follows a pick while open, and stays readable', async () => {
        for (const scheme of ['light', 'dark']) {
          const { context, tab, errors } = await openBlock(browser, url, { scheme, hostTheme: 'standard-lagoon' });
          try {
            const dialog = await open(tab);
            assert.deepEqual(await panelScope(tab), ['dark', 'standard-lagoon'], `${scheme} page: a dark panel with the page's preset`);

            // A pick while the panel is open re-themes it, with no reopening.
            await option(dialog, 'monochrome-forest').click();
            await expectTheme(tab, 'monochrome-forest');
            await pollUntil(tab, () => document.querySelector('.muxui-popover__positioner').getAttribute('data-muxui-theme') === 'monochrome-forest', undefined, { message: 'the open panel follows the picked theme', report: () => document.querySelector('.muxui-popover__positioner').getAttribute('data-muxui-theme') });
            assert.deepEqual(await panelScope(tab), ['dark', 'monochrome-forest']);

            // The foot and both pickers read on the panel: names, headings, and the foot's label and value.
            const readable = await panelTextContrast(tab);
            assert.ok(readable.length >= 10, `${scheme} page: the probe saw the panel's text (${readable.length} pieces)`);
            const unreadable = readable.filter(({ ratio }) => ratio < 4.5);
            assert.deepEqual(unreadable, [], `${scheme} page: text under 4.5:1 on the panel`);

            // Choosing the other mode flips the page, and the panel stays dark.
            await dialog.getByRole('radio', { name: scheme === 'light' ? 'Dark' : 'Light' }).click();
            await pollUntil(tab, (expected) => document.documentElement.getAttribute('data-muxui-color-scheme') === expected, scheme === 'light' ? 'dark' : 'light', { message: 'the mode flips the page' });
            assert.deepEqual(await panelScope(tab), ['dark', 'monochrome-forest']);
            assert.deepEqual((await panelTextContrast(tab)).filter(({ ratio }) => ratio < 4.5), [], `${scheme} page flipped: text under 4.5:1 on the panel`);
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('selects the preset the page already shows without applying anything, and ignores an unknown one', async () => {
        for (const [hostTheme, expected] of [['standard-lagoon', ['standard-lagoon']], ['no-such-theme', []]]) {
          const { context, tab, errors } = await openBlock(browser, url, { hostTheme });
          try {
            // From here on, nothing may write the attribute until a preset is picked: opening the popover is not a write.
            await tab.evaluate(() => {
              window.__writes = [];
              new MutationObserver((records) => records.forEach((record) => window.__writes.push(record.attributeName))).observe(document.documentElement, { attributes: true, attributeFilter: ['data-muxui-theme'] });
            });
            const dialog = await open(tab);
            await pollUntil(tab, (count) => document.querySelectorAll('.muxui-theme-picker input:checked').length === count, expected.length, { message: 'the theme grid shows the page theme' });
            assert.deepEqual(await chosen(dialog), expected);
            if (expected.length > 0) await expectFoot(dialog, 'Current theme', 'Lagoon');
            else await expectFoot(dialog, ...NOTHING);
            assert.equal(await appliedTheme(tab), hostTheme, 'the page keeps the theme it had');
            assert.deepEqual(await tab.evaluate(() => window.__writes), [], 'nothing wrote the theme before a pick');

            // Picking another preset applies it; the page's own theme comes back on unmount.
            await option(dialog, 'standard-fern').click();
            await expectTheme(tab, 'standard-fern');
            await tab.evaluate(() => window.__unmount());
            await tab.getByRole('dialog').waitFor({ state: 'detached' });
            assert.equal(await appliedTheme(tab), hostTheme);
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('Random rolls a preset each time it turns on, applies it, and the foot names it', async () => {
        const { context, tab, errors } = await openBlock(browser, url);
        try {
          const dialog = await open(tab);
          const roll = async (value) => {
            await tab.evaluate((next) => { Math.random = () => next; }, value);
            const [current] = await chosen(dialog);
            await randomToggle(dialog).click();
            const expected = rolled(value, current);
            assert.notEqual(expected.id, current, 'the roll changes the theme');
            await expectTheme(tab, expected.id);
            assert.equal(await randomOn(dialog), true, 'Random is on');
            assert.deepEqual(await chosen(dialog), [expected.id], 'the ring moves to the rolled preset');
            await expectFoot(dialog, 'Random theme', expected.name);
            return expected;
          };
          const first = await roll(0.99);
          assert.equal(first.id, 'monochrome-sienna');

          // Turning Random off keeps the rolled preset.
          await randomToggle(dialog).click();
          await expectFoot(dialog, 'Current theme', first.name);
          assert.equal(await randomOn(dialog), false);
          assert.equal(await appliedTheme(tab), first.id);
          assert.deepEqual(await chosen(dialog), [first.id]);

          // A picked preset turns Random off, and turning it on again rolls again.
          await roll(0.5);
          await option(dialog, 'standard-lagoon').click();
          await expectTheme(tab, 'standard-lagoon');
          await expectFoot(dialog, 'Current theme', 'Lagoon');
          assert.equal(await randomOn(dialog), false);
          const third = await roll(0.3);
          assert.notEqual(third.id, first.id, 'the next roll is a different preset');

          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });

      await t.test('leaves the host theme as it was after unmount', async () => {
        for (const hostTheme of [undefined, 'monochrome-antique']) {
          const { context, tab, errors } = await openBlock(browser, url, { hostTheme });
          try {
            assert.equal(await appliedTheme(tab), hostTheme ?? null, 'the block leaves the host theme alone until a theme is picked');
            const dialog = await open(tab);
            await option(dialog, 'standard-fern').click();
            await expectTheme(tab, 'standard-fern');
            await randomToggle(dialog).click();
            await pollUntil(tab, () => document.querySelector('.muxui-theme-picker__random').getAttribute('aria-pressed') === 'true', undefined, { message: 'Random is on' });

            await tab.evaluate(() => window.__unmount());
            await tab.getByRole('dialog').waitFor({ state: 'detached' });
            assert.equal(await appliedTheme(tab), hostTheme ?? null, hostTheme ? `unmount restores ${hostTheme}` : 'unmount removes the attribute the host never had');
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('keeps its keyboard order, focus ring, Escape, and focus return', async () => {
        const { context, tab, errors } = await openBlock(browser, url);
        try {
          await tab.locator('#before').focus();
          const walk = ringWalk(tab);
          await tab.keyboard.press('Tab');
          assert.equal(await stopOf(tab), 'button Theme');
          await walk.land('button Theme');

          // Enter opens the popover and moves focus into it, so the button has left focus for the ring check.
          await tab.keyboard.press('Enter');
          const dialog = tab.getByRole('dialog', { name: 'Theme settings' });
          await dialog.waitFor();
          await pollUntil(tab, () => document.activeElement?.closest('[role="dialog"]') !== null, undefined, { message: 'focus moves into the popover' });
          await walk.finish();

          // Each picker is one tab stop, Random is one more, and focus stays inside the popover while it is open. Nothing is
          // selected yet.
          const stops = [];
          for (let step = 0; step < 4; step += 1) {
            await tab.keyboard.press('Tab');
            stops.push(await stopOf(tab));
          }
          assert.match(stops[0], /^radio (?:Light|Dark|System)$/u, 'the color mode is the first stop');
          assert.equal(stops[1], `radio ${MUXUI_THEME_PRESETS[0].name}`, 'with nothing selected the first preset is the second stop');
          assert.equal(stops[2], 'button Random theme', 'Random follows the theme grid');
          assert.equal(stops[3], stops[0], 'the theme grid is one stop, and focus wraps back instead of leaving the popover');

          await tab.keyboard.press('Escape');
          await dialog.waitFor({ state: 'detached' });
          await pollUntil(tab, () => document.activeElement?.getAttribute('aria-label') === 'Theme', undefined, { message: 'focus returns to the Theme button' });
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      });

      await t.test('keeps Random level with the last preset at 360px with a 20px root font, and mirrors it right to left', async () => {
        for (const dir of ['ltr', 'rtl']) {
          const { context, tab, errors } = await openBlock(browser, url, { width: 360, height: 900 });
          try {
            // A larger root font wraps longer preset names, so rows differ in height.
            await tab.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
            const dialog = await open(tab);
            // The popover sets its own direction from the locale, so the picker takes the direction itself.
            await dialog.locator('.muxui-theme-picker').evaluate((root, value) => { root.dir = value; }, dir);
            const geometry = await dialog.locator('.muxui-theme-picker').evaluate((root) => {
              const box = (node) => node.getBoundingClientRect();
              const swatches = [...root.querySelectorAll('.muxui-theme-picker__option .muxui-theme-picker__swatch')].map(box);
              const cells = [...root.querySelectorAll('.muxui-theme-picker__option')].map(box);
              return {
                randomSwatch: box(root.querySelector('.muxui-theme-picker__random .muxui-theme-picker__swatch')),
                lastSwatch: swatches.at(-1),
                random: box(root.querySelector('.muxui-theme-picker__random')),
                // The column Random takes, in the first row.
                column: cells[cells.length % 4],
                wrapped: new Set(cells.map(({ height }) => Math.round(height))).size > 1,
              };
            });
            assert.ok(geometry.wrapped, `${dir}: some preset names wrap, so rows differ in height`);
            assert.ok(Math.abs(geometry.randomSwatch.top - geometry.lastSwatch.top) < 0.5, `${dir}: Random's swatch is ${geometry.randomSwatch.top - geometry.lastSwatch.top}px below the last preset's`);
            assert.ok(Math.abs(geometry.random.left - geometry.column.left) < 0.5, `${dir}: Random sits in the column after the last preset`);
            if (dir === 'rtl') assert.ok(geometry.random.right < geometry.lastSwatch.left, 'right to left, Random is left of the last preset');
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('stretches the Mode control across the panel in equal thirds that lead with an icon, and keeps the fill on them both ways', async () => {
        for (const width of [360, 1280]) {
          for (const dir of ['ltr', 'rtl']) {
            const { context, tab, errors } = await openBlock(browser, url, { width, height: 900 });
            try {
              const dialog = await open(tab);
              const picker = dialog.locator('.muxui-color-mode-picker');
              // The popover sets its own direction from the locale, so the picker takes the direction itself.
              await picker.evaluate((root, value) => { root.dir = value; }, dir);
              const label = `${width}px ${dir}`;
              // Each option is named by its label alone.
              for (const name of ['Light', 'Dark', 'System']) assert.equal(await dialog.getByRole('radio', { name, exact: true }).count(), 1, `${label}: one radio is named ${name}`);

              const layout = await picker.evaluate((root) => {
                const popover = root.closest('.muxui-popover');
                const style = getComputedStyle(popover);
                const buttons = [...root.querySelectorAll('[role="radio"]')];
                return {
                  content: popover.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
                  picker: root.getBoundingClientRect().width,
                  widths: buttons.map((button) => button.getBoundingClientRect().width),
                  // The icon, then the label, in reading order: right to left puts the icon on the label's right.
                  icons: buttons.map((button) => {
                    const icon = button.firstElementChild;
                    const range = document.createRange();
                    range.selectNodeContents(button.lastChild);
                    const [iconBox, textBox] = [icon.getBoundingClientRect(), range.getBoundingClientRect()];
                    return { icon: icon.localName, hidden: icon.getAttribute('aria-hidden'), leads: getComputedStyle(button).direction === 'rtl' ? iconBox.left >= textBox.right : iconBox.right <= textBox.left };
                  }),
                  clipped: buttons.some((button) => button.scrollWidth > button.clientWidth),
                };
              });
              assert.ok(Math.abs(layout.picker - layout.content) < 0.5, `${label}: the picker is ${layout.picker}px across a ${layout.content}px panel`);
              // Equal within 1px: the 1px divider each option but the last carries is the difference, and a little more for rounding.
              assert.ok(Math.max(...layout.widths) - Math.min(...layout.widths) < 1.05, `${label}: the options are ${layout.widths.join(', ')}px wide`);
              assert.equal(layout.clipped, false, `${label}: no option clips its icon and label`);
              assert.deepEqual(layout.icons, Array(3).fill({ icon: 'svg', hidden: 'true', leads: true }), `${label}: each option leads with a hidden icon`);

              // The selected fill and its label copies land on the stretched buttons, and each copy carries its icon.
              await dialog.getByRole('radio', { name: 'Dark', exact: true }).click();
              await pollUntil(tab, () => {
                const root = document.querySelector('.muxui-color-mode-picker');
                const indicator = root.querySelector('.muxui-toggle-button-group__motion-indicator').getBoundingClientRect();
                const selected = root.querySelector('[role="radio"][aria-checked="true"]').getBoundingClientRect();
                return !root.hasAttribute('data-muxui-toggle-motion-trailing') && ['left', 'top', 'width', 'height'].every((side) => Math.abs(indicator[side] - selected[side]) < 0.5);
              }, undefined, { message: `${label}: the fill settles on Dark` });
              const copies = await picker.evaluate((root) => {
                const buttons = [...root.querySelectorAll('[role="radio"]')];
                return [...root.querySelectorAll('.muxui-toggle-button-group__motion-label')].map((copy, index) => {
                  const [box, own] = [copy.getBoundingClientRect(), buttons[index].getBoundingClientRect()];
                  return { icon: copy.firstElementChild?.localName, text: copy.textContent, aligned: ['left', 'top', 'width', 'height'].every((side) => Math.abs(box[side] - own[side]) < 0.5) };
                });
              });
              assert.deepEqual(copies, ['Light', 'Dark', 'System'].map((text) => ({ icon: 'svg', text, aligned: true })), `${label}: the label copies match the buttons`);
              assert.deepEqual(errors, []);
            } finally {
              await context.close();
            }
          }
        }
      });

      await t.test('keeps the open popover inside the viewport and the page unscrolled at every block width', async () => {
        for (const width of blockWidths) {
          const { context, tab, errors } = await openBlock(browser, url, { width, height: 700 });
          try {
            await open(tab);
            const { scrollWidth, innerWidth } = await tab.evaluate(measurePageFit);
            assert.ok(scrollWidth <= innerWidth, `${width}px: the page scrolls horizontally (${scrollWidth} > ${innerWidth})`);
            const popover = await tab.evaluate(measureBox, '.muxui-popover');
            assert.ok(popover.left >= 0 && popover.right <= innerWidth, `${width}px: the popover stays inside the viewport`);
            // The panel is taller than a short viewport, so the popover scrolls instead of running off the page.
            assert.ok(popover.bottom <= 700, `${width}px: the popover stays above the viewport's bottom edge`);
            assert.deepEqual(errors, []);
          } finally {
            await context.close();
          }
        }
      });

      await t.test('two instances share no id', async () => {
        await assertUniqueIds(browser, url, 'theme settings', async (tab) => {
          await trigger(tab).first().click();
          await tab.getByRole('dialog', { name: 'Theme settings' }).waitFor();
        });
      });
    } finally {
      await browser?.close();
      await close();
    }
  });
}
