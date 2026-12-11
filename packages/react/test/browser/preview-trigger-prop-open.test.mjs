import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

// A preview opened through its props (defaultOpen, or a controlled open) joins one-at-a-time as a hovered one does: an
// unrelated preview that opens closes it, and it closes others, and while it is open the next preview opens at once.
// A controlled preview that declines a close is asked again by the next preview that opens. A render React throws away
// leaves the preview as it was committed. Runs in StrictMode, in every engine named by MUXUI_BROWSER_ENGINES (see
// harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  window.changes = [];
  window.marks = [];
  const mark = (label) => window.marks.push([label, performance.now()]);
  document.addEventListener('pointerover', (event) => {
    const link = event.target.closest?.('a[id]');
    if (link && !link.contains(event.relatedTarget)) mark('over ' + link.id);
  }, true);
  const never = new Promise(() => {});
  function Suspends() {
    React.use(never);
    return null;
  }
  function Card({ name, left, ...props }) {
    return h('div', { style: { position: 'absolute', left, top: 200 } },
      h(PreviewTrigger, { 'aria-label': name, className: name + '-card', closeDelay: 100, placement: 'bottom-start',
        trigger: h('a', { id: name + '-link', href: '#' + name }, name), ...props },
        h('div', { style: { width: 160, height: 40 } }, name + ' details')));
  }
  function App() {
    // Each card's controlled open state, or undefined for an uncontrolled card. ?decline makes a controlled open card
    // that never accepts a close.
    const [open, setOpen] = React.useState({ a: params.has('decline') ? true : undefined, b: params.has('controlled') ? false : undefined });
    const [disabled, setDisabled] = React.useState(false);
    const [suspended, setSuspended] = React.useState(false);
    React.useEffect(() => {
      window.setOpen = (name, value) => setOpen((current) => ({ ...current, [name]: value }));
      // A transition that disables card a and suspends for ever: React renders it and throws the render away.
      window.disableInSuspendedTransition = () => React.startTransition(() => {
        setDisabled(true);
        setSuspended(true);
      });
      document.documentElement.dataset.ready = 'true';
    }, []);
    const handler = (name) => (next) => {
      window.changes.push(name + ' ' + next);
      mark(name + ' ' + next);
      if (open[name] !== undefined && !(name === 'a' && params.has('decline'))) setOpen((current) => ({ ...current, [name]: next }));
    };
    return h(React.Fragment, null,
      h(Card, { name: 'a', left: 40, delay: 300, open: open.a, defaultOpen: params.has('defaultA'), disabled, onOpenChange: handler('a') }),
      h(Card, { name: 'b', left: 400, delay: 900, open: open.b, onOpenChange: handler('b') }),
      h(Card, { name: 'c', left: 760, delay: 300, onOpenChange: handler('c') }),
      suspended && h(Suspends));
  }
  createRoot(document.getElementById('root')).render(h(React.StrictMode, null, h(App)));`;

const WAIT = { polling: 50, timeout: 3000 };

let server;
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], modules: { '/entry.mjs': entry }, pages: { '/prop-open.html': () => pageShell({ body: '<div id="root"></div>', entry: '/entry.mjs' }) } });
});
after(async () => {
  await server?.close();
});

const visible = (page) => page.evaluate(() => ['a', 'b', 'c'].filter((name) => document.querySelector(`.${name}-card`)));
const changes = (page) => page.evaluate(() => window.changes);
const markAt = (page, label) => page.evaluate((label) => window.marks.find(([name]) => name === label)?.[1], label);

/** Moves the pointer to the middle of card `name`'s link. */
async function hover(page, name) {
  const box = await page.locator(`#${name}-link`).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 });
}

/** Moves the pointer to an empty corner of the page. */
const away = (page) => page.mouse.move(980, 580, { steps: 2 });

for (const engine of browserEngines()) {
  let browser;
  const withPage = (query, body) => async () => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 600 } });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`${server.url}/prop-open.html${query}`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
      await awaitFontsAndFrames(page);
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a preview opened through its props joins one-at-a-time in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('a controlled open closes a card open from defaultOpen', withPage('?defaultA&controlled', async (page) => {
      assert.deepEqual(await visible(page), ['a']);
      await page.evaluate(() => window.setOpen('b', true));
      await page.waitForFunction(() => window.changes.includes('a false'), undefined, WAIT);
      await page.waitForFunction(() => !document.querySelector('.a-card'), undefined, WAIT);
      assert.deepEqual(await visible(page), ['b']);
    }));

    await t.test('hovering another trigger while a defaultOpen card is open swaps at once', withPage('?defaultA', async (page) => {
      await hover(page, 'b');
      await page.waitForFunction(() => window.changes.includes('b true'), undefined, WAIT);
      const waited = (await markAt(page, 'b true')) - (await markAt(page, 'over b-link'));
      assert.ok(waited < 450, `b opened ${Math.round(waited)}ms after the pointer reached it, not at once; its delay is 900ms`);
      await page.waitForFunction(() => !document.querySelector('.a-card'), undefined, WAIT);
      assert.deepEqual(await changes(page), ['a false', 'b true']);
    }));

    await t.test('a controlled card that declines a close is asked again by the next preview that opens', withPage('?decline', async (page) => {
      await hover(page, 'c');
      await page.waitForFunction(() => window.changes.includes('c true'), undefined, WAIT);
      await away(page);
      await page.waitForFunction(() => window.changes.includes('c false'), undefined, WAIT);
      await page.waitForFunction(() => !document.querySelector('.c-card'), undefined, WAIT);
      await hover(page, 'b');
      await page.waitForFunction(() => window.changes.includes('b true'), undefined, WAIT);
      assert.deepEqual((await changes(page)).filter((change) => change.startsWith('a ')), ['a false', 'a false'], `${await changes(page)}`);
      assert.deepEqual(await visible(page), ['a', 'b'], 'a declined both closes');
    }));
  });

  test(`a render React throws away leaves the preview as committed in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('a suspended transition that disables a card leaves its hover open working', withPage('', async (page) => {
      await page.evaluate(() => window.disableInSuspendedTransition());
      // Two frames, so React has rendered the transition and suspended.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await hover(page, 'a');
      await page.waitForFunction(() => window.changes.includes('a true'), undefined, WAIT);
      assert.deepEqual(await visible(page), ['a']);
    }));
  });

  after(async () => {
    await browser?.close();
  });
}
