import assert from 'node:assert/strict';
import test from 'node:test';
import { contrastRatio, over } from '../support/contrast.mjs';
import { colorsIn, customColors, groundsOf, parseColor, readColors, round } from './banner-colors-support.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// The outlined Dismiss, for each colour: the one Banner draws alone and after one or two actions, and the application's own, a Button
// between a Link styled as an action and a Banner link, and a Link styled as a Button alone, in a group inside the message.
const dismissKinds = ['alone', 'one', 'two', 'app', 'app-alone'];
function dismissTree(h, { Banner, Button, Link }, customColors) {
  const action = (label) => ({ id: label, label, onAction: () => {} });
  const link = { label: 'Status', href: '#status' };
  const banner = (id, props, ...children) => h(Banner, { key: id, id, icon: h('svg'), ...props }, 'Sign-up is open.', ...children);
  const drawn = (id, props) => banner(id, { dismissible: true, dismissed: false, dismissControl: 'button', dismissLabel: 'Dismiss', ...props });
  const group = (...controls) => h('div', { className: 'muxui-banner__actions' }, ...controls);
  const linkButton = (label, className) => h(Link, { href: '#app', className: `muxui-button muxui-banner__action ${className}`, 'data-muxui-variant': 'neutral', 'data-muxui-size': 'sm' }, h('span', { className: 'muxui-button__label' }, label));
  // The variant is left at Button's default, which the class overrides.
  const dismiss = h(Button, { size: 'sm', className: 'muxui-banner__action muxui-banner__dismiss-action' }, 'Dismiss');
  const cases = [];
  for (const emphasis of ['subtle', 'solid', 'striped']) {
    const looks = [...['neutral', 'brand', 'success', 'warning', 'danger'].map((tone) => [tone, { tone }]), ...customColors.map((customColor, index) => [`custom-${index}`, { customColor }])];
    for (const [name, color] of looks) {
      const at = `${emphasis}-${name}`;
      const props = { emphasis, ...color };
      cases.push(
        drawn(`${at}-alone`, props),
        drawn(`${at}-one`, { ...props, actions: [action('Schedule')], link }),
        drawn(`${at}-two`, { ...props, actions: [action('Schedule'), action('Later')], link }),
        banner(`${at}-app`, props, group(linkButton('Schedule', ''), dismiss, h(Link, { href: link.href, className: 'muxui-banner__link' }, link.label))),
        banner(`${at}-app-alone`, props, group(linkButton('Dismiss', 'muxui-banner__dismiss-action'))));
    }
  }
  // A stop before the first Banner, so Shift+Tab from its first control stays in the page.
  return h('main', null, h('button', { type: 'button' }, 'Start'), ...cases, banner('dismiss-first', { tone: 'brand', emphasis: 'solid' }, group(dismiss, linkButton('Schedule', ''), linkButton('Later', ''))),
    ...['start', 'center'].flatMap((align) => [drawn(`hidden-${align}`, { align }), banner(`bare-${align}`, { align })]),
    banner('inline', { placement: 'inline', actions: dismiss }));
}

const dismissEntry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Banner } from '/src/supplemental/banner.ts';
import { Button } from '/src/button.ts';
import { Link } from '/src/components.ts';
const tree = ${dismissTree.toString()};
// The press lets go away from the control: on a link, WebKit turns that into a native drag, which swallows the release.
document.addEventListener('dragstart', (event) => event.preventDefault());
flushSync(() => { createRoot(document.querySelector('#root')).render(tree(React.createElement, { Banner, Button, Link }, ${JSON.stringify(customColors)})); });
document.documentElement.dataset.ready = 'true';
`;

const dismissPage = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/generated/styles.css">',
  bodyAttributes: 'style="margin:0;padding:24px;background:var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: '/dismiss-entry.mjs',
});

/** Runs in the page: everything that makes a control look as it does, its box included. */
function readLook({ id, selector }) {
  const node = document.querySelector(`#${id} ${selector}`);
  const style = getComputedStyle(node);
  const { width, height } = node.getBoundingClientRect();
  const names = ['display', 'padding-left', 'padding-right', 'border-top-left-radius', 'background-color', 'color', 'font-family', 'font-size', 'font-weight', 'line-height',
    'text-decoration-line', 'text-underline-offset', 'box-shadow', 'outline-style', 'outline-width', 'outline-color', 'outline-offset', 'cursor'];
  return { ...Object.fromEntries(names.map((name) => [name, style.getPropertyValue(name)])), width: Math.round(width * 100) / 100, height: Math.round(height * 100) / 100 };
}

for (const engine of browserEngines()) {
  test(`the outlined Dismiss looks the same alone, after actions and drawn by the application, and keeps its contrast, in ${engine}`, { timeout: 300_000 }, async (t) => {
    const server = await startServer({ entries: ['src/supplemental/banner.ts'], pages: { '/dismiss.html': dismissPage }, modules: { '/dismiss-entry.mjs': dismissEntry } });
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 900, height: 900 } });
      const errors = [];
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await tab.emulateMedia({ reducedMotion: 'reduce' });
      await tab.goto(`${server.url}/dismiss.html`, { waitUntil: 'load' });
      await tab.waitForFunction(() => document.documentElement.dataset.ready === 'true');
      await awaitFontsAndFrames(tab);

      const dismissAction = '.muxui-banner__dismiss-action';
      const look = (id, selector) => tab.evaluate(readLook, { id, selector });
      /** What `read` gives for a control at rest, hovered, pressed and focused from the keyboard. */
      const inEachState = async (id, selector, read) => {
        const locator = tab.locator(`#${id} ${selector}`);
        const [x, y] = await locator.evaluate((node) => {
          node.scrollIntoView({ block: 'center' });
          const box = node.getBoundingClientRect();
          return [box.x + box.width / 2, box.y + box.height / 2];
        });
        const states = { rest: await read() };
        await tab.mouse.move(x, y);
        states.hover = await read();
        await tab.mouse.down();
        states.pressed = await read();
        // Leaving before the release cancels the press.
        await tab.mouse.move(0, 0);
        await tab.mouse.up();
        // From the keyboard: back one stop and forward again. WebKit's Tab skips buttons and links, and a key press there makes the
        // next focus a keyboard focus, so it focuses the control directly.
        if (engine === 'webkit') await tab.keyboard.press('Escape');
        await locator.evaluate((node) => { node.blur(); node.focus(); });
        if (engine !== 'webkit') {
          await tab.keyboard.press('Shift+Tab');
          await tab.keyboard.press('Tab');
        }
        assert.ok(await locator.evaluate((node) => node.matches(':focus-visible')), `${id}: it takes a keyboard focus`);
        states.focus = await read();
        await locator.evaluate((node) => node.blur());
        return states;
      };

      const ats = await tab.evaluate(() => [...document.querySelectorAll('.muxui-banner[id$="-one"]')].map(({ id }) => id.slice(0, -'-one'.length)));
      assert.equal(ats.length, 3 * (5 + customColors.length));
      const failures = [];
      const lowest = {};
      const check = (where, part, ratio, need) => {
        if (ratio < need) failures.push(`${where} ${part}: ${round(ratio)}:1, needs ${need}:1`);
        const key = `${/^\S+ striped/u.test(where) ? 'striped' : 'plain'} ${part}`;
        if (!(ratio >= lowest[key]?.ratio)) lowest[key] = { ratio, where };
      };
      for (const scheme of ['light', 'dark']) {
        await tab.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
        for (const at of ats) {
          const where = `${scheme} ${at}`;
          const alone = `${at}-alone`;
          const grounds = groundsOf(await tab.evaluate(readColors, { id: alone }), at.startsWith('striped-'));
          const least = (color, colorOn = (ground) => ground) => Math.min(...grounds.map((ground) => contrastRatio(color, colorOn(ground))));
          const reference = await inEachState(alone, dismissAction, async () => ({ look: await look(alone, dismissAction), colors: await tab.evaluate(readColors, { id: alone, control: dismissAction }) }));
          for (const [state, { colors }] of Object.entries(reference)) {
            const fill = parseColor(colors.fill);
            check(`${where} ${state}`, 'label', least(parseColor(colors.label), (ground) => over(fill, ground)), 4.5);
            // Pressed, the fill is the shape; in every other state it is the outline, with nothing filled.
            assert.equal(fill.a, state === 'pressed' ? 1 : 0, `${where} ${state}: ${colors.fill}`);
            check(`${where} ${state}`, 'outline', least(state === 'pressed' ? fill : colorsIn(colors.outline)[0]), 3);
          }
          check(where, 'focus ring', least(colorsIn(reference.focus.colors.shadow).at(-1)), 3);
          const looks = Object.fromEntries(Object.entries(reference).map(([state, read]) => [state, read.look]));
          for (const state of ['hover', 'pressed', 'focus']) assert.notDeepEqual(looks[state], looks.rest, `${where}: ${state} shows`);
          // Every other Dismiss is that one, whoever draws it and wherever it stands.
          for (const kind of dismissKinds.slice(1)) {
            const id = `${at}-${kind}`;
            assert.deepEqual(await inEachState(id, dismissAction, () => look(id, dismissAction)), looks, `${where} ${kind}`);
          }
          // It is the second action's look, but for the width of the label, and the first action stays filled, the application's Link too.
          const { width: _dismissWidth, ...outlined } = looks.rest;
          const { width: _laterWidth, ...second } = await look(`${at}-two`, '.muxui-banner__action:nth-child(2)');
          assert.deepEqual(second, outlined, `${where}: the second action`);
          const first = await look(`${at}-one`, '.muxui-banner__action');
          assert.equal(first['background-color'], reference.rest.look.color, `${where}: the first action is filled`);
          assert.deepEqual(await look(`${at}-app`, '.muxui-banner__action'), first, `${where}: the application's first action`);
        }
      }
      t.diagnostic(`lowest: ${Object.entries(lowest).map(([part, { ratio, where }]) => `${part} ${round(ratio)} (${where})`).join(', ')}`);
      assert.deepEqual(failures, [], failures.join('\n'));

      // A Dismiss before the actions is outlined too, and does not take the first one's fill.
      const [dismissFirst, thenFirst, thenSecond] = await Promise.all([1, 2, 3].map((place) => look('dismiss-first', `.muxui-banner__action:nth-child(${place})`)));
      assert.deepEqual(dismissFirst, await look('solid-brand-alone', dismissAction));
      assert.deepEqual(thenFirst, await look('solid-brand-one', '.muxui-banner__action'));
      assert.equal(thenSecond['background-color'], dismissFirst['background-color']);
      // One row, in order: the actions, the Dismiss, the link.
      for (const id of ['solid-brand-one', 'solid-brand-two', 'solid-brand-app']) {
        const row = await tab.evaluate((name) => [...document.querySelectorAll(`#${name} .muxui-banner__actions > *`)].map((node) => ({ text: node.textContent, left: node.getBoundingClientRect().left })), id);
        assert.deepEqual(row.map(({ text }) => text), ['Schedule', ...(id.endsWith('two') ? ['Later'] : []), 'Dismiss', 'Status'], id);
        assert.deepEqual(row.map(({ left }) => left), row.map(({ left }) => left).toSorted((a, b) => a - b), id);
      }

      // Inline, a Button with the class as the only action sits under the text, as any inline action does, not in the icon's column.
      const [text, inlineDismiss] = await tab.evaluate((selectors) => selectors.map((selector) => {
        const { left, top, bottom } = document.querySelector(`#inline ${selector}`).getBoundingClientRect();
        return { left, top, bottom };
      }), ['.muxui-banner__text', dismissAction]);
      assert.equal(inlineDismiss.left, text.left, 'inline: it starts where the text does');
      assert.ok(inlineDismiss.top >= text.bottom, 'inline: it is under the text');

      // Forced colours: the same visible boundary and label as the other actions.
      if (engine === 'chromium') {
        await tab.emulateMedia({ forcedColors: 'active' });
        for (const at of ['subtle-neutral', 'solid-danger', 'striped-danger', 'solid-custom-0']) {
          const action = await look(`${at}-one`, '.muxui-banner__action');
          assert.deepEqual([action['outline-style'], action['outline-width'], parseColor(action['outline-color']).a], ['solid', '1px', 1], `${at}: the actions have a boundary`);
          for (const kind of ['alone', 'one', 'two', 'app']) {
            const forced = await look(`${at}-${kind}`, dismissAction);
            for (const name of ['background-color', 'color', 'outline-style', 'outline-width', 'outline-color']) assert.equal(forced[name], action[name], `${at} ${kind}: ${name}`);
          }
          // A Link keeps the system's link colour.
          const linked = await look(`${at}-app-alone`, dismissAction);
          assert.deepEqual([linked['outline-style'], linked['outline-width'], parseColor(linked['outline-color']).a], ['solid', '1px', 1], `${at}: a Link has a boundary`);
        }
        await tab.emulateMedia({ forcedColors: 'none' });
      }

      // An application's one rule on the class hides it, and with nothing else in the group the Banner is as it is without one.
      await tab.addStyleTag({ content: '.muxui-banner__dismiss-action { display: none; }' });
      for (const align of ['start', 'center']) {
        const [hidden, bare] = await tab.evaluate((names) => names.map((name) => {
          const banner = document.getElementById(name);
          const { left, width } = banner.querySelector('.muxui-banner__text').getBoundingClientRect();
          return { left, width, height: banner.getBoundingClientRect().height };
        }), [`hidden-${align}`, `bare-${align}`]);
        assert.deepEqual(hidden, bare, `${align}: hidden, it leaves no gap`);
      }

      assert.deepEqual(errors, [], errors.join('\n'));
    } finally {
      await browser.close();
      await server.close();
    }
  });
}
