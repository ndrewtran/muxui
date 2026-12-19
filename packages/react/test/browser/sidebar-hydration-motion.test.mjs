import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import test from 'node:test';
import { awaitFontsAndFrames, browserEngines, launchBrowser, packageRoot, pageShell, startServer } from './harness.mjs';
import { pollUntil } from './grid-list-probes.mjs';

// A server-rendered page whose state settles just after hydration, in a mount effect: one Sidebar folds its rail, as a
// shell does for a narrow window, and a second Root without a Provider closes a Section the viewer closed last time.
// Nothing may animate then; a later Toggle press and an ordinary hover still do.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const FIXTURE = `const Icon = ({ className }) => React.createElement('svg', { className, viewBox: '0 0 24 24', 'aria-hidden': true }, React.createElement('rect', { x: 4, y: 4, width: 16, height: 16 }));
function App() {
  const h = React.createElement;
  const [collapsed, setCollapsed] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  React.useEffect(() => { setCollapsed(true); setOpen(false); }, []);
  const rows = Array.from({ length: 12 }, (_, index) => h(Sidebar.NavItem, { key: index, href: '#row-' + index, icon: Icon, badge: index % 3 ? undefined : String(index) }, 'Row ' + index));
  return h(MuxProvider, { locale: 'en-US' }, h(Sidebar.Provider, { collapsed, onCollapsedChange: setCollapsed },
    h('div', { style: { display: 'flex', blockSize: '40rem' } },
      h(Sidebar.Root, { 'aria-label': 'Workspace' },
        h(Sidebar.Header, null, h(Sidebar.Search)),
        h(Sidebar.NavList, { 'aria-label': 'Workspace' },
          h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home'),
          h(Sidebar.NavItem, { href: '#inbox', icon: Icon, badge: '3', current: true }, 'Inbox'),
          h(Sidebar.NavItem, { icon: Icon, items: [{ href: '#now', label: 'Now' }, { href: '#next', label: 'Next' }] }, 'Roadmap'),
          h(Sidebar.Section, { label: 'Rows' }, rows)),
        h(Sidebar.AccountCard, { name: 'Sample user', email: 'sample@example.com' })),
      h('main', null, h(Sidebar.Toggle)))),
    h(Sidebar.Root, { 'aria-label': 'Library' },
      h(Sidebar.NavList, { 'aria-label': 'Library' },
        h(Sidebar.Section, { label: 'Shelves', collapsible: true, expanded: open, onExpandedChange: setOpen }, rows))));
}`;

function serverMarkup() {
  const script = `
    const React = (await import('react')).default;
    const { renderToString } = await import('react-dom/server');
    const { Sidebar } = await import(${JSON.stringify(resolve(packageRoot, 'src/supplemental/sidebar.ts'))});
    const { MuxProvider } = await import(${JSON.stringify(resolve(packageRoot, 'src/mux-provider.ts'))});
    ${FIXTURE}
    process.stdout.write(renderToString(React.createElement(App)));`;
  return execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: packageRoot, encoding: 'utf8' });
}

for (const engine of browserEngines()) {
  test(`a server-rendered Sidebar starts no transition on hydration, and still transitions afterwards, in ${engine}`, { timeout: 90_000 }, async () => {
    const markup = serverMarkup();
    assert.doesNotMatch(markup, /data-muxui-collapsed|data-muxui-sidebar-ready/u, 'the server draws the open sidebar, not yet ready');
    // Hydration waits for the test, so the listener is in place first.
    const entry = `import React from 'react';
      import { hydrateRoot } from 'react-dom/client';
      import { Sidebar } from '/src/supplemental/sidebar.ts';
      import { MuxProvider } from '/src/mux-provider.ts';
      ${FIXTURE}
      await new Promise((resolve) => { window.__hydrate = resolve; });
      hydrateRoot(document.getElementById('root'), React.createElement(App), { onRecoverableError: (error) => window.__errors.push(String(error)) });`;
    const { url, close } = await startServer({
      entries: ['src/supplemental/sidebar.ts', 'src/mux-provider.ts'],
      pages: { '/sidebar-hydration.html': pageShell({ attributes: 'data-muxui-color-scheme="light"', head: '<link rel="stylesheet" href="/generated/styles.css">', bodyAttributes: 'style="margin: 0"', body: `<div id="root">${markup}</div>`, entry: '/sidebar-hydration-entry.mjs' }) },
      modules: { '/sidebar-hydration-entry.mjs': entry },
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
      const messages = [];
      page.on('pageerror', (error) => messages.push(error.message));
      await page.addInitScript(() => {
        window.__errors = [];
        window.__runs = [];
        document.addEventListener('transitionrun', (event) => {
          const target = event.target;
          window.__runs.push(`${target.className?.baseVal ?? target.className} ${event.propertyName}`);
        }, true);
      });
      await page.goto(`${url}/sidebar-hydration.html`, { waitUntil: 'load' });
      await page.waitForFunction(() => typeof window.__hydrate === 'function');
      await awaitFontsAndFrames(page);
      assert.deepEqual(await page.evaluate(() => window.__runs), [], 'nothing transitions before hydration');

      await page.evaluate(() => window.__hydrate());
      const root = page.locator('aside.muxui-sidebar');
      await page.waitForFunction(() => [...document.querySelectorAll('aside.muxui-sidebar')].every((root) => root.hasAttribute('data-muxui-sidebar-ready')), null, { timeout: 5000 });
      // The page's mount effect folded the rail and closed the Section, so there was state to animate.
      assert.equal(await root.first().getAttribute('data-muxui-collapsed'), '');
      assert.equal(await page.getByRole('button', { name: 'Toggle sidebar' }).getAttribute('aria-expanded'), 'false');
      assert.equal(await page.getByRole('button', { name: 'Shelves' }).getAttribute('aria-expanded'), 'false');
      assert.equal(await root.last().locator('.muxui-sidebar__section-items').getAttribute('hidden'), '');
      await awaitFontsAndFrames(page);
      assert.deepEqual(await page.evaluate(() => window.__runs), [], 'no transition starts on hydration');
      assert.deepEqual(await page.evaluate(() => window.__errors), [], 'hydration matched the server markup');

      // Unfolding by the Toggle animates Root's width on the fold clock.
      await page.getByRole('button', { name: 'Toggle sidebar' }).click();
      await pollUntil(page, () => window.__runs.some((run) => /^muxui-sidebar (inline-size|width)$/u.test(run)), null, { message: 'unfolding transitions the width', report: () => window.__runs.join(', ') });
      await page.waitForFunction(() => document.querySelector('aside.muxui-sidebar').getAnimations({ subtree: true }).length === 0, null, { timeout: 5000 });

      // An ordinary hover still transitions a row's background.
      await page.evaluate(() => { window.__runs = []; });
      await page.locator('a.muxui-sidebar__nav-link[href="#home"]').hover();
      await pollUntil(page, () => window.__runs.some((run) => run.includes('muxui-sidebar__nav-link') && run.includes('background')), null, { message: 'hover transitions the row', report: () => window.__runs.join(', ') });
      assert.deepEqual(messages, [], messages.join('\n'));
    } finally {
      await browser?.close();
      await close();
    }
  });
}
