import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit } from 'playwright-core';
import { createServer } from 'vite';
import { requireChrome } from '../../../../tests/fixtures/chrome-path.mjs';

export const packageRoot = resolve(import.meta.dirname, '../..');
export const repositoryRoot = resolve(packageRoot, '../..');

const engines = { chromium, firefox, webkit };

/**
 * The engines an opt-in cross-engine test runs in: `MUXUI_BROWSER_ENGINES`
 * (comma-separated `chromium`, `firefox`, `webkit`), else Chromium alone.
 * Firefox and WebKit use Playwright's managed builds; install them with
 * `pnpm --filter @muxui/react exec playwright-core install firefox webkit`.
 */
export function browserEngines() {
  const names = (process.env.MUXUI_BROWSER_ENGINES || 'chromium').split(',').map((name) => name.trim()).filter(Boolean);
  const unknown = names.filter((name) => !Object.hasOwn(engines, name));
  if (unknown.length > 0) throw new Error(`MUXUI_BROWSER_ENGINES has unknown engines: ${unknown.join(', ')}`);
  return [...new Set(names)];
}

/** Launches headless Chrome, or Playwright's managed Firefox or WebKit build. */
export async function launchBrowser(engine = 'chromium') {
  if (engine === 'chromium') return chromium.launch({ executablePath: requireChrome(), headless: true });
  return engines[engine].launch({ headless: true });
}

/**
 * Settles a page opened with `waitUntil: 'load'` once its ready element is in view.
 * `load` covers the static module graph (module scripts block it), so `networkidle`
 * only added a fixed 500 ms quiet window per open. What it hid is the
 * `font-display: swap` web fonts, which can still be loading at `load` and move
 * layout when they land: wait for them, then two frames so layout and paint have
 * used them. Call it after the ready-element wait, since first render requests the fonts.
 */
export async function awaitFontsAndFrames(page) {
  await withDeadline(
    page.evaluate(() => document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))),
    5_000,
    'web fonts and two frames',
  );
}

/**
 * Resolves or rejects as `promise` does, but rejects with an error naming `label`
 * once `ms` pass first, so a wait that can stall (an animation frame poll,
 * `animation.finished`) fails by name instead of at the file's kill limit. The
 * underlying work is not cancelled.
 */
export async function withDeadline(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} did not finish within ${ms} ms`)), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Keeps file chooser interception on until the returned release is called.
 * Playwright switches the browser's interception in the background when a page
 * gains its first `filechooser` listener and when it loses its last, and a test
 * does not wait for it, so a key press sent straight after
 * `waitForEvent('filechooser')` can arrive first and open the picker unseen.
 * This holds one listener, and its round trip reaches the page behind the
 * command that turns interception on.
 */
export async function holdFileChooserInterception(page) {
  const hold = () => {};
  page.on('filechooser', hold);
  await page.evaluate(() => {});
  return () => page.off('filechooser', hold);
}

// The union of bare dependencies the browser fixtures import.
const optimizeDepsInclude = [
  'react',
  'react-dom',
  'react-dom/client',
  'react-aria',
  'react-aria-components',
  'motion',
  'motion/react',
  'motion/react-m',
  'motion/react-sync',
  'lucide-react',
];

/** The shared HTML document shell; `entry` is the module script that hydrates `body`. */
export function pageShell({ attributes = '', head = '', bodyAttributes = '', body = '', entry }) {
  const script = entry ? `<script type="module" src="${entry}"></script>` : '';
  return `<!doctype html><html${attributes ? ` ${attributes}` : ''}><head><meta charset="utf-8"><link rel="icon" href="data:,">${head}</head><body${bodyAttributes ? ` ${bodyAttributes}` : ''}>${body}${script}</body></html>`;
}

/**
 * Starts a Vite dev server for one browser test file on a random local port.
 *
 * - `root`: `'package'` serves `packages/react` at `/`; `'repository'` serves
 *   the repository root, so package files live under `/packages/react/`.
 * - `entries`: real modules, relative to the root, that Vite scans before the
 *   first request so dependency optimisation never reloads a running page.
 *   Pass the module each page's script loads, even with `root: 'repository'`:
 *   without it Vite finds the dependencies while the page loads, re-optimises,
 *   and answers requests already in flight with 504 "Outdated Optimize Dep",
 *   which blanks or reloads the page on a slow runner.
 * - `pages`: HTML documents keyed by pathname; a function receives the request URL.
 * - `modules`: virtual module source keyed by request path.
 * - `middleware`: an extra connect handler that runs before `pages`.
 * - `aliasReact`: resolves React from this package at the repository root, for
 *   virtual modules whose React imports no scanned entry reveals.
 * - `alias`: extra module aliases, such as `@muxui/react` for a catalog source
 *   that imports the package by its public name.
 *
 * Each server gets its own dependency cache, removed by `close()`.
 */
export async function startServer({ root = 'package', entries, pages = {}, modules = {}, middleware, aliasReact = false, alias = {} } = {}) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'muxui-browser-vite-'));
  const moduleIds = new Map(Object.keys(modules).map((path) => [path, resolve(import.meta.dirname, `.${path}`)]));
  const moduleSources = new Map(Object.entries(modules).map(([path, source]) => [moduleIds.get(path), source]));
  const server = await createServer({
    configFile: false,
    root: root === 'repository' ? repositoryRoot : packageRoot,
    cacheDir,
    logLevel: 'error',
    // Dedupe resolves React from the root, which only the package root can do.
    resolve: root === 'package' ? { dedupe: ['react', 'react-dom'], alias } : aliasReact ? {
      alias: { react: resolve(packageRoot, 'node_modules/react'), 'react-dom': resolve(packageRoot, 'node_modules/react-dom'), ...alias },
    } : { alias },
    // Pre-bundle only where the list resolves to this package's React; elsewhere a
    // stray copy would duplicate React, so those servers rely on `entries` scanning.
    optimizeDeps: { entries, include: root === 'package' || aliasReact ? optimizeDepsInclude : undefined },
    // No file watcher and no HMR: test servers only serve, so many can share one checkout.
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false, fs: { allow: [repositoryRoot, cacheDir] } },
    plugins: [{
      name: 'muxui-browser-harness',
      resolveId: (id) => moduleIds.get(id),
      load: (id) => moduleSources.get(id),
      configureServer(vite) {
        if (middleware) vite.middlewares.use(middleware);
        vite.middlewares.use((request, response, next) => {
          const url = new URL(request.url ?? '/', 'http://127.0.0.1');
          const page = pages[url.pathname];
          if (page === undefined) return next();
          response.statusCode = 200;
          response.setHeader('content-type', 'text/html; charset=utf-8');
          response.end(typeof page === 'function' ? page(url) : page);
        });
      },
    }],
  });
  const closeAndRemove = async () => {
    await settleOptimizer(server);
    await server.close();
    // Retries cover a bundler write that lands between the listing and the removal of a folder.
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  };
  try {
    await server.listen();
  } catch (error) {
    await closeAndRemove();
    throw error;
  }
  const address = server.httpServer?.address();
  if (!address || typeof address !== 'object') throw new Error('Vite did not report a listening port.');
  return { server, url: `http://127.0.0.1:${address.port}`, close: closeAndRemove };
}

/**
 * Waits for the dependency pre-bundle in flight to commit. Vite's `close()` does not
 * cancel or await a pre-bundle that its crawl-end step has already taken over, so the
 * bundler kept writing `deps_temp_*` while the cache folder was removed (ENOTEMPTY)
 * or after it (a leaked folder). Each pending dependency holds a `processing` promise
 * until its batch commits; a batch can discover more, so loop until none is pending.
 * Bounded, so a pre-bundle that never settles cannot hang `close()`.
 */
async function settleOptimizer(server) {
  const optimizer = server.environments.client.depsOptimizer;
  if (!optimizer) return;
  const deadline = Date.now() + 30_000;
  await optimizer.scanProcessing;
  for (;;) {
    const pending = Object.values(optimizer.metadata.discovered).map((dep) => dep.processing).filter(Boolean);
    const left = deadline - Date.now();
    if (pending.length === 0 || left <= 0) return;
    try {
      await withDeadline(Promise.all(pending), left, 'Vite dependency pre-bundle');
    } catch {
      return;
    }
  }
}
