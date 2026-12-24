import { awaitFontsAndFrames, launchBrowser, pageShell, startServer } from './harness.mjs';
import { warmUpServer } from './grid-list-probes.mjs';

// The pages of sidebar-tile.test.mjs, which also stand on their own as a comparison of every case of Sidebar.NavTile:
// `?view=cases` draws each case once in each variant, and `?view=fold` is a folding rail beside its Toggle.
// `scheme`, `dir`, `density`, `motion`, `open` (the open size, set on Root), `width` (a width of Root's own) and `folded` set the rest.

const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Avatar } from '/src/supplemental/avatar.ts';
import { Sidebar } from '/src/supplemental/sidebar.ts';

const h = React.createElement;
const params = new URLSearchParams(location.search);
const VARIANTS = ['edge', 'solid', 'cover'];
const Icon = ({ className }) => h('svg', { className, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, 'aria-hidden': true }, h('rect', { x: 4, y: 4, width: 16, height: 16, rx: 3 }));
const svg = (body) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">' + body + '</svg>');
const image = (src) => h('img', { src, alt: '' });
const plain = (color) => image(svg('<rect width="320" height="240" fill="' + color + '"/>'));
const PICTURES = {
  lantern: svg('<rect width="320" height="240" fill="#5f739f"/><rect y="200" width="320" height="40" fill="#7aa35c"/><path d="M110 110h100v90H110z" fill="#e9d9c0"/><path d="M80 110 160 40l80 70z" fill="#a04a78"/><path d="M96 96h128v14H96z" fill="#f0b64a"/><path d="M130 140h18v18h-18zM172 140h18v18h-18z" fill="#2b2b35"/>'),
  harbour: svg('<rect width="320" height="240" fill="#a9cfe4"/><rect y="150" width="320" height="90" fill="#2f7d8c"/><path d="M0 150 90 100l70 40 70-50 90 60z" fill="#6f93a6"/><path d="M60 60h16v110H60z" fill="#fff"/><path d="M60 84h16v18H60zM60 122h16v18H60z" fill="#c0392b"/><path d="M170 170h80l-16 26h-50z" fill="#d35400"/>'),
  beach: svg('<rect width="320" height="240" fill="#f4bb90"/><circle cx="110" cy="90" r="34" fill="#fbe3a6"/><rect y="100" width="320" height="70" fill="#3c96a3"/><rect y="150" width="320" height="90" fill="#d99a5c"/><path d="M210 160c30-30 60-20 70 0-20 26-52 24-70 0z" fill="#fff"/>'),
  owl: svg('<rect width="320" height="240" fill="#6b73a0"/><circle cx="260" cy="56" r="28" fill="#fbeeb0"/><path d="M110 70h100v150H110z" fill="#9b6b43"/><circle cx="138" cy="104" r="20" fill="#fff"/><circle cx="182" cy="104" r="20" fill="#fff"/><circle cx="138" cy="104" r="9"/><circle cx="182" cy="104" r="9"/>'),
  shelf: svg('<rect width="320" height="240" fill="#33231b"/><path d="M0 74h320v10H0zM0 164h320v10H0z" fill="#8a6238"/><path d="M30 30h40v44H30zM210 116h44v48h-44z" fill="#3f6f86"/><path d="M100 24h44v50h-44zM40 112h48v52H40z" fill="#4c7a52"/><path d="M190 34h40v40h-40zM130 124h40v40h-40z" fill="#a8743d"/>'),
  leaf: svg('<rect width="320" height="240" fill="#8fbf8a"/><circle cx="160" cy="120" r="70" fill="#c06a3a"/>'),
  sky: svg('<rect width="320" height="240" fill="#2c4a78"/><path d="m90 150 130-60 16 30-130 60z" fill="#e6e6e6"/>'),
  pond: svg('<rect width="320" height="240" fill="#6fb3b8"/><path d="M40 170h240v30H40z" fill="#c9a24d"/>'),
};
const USUAL = { title: 'Lantern Walk', description: 'Frost Week event', meta: '312 joining', picture: image(PICTURES.lantern), color: '#343d78' };
const SWAP = { title: 'Winter Swap', description: 'Send a parcel, get a parcel', meta: 'Closes 31 January', picture: image(PICTURES.harbour), color: '#0f6470' };
const COUNT = { title: 'Bird Count', description: 'One hour, any window', meta: '1,208 counted', picture: image(PICTURES.beach), color: '#8a3324' };
const LONG = { title: 'The Long Night Reading and Mending Group', description: 'Bring a chair, a lamp and something that needs fixing', meta: 'Every second Thursday until the thaw' };
const ROWS = [['Leaf Vault', 'leaf'], ['Sky Table', 'sky'], ['Paper Pond', 'pond']];

const row = ([label, name]) => h(Sidebar.NavItem, { key: label, href: '#' + name, picture: h(Avatar.Root, { size: 'sm' }, h(Avatar.Image, { src: PICTURES[name], alt: '' })) }, label);
const tile = (variant, props, id = 'tile') => h(Sidebar.NavTile, { key: id, href: '#' + id, variant, className: 'case', ...props });
const inSection = (...children) => h(Sidebar.Section, { label: 'Events', collapsible: true }, ...children);
const alone = (variant, props) => [row(ROWS[0]), tile(variant, { ...USUAL, ...props }), row(ROWS[1])];
const CASES = {
  'In place': (variant) => inSection(tile(variant, USUAL), ...ROWS.map(row)),
  'Two in a row': (variant) => inSection(tile(variant, SWAP, 'swap'), tile(variant, COUNT, 'count')),
  'Title only': (variant) => alone(variant, { description: undefined, meta: undefined, picture: undefined, color: undefined }),
  'Long words': (variant) => alone(variant, LONG),
  'Long words, no picture': (variant) => alone(variant, { ...LONG, picture: undefined }),
  'No picture': (variant) => alone(variant, { picture: undefined }),
  'No colour': (variant) => alone(variant, { color: undefined }),
  'No picture or colour': (variant) => alone(variant, { picture: undefined, color: undefined }),
  'Very light': (variant) => alone(variant, { color: '#fff6d6', picture: image(PICTURES.owl) }),
  'Very dark': (variant) => alone(variant, { color: '#0b0d10', picture: image(PICTURES.shelf) }),
  'Leaves the site': (variant) => alone(variant, { external: true }),
  Hover: (variant) => alone(variant),
  Pressed: (variant) => alone(variant),
  'Keyboard focus': (variant) => alone(variant),
  'Current page': (variant) => alone(variant, { current: true }),
  'Current page, no picture': (variant) => alone(variant, { current: true, picture: undefined }),
  'Current page, no colour': (variant) => alone(variant, { current: true, picture: undefined, color: undefined }),
};
const RAIL = (variant) => [
  h(Sidebar.NavItem, { key: 'home', href: '#home', icon: Icon }, 'Home'),
  tile(variant, USUAL), ...ROWS.map(row), tile(variant, { ...USUAL, picture: undefined }, 'bare'), tile(variant, { ...USUAL, picture: undefined, color: undefined }, 'neutral'),
];
const density = params.get('density') ?? undefined;
const column = (name, children, { collapsed = false } = {}) => h(Sidebar.Provider, { pictures: true, collapsed }, h(Sidebar.Root, { 'aria-label': name, density }, h(Sidebar.NavList, { 'aria-label': name + ' pages' }, children)));

// Every variant with each colour the contrast rule finds hardest, over a white and a black picture, and with no colour.
const COLORS = ['#ffffff', '#000000', '#777777', '#ff0000', undefined];
const contrast = (variant) => COLORS.flatMap((color) => [undefined, '#ffffff', '#000000'].map((under) => tile(variant, { ...USUAL, color, picture: under && plain(under) }, [variant, color ?? 'none', under ?? 'none'].join(' ').replaceAll('#', ''))));

// A folding rail: each variant between rows, then a tile with neither a picture nor a colour and the current page's, which leaves the site, and a last row whose place shows every height above it.
// window.__swap(true) changes what stands beside some tiles' words: edge loses its picture, cover gains an external icon, and the plain tile gains both.
function Fold() {
  const [swapped, setSwapped] = React.useState(false);
  window.__swap = setSwapped;
  const swaps = swapped ? { edge: { picture: undefined }, cover: { external: true }, neutral: { picture: image(PICTURES.lantern), external: true } } : {};
  return h(Sidebar.Provider, { pictures: true, defaultCollapsed: params.has('folded') },
    h('div', { className: 'shell' },
      h(Sidebar.Root, { 'aria-label': 'Workspace', density, style: { '--width': params.get('width') ?? undefined, '--muxui-component-sidebar-open-size': params.get('open') ?? undefined }, className: params.has('width') ? 'sized' : undefined },
        h(Sidebar.NavList, { 'aria-label': 'Pages' },
          h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home'),
          ...VARIANTS.flatMap((each, index) => [tile(each, { ...USUAL, ...LONG, ...swaps[each] }, each), row(ROWS[index])]),
          tile('solid', { title: 'Plain tile', description: 'Neutral ground', ...swaps.neutral }, 'neutral'),
          tile('edge', { ...SWAP, picture: undefined, current: true, external: true }, 'bare'),
          h(Sidebar.NavItem, { href: '#last', icon: Icon }, 'Last'))),
      h('main', null, h(Sidebar.Toggle))));
}
const Drawer = () => h(Sidebar.Provider, { pictures: true }, h(Sidebar.MobileTrigger, { logo: 'Sample' }, h(Sidebar.NavList, { 'aria-label': 'Pages' },
  h(Sidebar.NavItem, { href: '#home', icon: Icon }, 'Home'),
  h(Sidebar.Section, { label: 'Events' }, tile('edge', USUAL, 'edge'), tile('solid', SWAP, 'solid'), tile('cover', COUNT, 'cover'), ...ROWS.map(row)))));
const Cases = () => h('main', { className: 'cases' },
  ...Object.entries(CASES).map(([name, children]) => h('section', { key: name, 'aria-label': name }, h('h2', null, name), h('div', { className: 'columns' }, VARIANTS.map((variant) => h('div', { key: variant, 'data-variant': variant }, column(variant + ', ' + name, children(variant))))))),
  h('section', { 'aria-label': 'Rail' }, h('h2', null, 'Rail'), h('div', { className: 'columns' }, VARIANTS.map((variant) => h('div', { key: variant, 'data-variant': variant }, column(variant + ' rail', RAIL(variant), { collapsed: true }))))));
// One scheme inside the other: the inner region draws the inner scheme's wash, of a colour and of the neutral.
const washes = (name) => column(name, [tile('edge', { ...USUAL, picture: undefined }, name), tile('edge', { ...USUAL, picture: undefined, color: undefined }, name + '-neutral')]);
const Nested = () => ['light', 'dark'].map((outer) => h('div', { key: outer, 'data-muxui-color-scheme': outer, className: 'nested' },
  washes(outer), h('div', { 'data-muxui-color-scheme': outer === 'light' ? 'dark' : 'light' }, washes(outer + '-inner'))));
const Parts = () => h('div', { className: 'columns' }, ...VARIANTS.map((variant) => column(variant, [
  tile(variant, { ...USUAL, picture: h(Avatar.Root, { size: 'sm' }, h(Avatar.Fallback, null, 'LW')) }, variant + '-avatar'),
  tile(variant, { ...USUAL, picture: h('picture', null, image(PICTURES.lantern)) }, variant + '-picture'),
  tile(variant, { title: 'Lantern Walk', color: '#343d78', picture: image(PICTURES.lantern) }, variant + '-title'),
  tile(variant, { ...USUAL, external: true }, variant + '-external'),
])));
// An edge tile in a usual, a white, a very light and a black colour and in none, as the current page's and not.
const EDGES = { usual: '#343d78', white: '#ffffff', light: '#fff6d6', black: '#000000', neutral: undefined };
const States = () => h('div', { className: 'columns' }, ...[false, true].map((current) => h('div', { key: current }, column(current ? 'Current' : 'Others', Object.entries(EDGES).map(([name, color]) => tile('edge', { ...USUAL, picture: undefined, color, current }, name + (current ? '-current' : '')))))));
const Contrast = () => h('div', { className: 'columns' }, VARIANTS.map((variant) => h('div', { key: variant }, column(variant, contrast(variant)))));
createRoot(document.getElementById('root')).render(h({ cases: Cases, contrast: Contrast, drawer: Drawer, fold: Fold, nested: Nested, parts: Parts, states: States }[params.get('view') ?? 'cases']));
`;

const css = `
.cases { padding: 24px; }
.cases h2 { margin: 24px 0 8px; font: 500 13px/20px var(--muxui-semantic-typography-text-font-family); color: var(--muxui-semantic-content-default); }
.columns { display: flex; align-items: flex-start; gap: 24px; }
.columns > * { flex: none; }
.columns .muxui-sidebar, .nested .muxui-sidebar { block-size: auto; border: 1px solid var(--muxui-component-sidebar-border-color); }
.columns > [data-variant] { inline-size: 258px; }
.nested { display: flex; gap: 24px; padding: 24px; background: var(--muxui-semantic-surface-background); }
.shell { display: flex; block-size: 900px; }
.sized:not([data-muxui-collapsed]) { inline-size: var(--width); }
[data-wordless] :is(.muxui-sidebar__nav-tile-words, .muxui-sidebar__nav-external) { opacity: 0; }
`;

const page = (url) => pageShell({
  attributes: `lang="en" dir="${url.searchParams.get('dir') ?? 'ltr'}" data-muxui-color-scheme="${url.searchParams.get('scheme') ?? 'light'}"${url.searchParams.get('motion') === 'reduced' ? ' data-muxui-motion="reduced"' : ''}`,
  head: `<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/generated/styles.css"><style>${css}</style>`,
  bodyAttributes: 'style="margin: 0; background: var(--muxui-semantic-surface-background); font-family: var(--muxui-semantic-typography-text-font-family)"',
  body: '<div id="root"></div>',
  entry: '/sidebar-tile-entry.mjs',
});

/** Starts the tile pages' server. */
export const startTileServer = () => startServer({
  entries: ['src/supplemental/sidebar.ts', 'src/supplemental/avatar.ts'],
  pages: { '/sidebar-tile.html': page },
  modules: { '/sidebar-tile-entry.mjs': entry },
});

/** Runs `run` with `open`, which loads a tile page in a context of its own, and closes everything after it. */
export async function withTiles(engine, run) {
  const { url, close } = await startTileServer();
  let browser;
  try {
    browser = await launchBrowser(engine);
    await warmUpServer(browser, `${url}/sidebar-tile.html?view=fold`, '.muxui-sidebar__nav-tile');
    const errors = [];
    const open = async (query, options = {}) => {
      const context = await browser.newContext({ viewport: { width: 1200, height: 1000 }, locale: 'en-US', reducedMotion: 'no-preference', ...options });
      const tab = await context.newPage();
      tab.on('pageerror', (error) => errors.push(error.message));
      tab.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await tab.goto(`${url}/sidebar-tile.html?${query}`, { waitUntil: 'load' });
      await tab.locator(query.includes('view=drawer') ? '.muxui-sidebar__mobile-trigger' : 'aside[data-muxui-sidebar-ready]').first().waitFor();
      await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
      await awaitFontsAndFrames(tab);
      return tab;
    };
    await run({ open, errors });
  } finally {
    await browser?.close();
    await close();
  }
}
