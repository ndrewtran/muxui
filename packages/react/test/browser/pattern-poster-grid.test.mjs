import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { patternVariantExamples } from '../../../../tooling/audits/repository-policy/src/pattern-variants.mjs';
import { awaitFontsAndFrames, launchBrowser, packageRoot, pageShell, repositoryRoot, startServer } from './harness.mjs';
import { pollUntil, warmUpServer } from './grid-list-probes.mjs';

// The poster grid block's own column logic, in Chromium: the css-grid variant's container query and the virtualized
// variant's ResizeObserver tiers (useColumns) both give 2 columns below 40rem, 4 from 40rem and 6 from 64rem. The
// grid's keyboard, focus and selection behaviour is GridList's, tested in virtualizer-grid and grid-list-layout.

const variants = (await patternVariantExamples(repositoryRoot)).filter(({ patternSlug }) => patternSlug === 'poster-grid');
assert.deepEqual(variants.map(({ variantSlug }) => variantSlug), ['css-grid', 'virtualized'], 'the poster grid ships both variants');

const entry = (variant) => `
import React from 'react';
import { createRoot } from 'react-dom/client';
import * as Variant from '/${variant.source}';

const Example = Object.values(Variant).find((value) => typeof value === 'function');
const width = Number(new URLSearchParams(location.search).get('width'));
createRoot(document.getElementById('root')).render(React.createElement('div', { style: { inlineSize: width } }, React.createElement(Example)));
`;

const page = (url) => pageShell({
  attributes: 'data-muxui-color-scheme="light"',
  head: '<link rel="stylesheet" href="/packages/react/generated/styles.css">',
  bodyAttributes: 'style="margin: 16px; background: var(--muxui-semantic-surface-canvas)"',
  body: '<div id="root"></div>',
  entry: `/${url.searchParams.get('variant')}-entry.mjs`,
});

// Container width to the column count of its tier.
const tiers = [[400, 2], [900, 4], [1100, 6]];

test('poster grid variants take the block\'s column tiers and name a multiselectable grid', { timeout: 120_000 }, async () => {
  const { url, close } = await startServer({
    root: 'repository',
    aliasReact: true,
    alias: { '@muxui/react': resolve(packageRoot, 'generated/index.mjs') },
    entries: ['packages/react/generated/index.mjs', ...variants.map(({ source }) => source)],
    pages: { '/poster-grid.html': page },
    modules: Object.fromEntries(variants.map((variant) => [`/${variant.variantSlug}-entry.mjs`, entry(variant)])),
  });
  let browser;
  try {
    browser = await launchBrowser();
    await warmUpServer(browser, `${url}/poster-grid.html?variant=css-grid&width=900`, '[role="grid"] [role="row"]');
    const tab = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    tab.on('pageerror', (error) => errors.push(error.message));
    tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    for (const { variantSlug } of variants) {
      for (const [width, columns] of tiers) {
        await tab.goto(`${url}/poster-grid.html?variant=${variantSlug}&width=${width}`, { waitUntil: 'load' });
        await tab.locator('[role="grid"] [role="row"]').first().waitFor({ timeout: 15_000 });
        await awaitFontsAndFrames(tab);
        // The virtualized variant renders 2 columns first and takes its tier from the measured width.
        await pollUntil(tab, (expected) => {
          const rows = [...document.querySelectorAll('[role="row"]')];
          const top = rows[0].getBoundingClientRect().top;
          return rows.filter((row) => Math.abs(row.getBoundingClientRect().top - top) < 2).length === expected;
        }, columns, {
          message: `${variantSlug} at ${width}px shows ${columns} columns`,
          report: () => {
            const rows = [...document.querySelectorAll('[role="row"]')];
            const top = rows[0]?.getBoundingClientRect().top;
            return rows.filter((row) => Math.abs(row.getBoundingClientRect().top - top) < 2).length;
          },
          timeout: 10_000,
        });
      }
      const grid = tab.locator('[role="grid"]');
      assert.equal(await grid.getAttribute('aria-label'), 'Posters', variantSlug);
      assert.equal(await grid.getAttribute('aria-multiselectable'), 'true', `${variantSlug}: cards select in multiples`);
    }
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});
