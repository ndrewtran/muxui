// ci-needs: storybook
// The typed API reference's fragments and printing, on CommandPalette's long Docs page: a fragment opens and scrolls to its
// part or type on load, on a hash change and on Back and Forward, and printing shows every part and type and puts them back.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createAuditResources } from './helpers/storybook-server.mjs';
import {
  commandPaletteFragments,
  typedReferenceSelection,
  typedReferenceSession,
  waitForFragmentShown,
  waitForStableHeight,
} from './helpers/typed-reference-session.mjs';

test('Storybook typed API reference opens and scrolls to the part or type a fragment names, on load, on a hash change, and on Back and Forward', {
  skip: (() => {
    const selection = typedReferenceSelection();
    if (selection.skip) return selection.skip;
    return selection.families.includes('CommandPalette') ? false : 'CommandPalette is outside the selected families';
  })(),
  timeout: 120_000,
}, async (t) => {
  const resources = createAuditResources(t.signal);
  try {
    const session = await typedReferenceSession(t.signal, resources);
    const { url, ids } = await commandPaletteFragments(session);

    // A cold load at a fragment, with nothing yet settled: the part and the type each open and end in view.
    for (const [kind, id] of Object.entries(ids)) {
      const page = await session.newPage();
      await page.goto(`${url}#${id}`, { waitUntil: 'domcontentloaded' });
      await page.locator('[data-typed-reference]').waitFor();
      await waitForStableHeight(page);
      await waitForFragmentShown(page, `cold load at a ${kind} fragment`);
      await page.close();
    }

    const page = await session.newPage();
    const closeTarget = () => page.evaluate(() => { document.getElementById(decodeURIComponent(location.hash.slice(1))).open = false; });
    await page.goto(`${url}#${ids.part}`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-typed-reference]').waitFor();
    await waitForStableHeight(page);
    await waitForFragmentShown(page, 'cold load before the hash changes');
    // The reader closes the part, then follows a link to a type: the type opens and is in view.
    await closeTarget();
    await page.evaluate((id) => { location.hash = id; }, ids.type);
    await waitForFragmentShown(page, 'a hash change to a type');
    // Back returns to the part they had closed, which opens again and is in view; Forward returns to the type, closed meanwhile.
    await closeTarget();
    await page.goBack();
    assert.equal(new URL(page.url()).hash, `#${ids.part}`, 'Back returns to the part fragment');
    await waitForFragmentShown(page, 'Back to a part that was closed');
    await closeTarget();
    await page.goForward();
    assert.equal(new URL(page.url()).hash, `#${ids.type}`, 'Forward returns to the type fragment');
    await waitForFragmentShown(page, 'Forward to a type that was closed');
    // Leaving the page and coming Back returns to the fragment with its target open and in view, whether the page reloads or comes from the cache.
    await closeTarget();
    await page.goto('about:blank');
    await page.goBack();
    await page.locator('[data-typed-reference]').waitFor();
    await waitForStableHeight(page);
    await waitForFragmentShown(page, 'Back from another document');
  } finally {
    await resources.close();
  }
});

/** How many pages a PDF has, counted from its page objects. */
const pdfPages = (pdf) => (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/gu) ?? []).length;

test('Storybook typed API reference prints every part and type, and puts back what printing opened', {
  skip: (() => {
    const selection = typedReferenceSelection();
    if (selection.skip) return selection.skip;
    return selection.families.includes('CommandPalette') ? false : 'CommandPalette is outside the selected families';
  })(),
  timeout: 120_000,
}, async (t) => {
  const resources = createAuditResources(t.signal);
  try {
    const session = await typedReferenceSession(t.signal, resources);
    const page = await session.newPage();
    await page.goto(session.docsUrl('CommandPalette'), { waitUntil: 'domcontentloaded' });
    await page.locator('[data-typed-reference]').waitFor();
    await waitForStableHeight(page);
    const states = () => page.evaluate(() => [...document.querySelectorAll('[data-typed-reference] details')].map((details) => details.open));
    const rows = '[data-typed-reference] tr[data-prop]';
    // The reader has opened one declaration of their own, which must stay as they left it.
    await page.locator('[data-typed-reference] details[data-type] > summary').last().click();
    const before = await states();
    assert.ok(before.includes(false) && before.includes(true), 'the page starts with some disclosures closed and one open');
    const onScreen = await page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((row) => row.checkVisibility()).length, rows);
    // The recorder listens after the page's own handlers, so it sees what printing leaves open.
    await page.evaluate((selector) => {
      const measure = () => ({
        closed: document.querySelectorAll('[data-typed-reference] details:not([open])').length,
        rows: [...document.querySelectorAll(selector)].filter((row) => row.checkVisibility()).length,
        declarations: [...document.querySelectorAll('[data-typed-reference] [data-type] pre')].filter((pre) => pre.checkVisibility()).length,
      });
      window.printLog = [];
      window.addEventListener('beforeprint', () => window.printLog.push(measure()));
      window.addEventListener('afterprint', () => window.printLog.push(measure()));
    }, rows);
    // The browser's own print path (a PDF of the page) dispatches beforeprint and afterprint.
    const printed = await page.pdf({ format: 'A4' });
    const [during, after] = await page.evaluate(() => window.printLog);
    const totals = await page.evaluate((selector) => ({ rows: document.querySelectorAll(selector).length, declarations: document.querySelectorAll('[data-typed-reference] [data-type] pre').length }), rows);
    assert.ok(onScreen < totals.rows, `the page hides most of its ${totals.rows} rows until they are opened (it shows ${onScreen})`);
    assert.equal(during.closed, 0, 'printing opens every part and type');
    assert.equal(during.rows, totals.rows, `printing shows all ${totals.rows} rows`);
    assert.equal(during.declarations, totals.declarations, `printing shows all ${totals.declarations} type declarations`);
    assert.deepEqual(await states(), before, 'what printing opened is put back and what the reader opened stays open');
    assert.equal(after.closed, before.filter((open) => !open).length, 'the page is closed again after printing');
    // The PDF is as long as the page printed with everything open by hand.
    await page.evaluate(() => document.querySelectorAll('[data-typed-reference] details').forEach((details) => { details.open = true; }));
    const expanded = await page.pdf({ format: 'A4' });
    assert.equal(pdfPages(printed), pdfPages(expanded), 'the printed page is the page with every part and type open');
    assert.ok(pdfPages(printed) > 1, 'the printed page has pages');
    // Where the browser can show the content of a closed details element, printing needs no script to show every row.
    const fallback = await session.newPage();
    await fallback.goto(session.docsUrl('CommandPalette'), { waitUntil: 'domcontentloaded' });
    await fallback.locator('[data-typed-reference]').waitFor();
    if (await fallback.evaluate(() => CSS.supports('selector(::details-content)'))) {
      const visible = () => fallback.evaluate((selector) => ({ shown: [...document.querySelectorAll(selector)].filter((row) => row.checkVisibility()).length, total: document.querySelectorAll(selector).length, open: document.querySelectorAll('[data-typed-reference] details[open]').length }), rows);
      const screen = await visible();
      assert.ok(screen.shown < screen.total, 'on screen most rows are hidden');
      await fallback.emulateMedia({ media: 'print' });
      const print = await visible();
      assert.equal(print.shown, print.total, 'in print every row is shown');
      assert.equal(print.open, screen.open, 'without opening anything: no script ran');
    }
  } finally {
    await resources.close();
  }
});
