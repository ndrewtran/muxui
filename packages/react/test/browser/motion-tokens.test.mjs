import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { browserEngines, launchBrowser, packageRoot } from './harness.mjs';

// The motion tokens follow the inputs motion.mjs reads: the system setting, or a reduced scope or overlay marker on the element
// or an ancestor, reduces them, and a full scope turns neither back on.
const body = `
  <div id="plain"></div>
  <section data-muxui-motion="full"><div id="in-full"></div>
    <section data-muxui-motion="reduced"><div id="in-full-reduced"></div></section>
  </section>
  <section data-muxui-motion="reduced"><div id="in-reduced"></div>
    <section data-muxui-motion="full"><div id="in-reduced-full"></div></section>
  </section>
  <section data-muxui-motion-reduced><section data-muxui-motion="full"><div id="in-marker-full"></div></section></section>`;
const ids = ['plain', 'in-full', 'in-full-reduced', 'in-reduced', 'in-reduced-full', 'in-marker-full'];
// Tokens in the reduced delta: interaction, reveal and content-resize keep their authored timing in both sets.
const FULL = { state: '250ms', modal: '400ms', exit: '120ms' };
const REDUCED = { state: '0ms', modal: '0ms', exit: '0ms' };

for (const engine of browserEngines()) {
  test(`${engine}: motion tokens reduce under the system setting and reduced scopes, and a full scope overrides neither`, { timeout: 60_000 }, async () => {
    const css = await readFile(resolve(packageRoot, 'generated/styles.css'), 'utf8');
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage();
      await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`);
      const read = () => page.evaluate((elementIds) => Object.fromEntries(elementIds.map((id) => {
        const style = getComputedStyle(document.getElementById(id));
        const token = (name) => style.getPropertyValue(`--muxui-semantic-motion-${name}`).trim();
        return [id, { state: token('state-transition-duration'), modal: token('modal-transition-duration'), exit: token('exit-duration') }];
      })), ids);

      for (const reducedMotion of ['no-preference', 'reduce']) {
        await page.emulateMedia({ reducedMotion });
        const system = reducedMotion === 'reduce';
        for (const root of [null, 'full', 'reduced']) {
          await page.evaluate((value) => {
            if (value) document.documentElement.setAttribute('data-muxui-motion', value);
            else document.documentElement.removeAttribute('data-muxui-motion');
          }, root);
          const unscoped = system || root === 'reduced' ? REDUCED : FULL;
          const label = `${reducedMotion}, root ${root ?? 'unset'}`;
          assert.deepEqual(await read(), {
            plain: unscoped,
            'in-full': unscoped,
            'in-full-reduced': REDUCED,
            'in-reduced': REDUCED,
            'in-reduced-full': REDUCED,
            'in-marker-full': REDUCED,
          }, label);
        }
      }
    } finally {
      await browser.close();
    }
  });
}
