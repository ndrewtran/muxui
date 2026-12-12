import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { contrastRatio } from '../support/contrast.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';
import { clearPadding, readLayout, readPaddingRows, systemColors } from './ring-band-support.mjs';

// A preview card whose text scrolls and holds nothing Tab can reach puts a Tab stop on its content, which Tab from the
// trigger reaches, so the keyboard can scroll it; the card then shows the Popover's inset ring in its text colour, and
// a scroll key at either end stays in the card, and its text scrolls under bands in the block padding without crossing
// the ring. React Aria writes tabIndex -1 on the card itself and its Tab search from the trigger skips the card, so the
// stop is the content inside it. Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const entry = `import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { PreviewTrigger } from '/src/overlays.ts';
  import '/generated/styles.css';
  const h = React.createElement;
  const params = new URLSearchParams(location.search);
  const content = params.get('content') ?? 'text';
  const SENTENCE = 'The quarterly report lists every change to the shared budget, who approved it, and when it took effect.';
  const paragraphs = (count) => Array.from({ length: count }, (_, index) => h('p', { key: index }, (index + 1) + '. ' + SENTENCE));
  // window.addLink() adds a link to the content while the card is open.
  function App() {
    const [link, setLink] = React.useState(content === 'link');
    React.useEffect(() => {
      window.addLink = () => setLink(true);
      document.documentElement.dataset.ready = 'true';
    }, []);
    return h('main', null,
      h('header', { style: { position: 'fixed', top: 0, insetInline: 0, display: 'flex', gap: '16px', padding: '8px 16px' } },
        h('button', { id: 'before', type: 'button', tabIndex: 0 }, 'Before'),
        h(PreviewTrigger, { 'aria-label': 'Report', delay: 50, closeDelay: 200, placement: 'bottom-start', trigger: h('a', { id: 'trigger', href: '#report' }, 'Report') },
          content === 'short' ? paragraphs(2) : paragraphs(30),
          link && h('a', { id: 'inside', href: '#full' }, 'Read the full report')),
        h('button', { id: 'after', type: 'button', tabIndex: 0 }, 'After')),
      h('div', { style: { height: '2400px' } }));
  }
  createRoot(document.getElementById('root')).render(h(App));`;

const documentHtml = (url) => pageShell({
  attributes: url.searchParams.get('scheme') === 'dark' ? 'data-muxui-color-scheme="dark"' : '',
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-canvas);"',
  body: '<div id="root"></div>',
  entry: '/entry.mjs',
});
const WAIT = { polling: 50, timeout: 3000 };

let server;
before(async () => {
  server = await startServer({ entries: ['src/overlays.ts'], modules: { '/entry.mjs': entry }, pages: { '/preview.html': documentHtml } });
});
after(async () => {
  await server?.close();
});

/** Loads the page with `query`, focuses the trigger from the keyboard, and waits for the card to open and settle. */
async function openCard(page, query = '') {
  await page.goto(`${server.url}/preview.html?${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true', undefined, WAIT);
  await awaitFontsAndFrames(page);
  await page.evaluate(() => document.querySelector('#before').focus());
  await page.keyboard.press('Tab');
  // Opacity can reach 1 before the entry motion's transform ends; a layout read before then sees a line mid-move.
  await page.waitForFunction(() => {
    const card = document.querySelector('.muxui-preview-trigger');
    return card && document.activeElement?.id === 'trigger' && Number(getComputedStyle(card).opacity) >= 0.9999
      && card.getAnimations({ subtree: true }).every((animation) => animation.playState !== 'running');
  }, undefined, WAIT);
  await awaitFontsAndFrames(page);
}

const content = '.muxui-preview-trigger__content';
const waitForStop = (page, value) => page.waitForFunction(([selector, expected]) => document.querySelector(selector)?.getAttribute('tabindex') === expected, [content, value], WAIT);
const isOpen = (page) => page.evaluate(() => document.querySelector('.muxui-preview-trigger') !== null && document.querySelector('#trigger').getAttribute('aria-expanded') === 'true');

/** The card's outline, its text colour, whether the content has visible focus, and the ring and card as painted. */
function readCard(page) {
  return page.evaluate((selector) => {
    const card = document.querySelector('.muxui-preview-trigger');
    const style = getComputedStyle(card);
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const paint = (layers) => {
      for (const color of ['white', ...layers]) {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return { r, g, b };
    };
    const ground = [getComputedStyle(document.body).backgroundColor, style.backgroundColor];
    const node = document.querySelector(selector);
    return {
      focused: document.activeElement === node,
      focusVisible: node.matches(':focus-visible'),
      outline: { style: style.outlineStyle, width: style.outlineWidth, offset: style.outlineOffset, color: style.outlineColor },
      text: getComputedStyle(node).color,
      ring: paint([...ground, style.outlineColor]),
      surface: paint(ground),
    };
  }, content);
}

for (const engine of browserEngines()) {
  let browser;
  const withPage = async (body, options = {}) => {
    browser ??= await launchBrowser(engine);
    const context = await browser.newContext({ viewport: { width: 1000, height: 300 }, ...options });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await body(page);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  };

  test(`a scrolling text-only preview card is a Tab stop the keyboard can scroll in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('Tab from the trigger reaches the content, which shows the ring, and scroll keys at the ends stay in the card', () => withPage(async (page) => {
      await openCard(page);
      await waitForStop(page, '0');
      // WebKit on macOS moves focus to links only with Option+Tab.
      await page.keyboard.press(engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
      await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
      const card = await readCard(page);
      assert.deepEqual({ focusVisible: card.focusVisible, outline: card.outline }, { focusVisible: true, outline: { style: 'solid', width: '2px', offset: '-4px', color: card.text } });
      assert.equal(await isOpen(page), true, 'the card is open with its content focused');

      await page.evaluate(() => {
        window.keys = [];
        window.addEventListener('keydown', (event) => window.keys.push({ key: event.key, prevented: event.defaultPrevented }));
        const node = document.querySelector('.muxui-preview-trigger');
        window.scrolling = false;
        node.addEventListener('scroll', () => { window.scrolling = true; });
        node.addEventListener('scrollend', () => { window.scrolling = false; });
      });
      await page.keyboard.press('End');
      await page.waitForFunction(() => {
        const node = document.querySelector('.muxui-preview-trigger');
        return node.scrollTop >= node.scrollHeight - node.clientHeight - 2 && !window.scrolling;
      }, undefined, WAIT);
      await page.keyboard.press('PageDown');
      await page.keyboard.press(' ');
      await page.keyboard.press('Home');
      await page.waitForFunction(() => document.querySelector('.muxui-preview-trigger')?.scrollTop === 0, undefined, WAIT);
      assert.equal(await page.evaluate(() => window.scrollY), 0, 'the page did not scroll');
      assert.equal(await isOpen(page), true, 'the card is still open');
      assert.deepEqual(await page.evaluate(() => window.keys), [
        { key: 'End', prevented: false },
        { key: 'PageDown', prevented: true },
        { key: ' ', prevented: true },
        { key: 'Home', prevented: false },
      ]);
    }));

    await t.test('the ring reaches 3:1 against the card on a light and a dark page', async () => {
      for (const scheme of ['light', 'dark']) {
        await withPage(async (page) => {
          await openCard(page, `scheme=${scheme}`);
          await waitForStop(page, '0');
          await page.keyboard.press(engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
          await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
          const card = await readCard(page);
          const ratio = contrastRatio(card.ring, card.surface);
          assert.equal(card.outline.style, 'solid', `${scheme} page`);
          assert.ok(ratio >= 3, `${scheme} page: the ring is ${ratio.toFixed(2)}:1 against the card`);
        });
      }
    });

    // React Aria's focus scope sends Tab and Shift+Tab from the card to the controls around the trigger; WebKit's Option+Tab
    // on macOS, which the scope leaves alone, follows the document order instead. Either way focus reaches a control.
    for (const back of [false, true]) {
      await t.test(`${back ? 'Shift+Tab' : 'Tab'} from the content moves focus to a control outside the card`, () => withPage(async (page) => {
        const tab = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
        await openCard(page);
        await waitForStop(page, '0');
        await page.keyboard.press(tab);
        await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
        await page.keyboard.press(back ? `Shift+${tab}` : tab);
        await page.waitForFunction(() => ['before', 'trigger', 'after'].includes(document.activeElement?.id), undefined, WAIT);
        if (tab === 'Tab') assert.equal(await page.evaluate(() => document.activeElement.id), back ? 'before' : 'after');
      }));
    }

    await t.test('a link inside, or content that fits, leaves no stop', () => withPage(async (page) => {
      await openCard(page, 'content=link');
      assert.equal(await page.locator(content).getAttribute('tabindex'), null);
      await openCard(page, 'content=short');
      assert.equal(await page.locator(content).getAttribute('tabindex'), null);
    }));

    await t.test('content that gains a link while its stop has focus keeps focus and the card until focus moves on', () => withPage(async (page) => {
      const tab = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      await openCard(page);
      await waitForStop(page, '0');
      await page.keyboard.press(tab);
      await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
      await page.evaluate(() => window.addLink());
      await page.waitForSelector('#inside', WAIT);
      // Longer than closeDelay, so a card closing on lost focus would be gone.
      await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)));
      assert.deepEqual({
        focused: await page.evaluate((selector) => document.activeElement === document.querySelector(selector), content),
        tabIndex: await page.locator(content).getAttribute('tabindex'),
        open: await isOpen(page),
      }, { focused: true, tabIndex: '-1', open: true });
      await page.evaluate(() => document.querySelector('#inside').focus());
      await waitForStop(page, null);
      assert.equal(await isOpen(page), true, 'the card is still open');
    }));

    await t.test('the ring is Highlight under forced colours, the band included', { skip: engine === 'webkit' && 'WebKit has no forced-colors mode' }, () => withPage(async (page) => {
      await openCard(page);
      await waitForStop(page, '0');
      await page.keyboard.press('Tab');
      await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
      const { outline, highlight } = await page.evaluate(() => {
        const card = document.querySelector('.muxui-preview-trigger');
        const style = getComputedStyle(card);
        const probe = card.appendChild(document.createElement('span'));
        probe.style.color = 'Highlight';
        const highlight = getComputedStyle(probe).color;
        probe.remove();
        return { outline: { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor }, highlight };
      });
      assert.deepEqual(outline, { style: 'solid', width: '2px', color: highlight });
      // The band over the text is Canvas and keeps the ring's top and bottom in Highlight.
      const system = await systemColors(page, ['Canvas', 'Highlight']);
      const rows = await readPaddingRows(page, '.muxui-preview-trigger', 30, { surface: [system.Canvas], ring: [system.Highlight] });
      assert.deepEqual(rows, { scrolled: 30, top: clearPadding(rows.top.length), bottom: clearPadding(rows.bottom.length) });
    }, { forcedColors: 'active' }));

    await t.test('a pointer press on the text draws no ring', () => withPage(async (page) => {
      await openCard(page);
      await waitForStop(page, '0');
      await page.locator(`${content} p`).nth(1).click();
      const card = await readCard(page);
      assert.deepEqual({ focusVisible: card.focusVisible, style: card.outline.style }, { focusVisible: false, style: 'none' });
    }));
  });

  test(`a focused scrolling preview card keeps its text off the ring in ${engine}`, { timeout: 60_000 }, async (t) => {
    await t.test('scrolled part-way, the text passes under a band in the card colour and never crosses the ring, and no line moves', async () => {
      const tab = engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab';
      for (const scheme of ['light', 'dark']) {
        await withPage(async (page) => {
          await openCard(page, `scheme=${scheme}`);
          await waitForStop(page, '0');
          const ringless = await readLayout(page, '.muxui-preview-trigger');
          await page.keyboard.press(tab);
          await page.waitForFunction((selector) => document.activeElement === document.querySelector(selector), content, WAIT);
          assert.deepEqual(await readLayout(page, '.muxui-preview-trigger'), ringless, `${scheme} page`);
          assert.equal(await page.locator(content).evaluate((node) => getComputedStyle(node).outlineStyle), 'none', 'the content draws no ring of its own');
          const rows = await readPaddingRows(page, '.muxui-preview-trigger', 30);
          assert.deepEqual(rows, { scrolled: 30, top: clearPadding(rows.top.length), bottom: clearPadding(rows.bottom.length) }, `${scheme} page`);
        });
      }
    });
  });

  after(async () => {
    await browser?.close();
  });
}
