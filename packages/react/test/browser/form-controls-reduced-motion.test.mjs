import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';

// Under reduced motion, from the system setting or a data-muxui-motion scope, no part of a form control eases its edge,
// fill or mark: every transition in each control's Basic example is over at once, as a Button's is. In full motion each
// control named here eases, so the test measures parts that move. Runs in every engine named by MUXUI_BROWSER_ENGINES
// (see harness.mjs).

const eases = ['input', 'text-field', 'search-field', 'text-area', 'number-field', 'select', 'combo-box', 'autocomplete', 'tag-select', 'multi-select', 'input-tags', 'token-field', 'prompt-composer', 'payment-input', 'date-picker', 'date-range-picker', 'color-field', 'checkbox', 'checkbox-field', 'checkbox-group', 'radio-group', 'radio-field', 'switch', 'switch-field', 'slider', 'color-slider', 'color-area', 'color-wheel', 'color-swatch-picker', 'drop-zone'];
// Controls that change at once in full motion too.
const still = ['select-native', 'date-field', 'time-field'];
const controls = [...eases, ...still];

const source = (slug) => `catalog/components/${slug}/examples/react/basic.tsx`;
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
${controls.map((slug, index) => `import * as Example${index} from '/${source(slug)}';`).join('\n')}

const examples = { ${controls.map((slug, index) => `'${slug}': Example${index}`).join(', ')} };
createRoot(document.getElementById('root')).render(Object.entries(examples).map(([slug, module]) =>
  React.createElement('section', { key: slug, 'data-control': slug }, React.createElement(Object.values(module).find((value) => typeof value === 'function')))));
`;

const page = pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/packages/react/generated/styles.css">',
  body: '<div id="root"></div>',
  entry: '/form-controls-reduced-motion-entry.mjs',
});

/** Each control's parts, pseudo-elements included, that take time to transition, with the time and the properties. */
function readTransitions() {
  const seconds = (value) => Math.max(...value.split(',').map((part) => parseFloat(part) * (part.trim().endsWith('ms') ? 0.001 : 1)));
  return Object.fromEntries([...document.querySelectorAll('[data-control]')].map((control) => {
    const parts = [];
    for (const node of control.querySelectorAll('*')) {
      for (const pseudo of [null, '::before', '::after']) {
        const style = getComputedStyle(node, pseudo);
        if ((pseudo && style.content === 'none') || style.transitionProperty === 'none' || seconds(style.transitionDuration) === 0) continue;
        parts.push(`${node.getAttribute('class') ?? node.localName}${pseudo ?? ''}: ${style.transitionDuration} ${style.transitionProperty}`);
      }
    }
    return [control.dataset.control, parts];
  }));
}

for (const engine of browserEngines()) {
  test(`form controls change at once under reduced motion in ${engine}`, { timeout: 90_000 }, async () => {
    const server = await startServer({
      root: 'repository',
      aliasReact: true,
      alias: { '@muxui/react': resolve(packageRoot, 'generated/index.mjs') },
      entries: ['packages/react/generated/index.mjs', ...controls.map(source)],
      pages: { '/form-controls-reduced-motion.html': page },
      modules: { '/form-controls-reduced-motion-entry.mjs': entry },
    });
    try {
      const browser = await launchBrowser(engine);
      try {
        const tab = await browser.newPage({ viewport: { width: 1000, height: 900 } });
        tab.setDefaultTimeout(20_000);
        await tab.goto(`${server.url}/form-controls-reduced-motion.html`, { waitUntil: 'load' });
        await tab.locator(`[data-control="${controls.at(-1)}"] *`).first().waitFor({ state: 'attached' });
        await awaitFontsAndFrames(tab);

        const full = await tab.evaluate(readTransitions);
        assert.deepEqual(Object.keys(full), controls);
        assert.deepEqual(eases.filter((control) => full[control].length === 0), [], 'the controls that ease in full motion');

        const none = Object.fromEntries(controls.map((control) => [control, []]));
        await tab.emulateMedia({ reducedMotion: 'reduce' });
        assert.deepEqual(await tab.evaluate(readTransitions), none, 'the system setting');
        await tab.emulateMedia({ reducedMotion: 'no-preference' });
        await tab.evaluate(() => { document.documentElement.dataset.muxuiMotion = 'reduced'; });
        assert.deepEqual(await tab.evaluate(readTransitions), none, 'a data-muxui-motion scope');
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  });
}
