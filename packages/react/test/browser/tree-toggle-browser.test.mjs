import assert from 'node:assert/strict';
import React from 'react';
import { createPortal } from 'react-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { Select, Tree } from '../../src/collections.mjs';
import { awaitFontsAndFrames, browserEngines, launchBrowser, pageShell, startServer } from './harness.mjs';

const items = [
  {
    id: 'parent',
    label: 'Parent',
    children: [{ id: 'child', label: 'Child' }],
  },
  {
    id: 'disabled-parent',
    label: 'Disabled parent',
    disabled: true,
    children: [{ id: 'disabled-child', label: 'Disabled child' }],
  },
];

// Siblings with and without children at the first two levels, and one branch down to level 7, all expanded, so their
// labels can be lined up.
const deepItem = (level) => ({ id: `level-${level}`, label: `Level ${level}`, ...(level < 7 ? { children: [deepItem(level + 1)] } : {}) });
const siblingItems = [
  {
    id: 'branch',
    label: 'Branch',
    children: [
      { id: 'twig', label: 'Twig', children: [deepItem(3)] },
      { id: 'bud', label: 'Bud' },
    ],
  },
  { id: 'stone', label: 'Stone' },
];
const siblingExpandedIds = ['branch', 'twig', 'level-3', 'level-4', 'level-5', 'level-6'];

function Fixture({ mode = 'chevron' } = {}) {
  if (mode === 'row') return React.createElement(RowFixture);
  if (mode === 'row-controlled') return React.createElement(RowFixture, { controlled: true });
  if (mode === 'row-multiple') return React.createElement(RowFixture, { selectionMode: 'multiple' });
  if (mode === 'row-none') return React.createElement(RowFixture, { selectionMode: 'none' });
  if (mode === 'row-disabled-tree') return React.createElement(RowFixture, { disabled: true });
  if (mode === 'select-parity') return React.createElement(SelectParityFixture);
  if (mode === 'siblings') return React.createElement(Tree, { 'aria-label': 'Tree sibling alignment', items: siblingItems, defaultExpandedIds: siblingExpandedIds });
  return React.createElement(Tree, {
    'aria-label': 'Tree toggle proof',
    items,
    expansionTrigger: 'chevron',
  });
}

// A Tree beside a Select, so the chevron can be measured against Select's arrow.
function SelectParityFixture() {
  return React.createElement('div', null,
    React.createElement(Tree, { 'aria-label': 'Tree chevron parity', items, expansionTrigger: 'chevron' }),
    React.createElement(Select, { label: 'Fruit', placeholder: 'Pick a fruit', items: [{ id: 'apple', label: 'Apple' }] }));
}

function PortalLabel() {
  const [portalMounted, setPortalMounted] = React.useState(false);
  React.useEffect(() => setPortalMounted(true), []);
  return React.createElement(React.Fragment, null,
    React.createElement('span', null, 'Portal row'),
    portalMounted ? createPortal(React.createElement('span', { className: 'portal-surface' }, 'Portal surface'), document.body) : null);
}

const rowItems = [
  {
    id: 'row-parent',
    label: 'Row parent',
    children: [{ id: 'row-child', label: 'Row child' }],
  },
  {
    id: 'row-controls',
    label: React.createElement(React.Fragment, null,
      React.createElement('button', { type: 'button', className: 'nested-button' }, 'Nested button'),
      React.createElement('a', { href: '#nested-link', className: 'nested-link' }, 'Nested link')),
    children: [{ id: 'row-controls-child', label: 'Controls child' }],
  },
  {
    id: 'row-portal-parent',
    label: React.createElement(PortalLabel),
    children: [{ id: 'row-portal-child', label: 'Portal child' }],
  },
  { id: 'row-leaf', label: 'Row leaf' },
  {
    id: 'row-disabled-parent',
    label: 'Disabled row parent',
    disabled: true,
    children: [{ id: 'row-disabled-child', label: 'Disabled row child' }],
  },
];

function RowFixture({ controlled = false, selectionMode = 'single', disabled = false }) {
  const [expandedIds, setExpandedIds] = React.useState([]);
  const [expandedChangeCount, setExpandedChangeCount] = React.useState(0);
  const [selectionChangeCount, setSelectionChangeCount] = React.useState(0);
  const [actionCount, setActionCount] = React.useState(0);
  const treeProps = {
    'aria-label': 'Tree row expansion proof',
    items: rowItems,
    selectionMode,
    disabled,
    ...(controlled ? { expandedIds } : { defaultExpandedIds: [] }),
    onExpandedChange: (next) => {
      setExpandedChangeCount((count) => count + 1);
      if (controlled) setExpandedIds(next);
    },
    onSelectionChange: () => setSelectionChangeCount((count) => count + 1),
    // Multiple mode omits an action so a press must start the empty selection.
    ...(selectionMode === 'multiple' ? {} : { onAction: () => setActionCount((count) => count + 1) }),
  };
  return React.createElement('div', {
    id: 'row-fixture',
    'data-expanded-change-count': expandedChangeCount,
    'data-selection-change-count': selectionChangeCount,
    'data-action-count': actionCount,
  }, React.createElement(Tree, treeProps));
}

function fixtureDocument(mode = 'chevron', scheme = null, theme = null, dir = null) {
  const body = renderToStaticMarkup(React.createElement('div', { id: 'root' }, React.createElement(Fixture, { mode })));
  const attributes = [scheme && `data-muxui-color-scheme="${scheme}"`, theme && `data-muxui-theme="${theme}"`, dir && `dir="${dir}"`].filter(Boolean).join(' ');
  return pageShell({ attributes, head: `${theme ? '<link rel="stylesheet" href="/packages/react/generated/themes.css">' : ''}<style>
    body { margin: 0; }
    .muxui-tree { width: 320px; }
  </style>`, body, entry: '/packages/react/test/fixtures/tree-toggle-browser-entry.mjs' });
}

const pages = {
  '/tree-toggle.html': (url) => fixtureDocument(url.searchParams.get('mode') ?? 'chevron', url.searchParams.get('scheme'), url.searchParams.get('theme'), url.searchParams.get('dir')),
};

// This test launches Chrome, so it is skipped where MUXUI_BROWSER_ENGINES leaves Chromium out; the chevron direction test
// below runs in every engine named.
const chromiumSkip = !browserEngines().includes('chromium') && 'runs in Chromium only, which MUXUI_BROWSER_ENGINES leaves out';

test('real browser expands Tree from the visible caret and preserves disabled behavior', { timeout: 90_000, skip: chromiumSkip }, async () => {
  const { url, close } = await startServer({
    root: 'repository',
    // The middleware HTML is virtual, so scan its real entry before browser requests.
    entries: ['packages/react/test/fixtures/tree-toggle-browser-entry.mjs'],
    pages,
  });
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto(`${url}/tree-toggle.html`, { waitUntil: 'load' });
    const parent = page.locator('.muxui-tree__item').first();
    const toggle = parent.locator('.muxui-tree__toggle');
    const content = parent.locator('.muxui-tree__item-content');
    const parentLabel = parent.locator('.muxui-tree__item-label');
    await toggle.waitFor();
    await awaitFontsAndFrames(page);
    assert.deepEqual(errors, [], errors.join('\n'));
    assert.equal(await toggle.getAttribute('aria-label'), 'Toggle');
    assert.equal(await toggle.getAttribute('aria-disabled'), null);
    assert.equal(await parent.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('[aria-level="2"]').count(), 0);
    await parentLabel.click();
    // Negative check: the click must not expand the item, which has no event to await.
    await page.waitForTimeout(50);
    assert.equal(await parent.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('[aria-level="2"]').count(), 0);

    const geometry = await page.evaluate(() => {
      const contentNode = document.querySelector('.muxui-tree__item-content');
      const toggleNode = document.querySelector('.muxui-tree__toggle');
      if (!contentNode || !toggleNode) throw new Error('Tree toggle proof nodes missing');
      const contentRect = contentNode.getBoundingClientRect();
      const toggleRect = toggleNode.getBoundingClientRect();
      const iconNode = toggleNode.querySelector('svg');
      const x = toggleRect.left + toggleRect.width / 2;
      const y = toggleRect.top + toggleRect.height / 2;
      return {
        x,
        y,
        contentLeft: contentRect.left,
        toggleLeft: toggleRect.left,
        toggleWidth: toggleRect.width,
        toggleHeight: toggleRect.height,
        labelGap: document.querySelector('.muxui-tree__item-label').getBoundingClientRect().left - toggleRect.right,
        rowGap: parseFloat(getComputedStyle(contentNode).columnGap),
        pseudoContent: getComputedStyle(contentNode, '::before').content,
        toggleOpacity: getComputedStyle(toggleNode).opacity,
        iconWidth: iconNode?.getBoundingClientRect().width,
        iconTransform: iconNode && getComputedStyle(iconNode).transform,
        hitTag: document.elementFromPoint(x, y)?.tagName,
        hitButtonClass: document.elementFromPoint(x, y)?.closest('button')?.className,
      };
    });
    // The caret is the toggle's own chevron icon: visible, pointing right, with no text character behind it.
    assert.equal(geometry.pseudoContent, 'none');
    assert.equal(geometry.toggleOpacity, '1');
    assert.equal(geometry.iconWidth, 18);
    assert.equal(geometry.iconTransform, 'none');
    // The toggle is exactly as wide as its icon: a wider toggle once stretched differently in Chromium, WebKit and Firefox.
    assert.equal(geometry.toggleWidth, geometry.iconWidth);
    assert.ok(geometry.toggleHeight > 0, 'caret hit area has no height');
    assert.ok(Math.abs(geometry.toggleLeft - geometry.contentLeft) < 20, 'caret hit area is detached from its row');
    // The label's slot is the chevron's width, so the label starts the row's gap after the toggle's box.
    assert.ok(Math.abs(geometry.labelGap - geometry.rowGap) < 0.5, `label starts ${geometry.labelGap}px after the toggle, not ${geometry.rowGap}px`);
    assert.match(String(geometry.hitTag), /^(BUTTON|svg|path)$/u);
    assert.ok(
      geometry.hitButtonClass.split(/\s+/u).includes('muxui-tree__toggle'),
      `caret hit target must be the Tree toggle button: ${geometry.hitButtonClass}`,
    );

    // Reduced motion turns the chevron without a transition, by the media query or by the motion attribute.
    const iconTransition = () => toggle.locator('svg').evaluate((node) => getComputedStyle(node).transitionDuration);
    assert.notEqual(await iconTransition(), '0s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await iconTransition(), '0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => { document.documentElement.dataset.muxuiMotion = 'reduced'; });
    assert.equal(await iconTransition(), '0s');
    await page.evaluate(() => { delete document.documentElement.dataset.muxuiMotion; });

    await page.mouse.click(geometry.x, geometry.y);
    await page.locator('[aria-level="2"]').first().waitFor();
    assert.equal(await parent.getAttribute('data-muxui-state-expanded'), 'true');
    // Expanded, the chevron settles a quarter turn clockwise.
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.muxui-tree__toggle svg')).transform === 'matrix(0, 1, -1, 0, 0, 0)');

    await toggle.focus();
    assert.equal(
      await page.evaluate(() => document.activeElement?.classList.contains('muxui-tree__toggle')),
      true,
      'Tree toggle button receives keyboard focus',
    );
    await toggle.press('Enter');
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('[aria-level="2"]').count(), 0);
    await toggle.press(' ');
    await page.locator('[aria-level="2"]').first().waitFor();
    assert.equal(await parent.getAttribute('data-muxui-state-expanded'), 'true');

    const disabledParent = page.locator('.muxui-tree__item[data-key="disabled-parent"]');
    const disabledToggle = disabledParent.locator('.muxui-tree__toggle');
    await disabledToggle.waitFor({ state: 'attached' });
    assert.equal(await disabledToggle.getAttribute('data-muxui-state-disabled'), 'true');
    const disabledGeometry = await disabledToggle.boundingBox();
    assert.ok(disabledGeometry && disabledGeometry.width === 18 && disabledGeometry.height > 0);
    await disabledToggle.click({ force: true });
    // Negative check: the click must not expand the item, which has no event to await.
    await page.waitForTimeout(50);
    assert.equal(await disabledParent.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await disabledParent.locator('[aria-level="2"]').count(), 0);

    const fixtureUrl = `${url}/tree-toggle.html`;
    await page.goto(`${fixtureUrl}?mode=row`, { waitUntil: 'load' });
    const rowTree = page.locator('.muxui-tree');
    const rowParent = rowTree.locator('.muxui-tree__item[data-key="row-parent"]');
    const rowParentLabel = rowParent.locator('.muxui-tree__item-label');
    await rowParentLabel.waitFor();
    await awaitFontsAndFrames(page);
    assert.equal(await rowParent.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await rowTree.locator('[data-key="row-child"]').count(), 0);

    await rowParentLabel.click();
    await rowTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await rowParent.getAttribute('data-muxui-state-expanded'), 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '1');

    await rowParentLabel.click();
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="row-parent"]')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '2');

    const rowBox = await rowParent.boundingBox();
    const rowContentBox = await rowParent.locator('.muxui-tree__item-content').boundingBox();
    assert.ok(rowBox && rowContentBox && rowBox.width > 0 && rowBox.height > 0);
    assert.ok(rowContentBox.x > rowBox.x, 'tree row should retain its leading padding area');
    await page.mouse.click(rowBox.x + 1, rowBox.y + rowBox.height / 2);
    await rowTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '3');

    await rowParent.locator('.muxui-tree__toggle').click();
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="row-parent"]')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '4');

    const portalRow = rowTree.locator('.muxui-tree__item[data-key="row-portal-parent"]');
    const portalSurface = page.locator('.portal-surface');
    await portalSurface.waitFor();
    await portalSurface.click();
    assert.equal(await portalRow.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '4');
    await portalRow.locator('.muxui-tree__item-label').click();
    await rowTree.locator('[data-key="row-portal-child"]').waitFor();
    assert.equal(await portalRow.getAttribute('data-muxui-state-expanded'), 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '5');
    await portalRow.locator('.muxui-tree__toggle').click();
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="row-portal-parent"]')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '6');

    const leaf = rowTree.locator('.muxui-tree__item[data-key="row-leaf"]');
    await leaf.locator('.muxui-tree__item-content').click();
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '6');

    const disabledRow = rowTree.locator('.muxui-tree__item[data-key="row-disabled-parent"]');
    await disabledRow.locator('.muxui-tree__item-content').click({ force: true });
    assert.equal(await disabledRow.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '6');

    const controlsRow = rowTree.locator('.muxui-tree__item[data-key="row-controls"]');
    await controlsRow.locator('.nested-button').click();
    assert.equal(await controlsRow.getAttribute('data-muxui-state-expanded'), null);
    await controlsRow.locator('.nested-link').click();
    assert.equal(await controlsRow.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '6');

    await rowParent.focus();
    await rowParent.press('ArrowRight');
    await rowTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await rowParent.getAttribute('data-muxui-state-expanded'), 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '7');
    await rowParent.press('ArrowLeft');
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="row-parent"]')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '8');

    await page.goto(`${fixtureUrl}?mode=row-disabled-tree`, { waitUntil: 'load' });
    const disabledTree = page.locator('.muxui-tree');
    const disabledTreeParent = disabledTree.locator('.muxui-tree__item[data-key="row-parent"]');
    await disabledTreeParent.waitFor();
    await awaitFontsAndFrames(page);
    await disabledTreeParent.locator('.muxui-tree__item-label').click({ force: true });
    assert.equal(await disabledTreeParent.getAttribute('data-muxui-state-expanded'), null);
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '0');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-selection-change-count'), '0');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-action-count'), '0');

    await page.goto(`${fixtureUrl}?mode=row-controlled`, { waitUntil: 'load' });
    const controlledTree = page.locator('.muxui-tree');
    const controlledParent = controlledTree.locator('.muxui-tree__item[data-key="row-parent"]');
    await controlledParent.waitFor();
    await awaitFontsAndFrames(page);
    await controlledParent.locator('.muxui-tree__item-label').click();
    await controlledTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '1');
    await controlledParent.locator('.muxui-tree__item-label').click();
    await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="row-parent"]')?.getAttribute('data-muxui-state-expanded') !== 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-expanded-change-count'), '2');

    await page.goto(`${fixtureUrl}?mode=row-multiple`, { waitUntil: 'load' });
    const multipleTree = page.locator('.muxui-tree');
    const multipleParent = multipleTree.locator('.muxui-tree__item[data-key="row-parent"]');
    await multipleParent.waitFor();
    await awaitFontsAndFrames(page);
    await multipleParent.locator('.muxui-tree__item-label').click();
    await multipleTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await multipleParent.getAttribute('data-muxui-state-expanded'), 'true');
    assert.equal(await multipleParent.getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-selection-change-count'), '1');

    await page.goto(`${fixtureUrl}?mode=row-none`, { waitUntil: 'load' });
    const noneTree = page.locator('.muxui-tree');
    const noneParent = noneTree.locator('.muxui-tree__item[data-key="row-parent"]');
    await noneParent.waitFor();
    await awaitFontsAndFrames(page);
    await noneParent.locator('.muxui-tree__item-label').click();
    await noneTree.locator('[data-key="row-child"]').waitFor();
    assert.equal(await page.locator('#row-fixture').getAttribute('data-selection-change-count'), '0');
    assert.equal(await page.locator('#row-fixture').getAttribute('data-action-count'), '1');

    // Every row keeps the chevron's slot, so sibling labels start together whether or not they have children, and each
    // level steps in 24px, down to level 7.
    await page.goto(`${fixtureUrl}?mode=siblings`, { waitUntil: 'load' });
    await page.locator('[data-key="level-7"]').waitFor();
    await awaitFontsAndFrames(page);
    const labelStarts = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.muxui-tree__item')].map((row) => [
      row.dataset.key,
      { level: Number(row.getAttribute('aria-level')), left: row.querySelector('.muxui-tree__item-label').getBoundingClientRect().left },
    ])));
    const startsAt = (key) => labelStarts[key].left;
    assert.deepEqual(Object.values(labelStarts).map(({ level }) => level), [1, 2, 3, 4, 5, 6, 7, 2, 1]);
    for (const [withChildren, without] of [['branch', 'stone'], ['twig', 'bud']]) {
      assert.ok(Math.abs(startsAt(withChildren) - startsAt(without)) < 0.5,
        `${without} starts at ${startsAt(without)}px, not with its sibling ${withChildren} at ${startsAt(withChildren)}px`);
    }
    for (const [parent, child] of [['branch', 'twig'], ['twig', 'level-3'], ['level-3', 'level-4'], ['level-4', 'level-5'], ['level-5', 'level-6'], ['level-6', 'level-7']]) {
      assert.ok(Math.abs(startsAt(child) - startsAt(parent) - 24) < 0.5,
        `${child} starts ${startsAt(child) - startsAt(parent)}px after ${parent}, not 24px`);
    }

    // The chevron is drawn as Select's arrow is: the same box, rendered stroke, colour and opacity in each scheme and without
    // one, and in dark under a preset, whose neutral steps differ from the default theme's.
    const arrows = [];
    for (const [scheme, theme] of [[null, null], ['light', null], ['dark', null], ['dark', 'monochrome-forest']]) {
      await page.goto(`${fixtureUrl}?mode=select-parity${scheme ? `&scheme=${scheme}` : ''}${theme ? `&theme=${theme}` : ''}`, { waitUntil: 'load' });
      await page.locator('.muxui-select__arrow').waitFor();
      await awaitFontsAndFrames(page);
      // The stylesheet arrives with the entry module, after the server markup paints, so the toggle's colour transition
      // from the unstyled button can still be running.
      await page.waitForFunction(() => document.getAnimations().length === 0);
      const [chevron, arrow] = await page.evaluate(() => ['.muxui-tree__toggle svg', '.muxui-select__arrow'].map((selector) => {
        const icon = document.querySelector(selector);
        const box = icon.getBoundingClientRect();
        const path = getComputedStyle(icon.querySelector('path'));
        // lucide draws in a 24-unit viewBox, so the rendered stroke scales with the icon's size.
        const stroke = parseFloat(path.strokeWidth) * box.width / 24;
        // What the stroke paints: its colour, at the product of every opacity from the path up to the root, or nothing when hidden.
        let opacity = Number(path.strokeOpacity);
        for (let node = icon.querySelector('path'); node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
        const color = /currentcolor/iu.test(path.stroke) ? path.color : path.stroke;
        return { width: box.width, height: box.height, stroke, color, opacity: path.visibility === 'visible' ? opacity : 0 };
      }));
      assert.deepEqual(chevron, arrow, `${[scheme ?? 'unthemed', theme].filter(Boolean).join(' ')} Tree chevron differs from Select's arrow`);
      assert.equal(arrow.opacity, 1, 'Select\'s arrow paints at full opacity');
      arrows.push(arrow.color);
    }
    assert.notEqual(arrows[3], arrows[2], 'the preset paints its own dark arrow');
    assert.deepEqual(errors, [], errors.join('\n'));
  } finally {
    await browser?.close();
    await close();
  }
});

// The chevron is drawn pointing right. Collapsed, it points to the inline end, so right to left it points left; expanded,
// it points down in either direction.
for (const engine of browserEngines()) {
  test(`a Tree chevron points to the inline end collapsed and down expanded, in either direction, in ${engine}`, { timeout: 60_000 }, async () => {
    const { url, close } = await startServer({
      root: 'repository',
      entries: ['packages/react/test/fixtures/tree-toggle-browser-entry.mjs'],
      pages,
    });
    let browser;
    try {
      browser = await launchBrowser(engine);
      const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
      for (const dir of ['ltr', 'rtl']) {
        await page.goto(`${url}/tree-toggle.html?dir=${dir}`, { waitUntil: 'load' });
        const parent = page.locator('.muxui-tree__item[data-key="parent"]');
        const toggle = parent.locator('.muxui-tree__toggle');
        await toggle.waitFor();
        await awaitFontsAndFrames(page);
        // Where the icon's transform carries the drawn rightward direction, rounded to whole steps.
        const direction = (icon) => {
          const transform = getComputedStyle(icon).transform;
          const { a, b } = transform === 'none' ? new DOMMatrix() : new DOMMatrix(transform);
          return [Math.round(a) || 0, Math.round(b) || 0];
        };
        // Waits, for a bounded time, until the turn lands on `expected`; a timeout leaves the last direction to the assertion.
        const pointing = async (expected) => {
          const icon = await toggle.locator('svg').elementHandle();
          await page.waitForFunction(([node, want]) => {
            const transform = getComputedStyle(node).transform;
            const { a, b } = transform === 'none' ? new DOMMatrix() : new DOMMatrix(transform);
            return Math.abs(a - want[0]) < 0.001 && Math.abs(b - want[1]) < 0.001;
          }, [icon, expected], { timeout: 3000 }).catch(() => {});
          return icon.evaluate(direction);
        };
        const collapsed = dir === 'rtl' ? [-1, 0] : [1, 0];
        assert.deepEqual(await pointing(collapsed), collapsed, `${dir}: the collapsed chevron points to the inline end`);
        await toggle.click();
        await page.waitForFunction(() => document.querySelector('.muxui-tree__item[data-key="parent"]')?.getAttribute('data-muxui-state-expanded') === 'true');
        assert.deepEqual(await pointing([0, 1]), [0, 1], `${dir}: the expanded chevron points down`);
      }
    } finally {
      await browser?.close();
      await close();
    }
  });
}
