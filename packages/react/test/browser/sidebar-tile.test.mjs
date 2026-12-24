import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { withTiles } from './sidebar-tile-fixture.mjs';

// Cross-engine proof for Sidebar.NavTile: each variant's sizes and spacing, open, compact, right to left and in the drawer;
// the link's name and where its lines are cut; the current page's line; the wash following its own region's scheme; every
// line's contrast on the pixels really behind it; a press that shows apart from the pointer and the current page; and the fold, which moves the tile's height, picture and words to a row of
// the rail and back on the rail's own clock, or at once under reduced motion.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

const LONG_NAME = 'The Long Night Reading and Mending Group Bring a chair, a lamp and something that needs fixing Every second Thursday until the thaw';

/** Every tile under `selector` by its address: its size, and its parts' boxes from the link's start and top. Runs in the page. */
function readTiles(selector) {
  // Linux WebKit reports 31.99999 for a 32px box.
  const round = (value) => Math.round(value * 10) / 10;
  return Object.fromEntries([...document.querySelectorAll(`${selector} .muxui-sidebar__nav-tile-link`)].map((link) => {
    const outer = link.getBoundingClientRect();
    const rtl = getComputedStyle(link).direction === 'rtl';
    const box = (query) => {
      const node = link.querySelector(query);
      if (!node) return null;
      const { left, right, top, width, height } = node.getBoundingClientRect();
      return { start: round(rtl ? outer.right - right : left - outer.left), top: round(top - outer.top), width: round(width), height: round(height) };
    };
    const line = (query) => {
      const node = link.querySelector(query);
      return node && { height: round(node.getBoundingClientRect().height), cut: node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth };
    };
    const before = link.parentElement.previousElementSibling?.getBoundingClientRect();
    return [link.hash.slice(1), {
      width: round(outer.width),
      height: round(outer.height),
      above: before && round(outer.top - before.bottom),
      picture: box('.muxui-sidebar__nav-tile-picture > *'),
      radius: link.querySelector('.muxui-sidebar__nav-tile-picture') && getComputedStyle(link.querySelector('.muxui-sidebar__nav-tile-picture')).borderEndEndRadius,
      mark: link.querySelector('.muxui-sidebar__nav-mark') && getComputedStyle(link.querySelector('.muxui-sidebar__nav-mark')).visibility === 'visible' ? { ...box('.muxui-sidebar__nav-mark'), text: link.querySelector('.muxui-sidebar__nav-mark').textContent } : null,
      words: box('.muxui-sidebar__nav-tile-words'),
      opacity: Number(getComputedStyle(link.querySelector('.muxui-sidebar__nav-label')).opacity),
      clipped: getComputedStyle(link.querySelector('.muxui-sidebar__nav-label')).clipPath !== 'none',
      title: line('.muxui-sidebar__nav-tile-title'),
      description: line('.muxui-sidebar__nav-tile-description'),
      meta: line('.muxui-sidebar__nav-tile-meta'),
      // The widths of the line's layers that paint anything.
      line: getComputedStyle(link, '::after').boxShadow.split(/,(?![^(]*\))/u).filter((layer) => !/, 0\)|\/ 0\)|transparent/u.test(layer)).map((layer) => /(\d+)px inset/u.exec(layer)?.[1]).join(),
      ground: [getComputedStyle(link, '::before').backgroundColor, getComputedStyle(link, '::before').backgroundImage].join(' '),
    }];
  }));
}

/**
 * Folds or unfolds Root with its Toggle, then holds every transition at `at` of the fold clock, or ends them with `finish`.
 * Returns how many ran and the last row's place, which every height above it moves. Runs in the page.
 */
async function holdFold({ fold, at = 0, finish = false }) {
  const root = document.querySelector('aside');
  if (root.hasAttribute('data-muxui-collapsed') !== fold) {
    document.querySelector('.muxui-sidebar__toggle').click();
    await new Promise((resolve) => { const check = () => (root.hasAttribute('data-muxui-collapsed') === fold ? resolve() : requestAnimationFrame(check)); check(); });
  }
  const clock = parseFloat(getComputedStyle(root).transitionDuration) * 1000;
  const running = root.getAnimations({ subtree: true });
  for (const animation of running) {
    if (finish) animation.finish();
    else { animation.pause(); animation.currentTime = at * clock; }
  }
  return { running: running.length, last: document.querySelector('a[href="#last"]').getBoundingClientRect().top };
}

/**
 * The lowest contrast of each line of each visible tile against every pixel behind it, from `png`, the page without the
 * words. `lines` holds each line's box and colour. Runs in the page.
 */
async function lowestContrast({ png, lines }) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const luminance = (rgb) => rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
  return lines.map(({ name, x, y, width, height, color: [r, g, b, a] }) => {
    const { data } = context.getImageData(Math.round(x), Math.round(y), Math.round(width), Math.round(height));
    const seen = new Set();
    let ratio = Infinity;
    for (let at = 0; at < data.length; at += 4) {
      const behind = [data[at], data[at + 1], data[at + 2]];
      if (seen.has(behind.join())) continue;
      seen.add(behind.join());
      const text = [r, g, b].map((channel, index) => channel * a + behind[index] * (1 - a));
      const [high, low] = [luminance(text), luminance(behind)].sort((one, other) => other - one);
      ratio = Math.min(ratio, (high + 0.05) / (low + 0.05));
    }
    return { name, ratio };
  });
}

/** The colours of a screenshot's pixels, row by row; runs in the page. */
async function readPixels(png) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const context = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height }).getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  return Array.from({ length: data.length / 4 }, (_, at) => [...data.slice(at * 4, at * 4 + 3)]);
}

/** Each line's box on the page and its colour as 0 to 255 channels and an alpha; runs in the page. */
function readLines(selector) {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  return [...document.querySelectorAll(`${selector} .muxui-sidebar__nav-tile-words > span`)].map((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = getComputedStyle(node).color;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return { name: `${node.closest('a').hash} ${node.className.replace('muxui-sidebar__nav-tile-', '')}`, x: x + scrollX, y: y + scrollY, width, height, color: [r, g, b, a / 255] };
  });
}

for (const engine of browserEngines()) {
  test(`Sidebar.NavTile draws its three variants in ${engine}`, { timeout: 120_000 }, async () => {
    await withTiles(engine, async ({ open, errors }) => {
      // Open, in either density and direction: the picture's box, the 12px between it and the words, and the tile's height.
      const long = {
        edge: { width: 216, height: 140, above: 6, picture: { start: 0, top: 0, width: 64, height: 140 }, words: { start: 76, top: 12, width: 128, height: 116 } },
        solid: { width: 216, height: 140, above: 6, picture: { start: 12, top: 50, width: 40, height: 40 }, words: { start: 64, top: 12, width: 140, height: 116 } },
        cover: { width: 216, height: 212, above: 6, picture: { start: 0, top: 0, width: 216, height: 212 }, words: { start: 12, top: 104, width: 192, height: 96 } },
      };
      for (const [query, above] of [['view=fold', 6], ['view=fold&dir=rtl', 6], ['view=fold&density=compact', 4]]) {
        const tab = await open(query);
        const tiles = await tab.evaluate(readTiles, 'aside');
        for (const [variant, expected] of Object.entries(long)) {
          const { width, height, above: gap, picture, words } = tiles[variant];
          assert.deepEqual({ width, height, above: gap, picture, words }, { ...expected, above }, `${query} ${variant}`);
        }
        // Without a picture the words take its place, and an open tile shows no stand-in.
        assert.deepEqual([tiles.neutral.height, tiles.neutral.words.start, tiles.neutral.mark], [64, 12, null], `${query}: a tile without a picture`);
        await tab.context().close();
      }

      // The words name the link in order, and each line is cut where it should be.
      const tab = await open('view=fold');
      assert.equal(await tab.getByRole('link', { name: LONG_NAME, exact: true }).count(), 3, 'the title, description and small line name each link');
      assert.equal(await tab.getByRole('listitem').filter({ has: tab.getByRole('link', { name: LONG_NAME }) }).count(), 3, 'each tile is an item of the list');
      const { edge, solid, cover, bare, neutral } = await tab.evaluate(readTiles, 'aside');
      assert.deepEqual([edge.title, edge.description, edge.meta], [{ height: 60, cut: false }, { height: 40, cut: true }, { height: 16, cut: true }], 'three lines, two cut lines and one cut line');
      assert.deepEqual([cover.title.height, cover.description.height, cover.meta.height], [40, 40, 16], 'a cover gives its words the whole width');
      await tab.evaluate(() => { document.querySelector('a[href="#edge"] .muxui-sidebar__nav-tile-title').textContent = 'A title that goes on '.repeat(8); });
      assert.deepEqual((await tab.evaluate(readTiles, 'aside')).edge.title, { height: 60, cut: true }, 'a longer title is cut at three lines');

      // The current page: a 2px line in the text's colour, on the one tile that is current.
      assert.equal(await tab.locator('.muxui-sidebar__nav-tile [aria-current="page"]').count(), 1, 'one tile is the current page');
      assert.equal(await tab.locator('a[href="#bare"]').getAttribute('aria-current'), 'page');
      assert.equal(bare.line, '2', 'the current tile has a 2px line');
      assert.deepEqual([edge.line, solid.line, cover.line, neutral.line], ['1', '1', '1', ''], 'the others have a 1px edge, or none on the neutral ground');
      await tab.context().close();

      // The wash is the scheme of the region the tile is in, not the page's.
      const nested = await open('view=nested');
      const washes = await nested.evaluate(readTiles, '.nested');
      for (const tile of ['', '-neutral']) {
        assert.notEqual(washes[`light${tile}`].ground, washes[`dark${tile}`].ground, 'light and dark washes differ');
        assert.equal(washes[`dark-inner${tile}`].ground, washes[`light${tile}`].ground, 'a light region in a dark page has the light wash');
        assert.equal(washes[`light-inner${tile}`].ground, washes[`dark${tile}`].ground, 'a dark region in a light page has the dark wash');
      }
      await nested.context().close();

      // Any one node fills the picture's box: an Avatar and a picture element as an image does.
      const parts = await open('view=parts');
      const filled = await parts.evaluate(readTiles, 'aside');
      assert.deepEqual(['edge-avatar', 'edge-picture', 'edge-title', 'solid-avatar', 'solid-picture', 'solid-title'].map((name) => [filled[name].picture.width, filled[name].picture.height, filled[name].height]),
        [[64, 80, 80], [64, 80, 80], [64, 64, 64], [40, 40, 80], [40, 40, 80], [40, 40, 64]], 'the picture box and the tile height');
      assert.deepEqual(await parts.locator('#root picture > img').evaluateAll((images) => images.map((image) => [Math.round(image.getBoundingClientRect().width), getComputedStyle(image).objectFit])), [[64, 'cover'], [40, 'cover'], [216, 'cover']], 'the image inside a picture element fills it too');
      await parts.context().close();

      // The drawer holds the same tiles, wider, and never folded.
      const drawer = await open('view=drawer', { viewport: { width: 390, height: 844 } });
      await drawer.locator('.muxui-sidebar__mobile-trigger').click();
      await drawer.locator('.muxui-sidebar__mobile-dialog .muxui-sidebar__nav-tile').first().waitFor();
      const held = await drawer.evaluate(readTiles, '.muxui-sidebar__mobile-dialog');
      assert.deepEqual([held.edge.width, held.edge.height, held.edge.picture.width, held.solid.picture.width, held.cover.picture.width], [240, 80, 64, 40, 240], 'the drawer');
      assert.equal(await drawer.getByRole('link', { name: 'Lantern Walk Frost Week event 312 joining', exact: true }).count(), 1, 'the drawer names the link');
      await drawer.context().close();

      // Forced colours drop fills and shadows: every tile keeps an outline and the current one stands on Highlight. WebKit has
      // no forced-colors mode.
      if (engine !== 'webkit') {
        const forced = await open('view=fold', { forcedColors: 'active' });
        const system = await forced.evaluate(() => {
          const highlight = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'forced-color-adjust: none; color: Highlight' }));
          return {
            highlight: getComputedStyle(highlight).color,
            outlines: [...document.querySelectorAll('.muxui-sidebar__nav-tile-link')].map((link) => getComputedStyle(link, '::after').outlineWidth),
            current: getComputedStyle(document.querySelector('a[href="#bare"]'), '::before').backgroundColor,
            line: getComputedStyle(document.querySelector('a[href="#bare"]'), '::after').boxShadow,
          };
        });
        assert.ok(system.outlines.every((width) => width === '1px'), `an outline on every tile (${system.outlines})`);
        assert.equal(system.current, system.highlight, 'the current tile stands on Highlight');
        assert.equal(system.line, 'none', 'and draws no line inside it');
        await forced.context().close();
        // The external icon of a cover stands on the words' ground, not on the picture.
        const icon = await open('view=parts', { forcedColors: 'active', reducedMotion: 'reduce' });
        const clip = await icon.evaluate(() => { document.documentElement.dataset.wordless = ''; const { x, y, width, height } = document.querySelector('a[href="#cover-external"] .muxui-sidebar__nav-external').getBoundingClientRect(); return { x, y, width, height }; });
        const behind = await icon.evaluate(readPixels, (await icon.screenshot({ clip })).toString('base64'));
        assert.deepEqual([...new Set(behind.map(String))], ['255,255,255'], 'the icon is on Canvas');
        await icon.context().close();
      }
      assert.deepEqual(errors, [], 'the pages logged no errors');
    });
  });

  test(`Sidebar.NavTile keeps every line readable on every colour and picture in ${engine}`, { timeout: 120_000 }, async () => {
    await withTiles(engine, async ({ open }) => {
      await Promise.all(['light', 'dark'].map(async (scheme) => {
        const tab = await open(`view=contrast&scheme=${scheme}`, { reducedMotion: 'reduce', viewport: { width: 860, height: 2400 } });
        const check = async (selector, state) => {
          const lines = await tab.evaluate(readLines, selector);
          await tab.evaluate(() => { document.documentElement.dataset.wordless = ''; });
          const png = (await tab.screenshot({ fullPage: true })).toString('base64');
          await tab.evaluate(() => { delete document.documentElement.dataset.wordless; });
          const found = await tab.evaluate(lowestContrast, { png, lines });
          for (const { name, ratio } of found) assert.ok(ratio >= 4.5, `${scheme}, ${state}: ${name} is ${ratio.toFixed(2)}:1`);
          return found.length;
        };
        // Five colours, none included, each with no picture, a white one and a black one, in three variants, with three lines.
        assert.equal(await check('aside', 'at rest'), 135);
        for (const variant of ['edge', 'solid', 'cover']) {
          for (const tile of ['none none', '777777 none', 'ffffff none', 'none ffffff']) {
            const link = tab.locator(`a[href="#${variant} ${tile}"]`);
            await link.hover();
            await check(`a[href="#${variant} ${tile}"]`, 'hovered');
            await tab.mouse.down();
            await check(`a[href="#${variant} ${tile}"]`, 'pressed');
            await tab.mouse.up();
          }
        }
        await tab.context().close();
      }));
    });
  });

  test(`Sidebar.NavTile shows a press apart from rest, hover and the current page in ${engine}`, { timeout: 120_000 }, async () => {
    await withTiles(engine, async ({ open }) => {
      const luminance = (rgb) => rgb.map((value) => value / 255).map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
      const contrast = (one, other) => { const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a); return (high + 0.05) / (low + 0.05); };
      await Promise.all(['light', 'dark'].map(async (scheme) => {
        const tab = await open(`view=states&scheme=${scheme}`, { reducedMotion: 'reduce' });
        // The four pixels inside the tile's end edge, halfway down, where the line and the band are.
        const edgeOf = async (id) => {
          const { x, y, width } = await tab.locator(`a[href="#${id}"]`).boundingBox();
          return tab.evaluate(readPixels, (await tab.screenshot({ clip: { x: x + width - 4, y: y + 30, width: 4, height: 1 } })).toString('base64'));
        };
        for (const name of ['usual', 'white', 'light', 'black', 'neutral']) {
          await tab.mouse.move(0, 0);
          const others = { rest: await edgeOf(name), current: await edgeOf(`${name}-current`) };
          await tab.locator(`a[href="#${name}"]`).hover();
          others.hover = await edgeOf(name);
          await tab.mouse.down();
          const pressed = await edgeOf(name);
          await tab.mouse.up();
          for (const [state, edge] of Object.entries(others)) {
            const apart = Math.max(...edge.map((pixel, index) => contrast(pixel, pressed[index])));
            assert.ok(apart >= 1.8, `${scheme} ${name}: pressed is ${apart.toFixed(2)}:1 from ${state} at the edge`);
          }
        }
        await tab.context().close();
      }));
    });
  });

  test(`Sidebar.NavTile folds into a row of the rail and back in ${engine}`, { timeout: 120_000 }, async (t) => {
    await withTiles(engine, async ({ open }) => {
      // Folded, a tile is a row: its picture where every row's is, in the shape it has open, or its first letter.
      const railOf = async (tab, picture, row) => {
        const tiles = await tab.evaluate(readTiles, 'aside');
        const neighbour = await tab.evaluate(() => {
          const link = document.querySelector('.muxui-sidebar__nav-link--picture');
          const [outer, inner] = [link.getBoundingClientRect(), link.querySelector('.muxui-sidebar__nav-picture').getBoundingClientRect()];
          return { height: Math.round(outer.height), start: Math.round(getComputedStyle(link).direction === 'rtl' ? outer.right - inner.right : inner.left - outer.left), width: Math.round(inner.width) };
        });
        const box = { start: neighbour.start, top: (row - picture) / 2, width: picture, height: picture };
        assert.deepEqual([neighbour.height, neighbour.width], [row, picture], 'a row beside the tiles');
        for (const variant of ['edge', 'solid', 'cover']) assert.deepEqual([tiles[variant].height, tiles[variant].picture, tiles[variant].clipped], [row, box, true], `${variant} in the rail`);
        assert.deepEqual([tiles.edge.radius, tiles.solid.radius, tiles.cover.radius], ['4px', '50%', '4px'], 'round for solid and a rounded square otherwise');
        assert.deepEqual([tiles.neutral.mark, tiles.bare.mark], [{ ...box, text: 'P' }, { ...box, text: 'W' }], 'the first letter stands in for a picture');
        assert.equal(await tab.getByRole('link', { name: LONG_NAME, exact: true }).count(), 3, 'the names stay whole');
        return tiles;
      };

      const tab = await open('view=fold');
      const animates = await tab.evaluate(() => CSS.supports('transition-behavior', 'allow-discrete'));
      const read = async (state) => { const { running, last } = await tab.evaluate(holdFold, state); return { running, last, tiles: await tab.evaluate(readTiles, 'aside') }; };
      const rest = await read({ fold: false });
      await tab.evaluate(holdFold, { fold: true, finish: true });
      const folded = { tiles: await railOf(tab, 32, 40), last: (await read({ fold: true })).last };
      assert.equal(await tab.getByRole('tooltip').count(), 0);
      await tab.keyboard.press('Escape');
      await tab.locator('a[href="#edge"]').focus();
      await tab.getByRole('tooltip').waitFor();
      assert.equal(await tab.getByRole('tooltip').textContent(), 'The Long Night Reading and Mending Group', 'the tooltip is the title alone');
      await tab.locator('.muxui-sidebar__toggle').focus();

      if (animates) {
        // Held through each fold: heights, pictures and the row below pass between their two places without turning back,
        // and the words keep the lines they have open while they fade and the edge crops them.
        for (const fold of [false, true]) {
          let before = await read({ fold, at: 0 });
          assert.ok(before.running > 0, `${fold ? 'folding' : 'unfolding'} moves`);
          const from = fold ? rest : folded;
          assert.ok(Math.abs(before.last - from.last) < 0.5, 'the fold starts where the rail rests');
          for (const at of [0.1, 0.25, 0.5]) {
            const now = await read({ fold, at });
            const toward = (value, last, message) => assert.ok(fold ? value < last : value > last, `${fold ? 'folding' : 'unfolding'} at ${at}: ${message} (${last} to ${value})`);
            toward(now.last, before.last, 'the last row glides');
            for (const variant of ['edge', 'solid', 'cover']) {
              const [tile, last, whole] = [now.tiles[variant], before.tiles[variant], rest.tiles[variant]];
              toward(tile.height, last.height, `${variant} height`);
              toward(tile.picture.width, last.picture.width, `${variant} picture width`);
              toward(tile.opacity, last.opacity, `${variant} words fade`);
              assert.ok(tile.height > 40 && tile.height < whole.height, `${variant} is between its heights`);
              assert.deepEqual([tile.words.width, tile.words.height, tile.clipped], [whole.words.width, whole.words.height, false], `${variant} words keep their lines at ${at}`);
              // Always centred on the tile's height, so it never drifts.
              assert.ok(Math.abs(tile.picture.top + tile.picture.height / 2 - tile.height / 2) <= 0.2, `${variant} picture stays centred at ${at}`);
            }
            before = now;
          }
          const end = (await tab.evaluate(holdFold, { fold, finish: true }), await read({ fold }));
          assert.equal(end.running, 0, 'nothing is left running');
          assert.deepEqual(end.tiles, (fold ? folded : rest).tiles, `${fold ? 'folded' : 'open'} again, every part is back in its place`);
        }

        // A Root with a width of its own, and one that starts folded: the words still keep their open lines.
        const sized = await open('view=fold&width=320px');
        const wide = await sized.evaluate(readTiles, 'aside');
        await sized.evaluate(holdFold, { fold: true, at: 0.2 });
        assert.deepEqual((await sized.evaluate(readTiles, 'aside')).edge.words, wide.edge.words, 'the open width is the one Root had');
        await sized.context().close();
        const started = await open('view=fold&folded=1');
        assert.equal((await started.evaluate(holdFold, { fold: true })).running, 0, 'a sidebar that loads folded runs no motion');
        await started.evaluate(holdFold, { fold: false, at: 0.05 });
        const early = await started.evaluate(readTiles, 'aside');
        for (const variant of ['edge', 'solid', 'cover', 'bare']) assert.deepEqual([early[variant].words.width, early[variant].words.height], [rest.tiles[variant].words.width, rest.tiles[variant].words.height], `${variant} unfolds with its open lines from a sidebar that started folded`);
        await started.context().close();
        // The open size is how a column takes another width, so one that starts folded knows it before it has been open.
        const resized = await open('view=fold&folded=1&open=320px');
        await resized.evaluate(holdFold, { fold: false, at: 0.05 });
        const first = await resized.evaluate(readTiles, 'aside');
        await resized.evaluate(holdFold, { fold: false, finish: true });
        const last = await resized.evaluate(readTiles, 'aside');
        for (const variant of ['edge', 'solid', 'cover', 'bare']) assert.deepEqual([first[variant].words.width, first[variant].words.height], [last[variant].words.width, last[variant].words.height], `${variant} unfolds with its open lines at the size Root sets`);
        assert.equal(last.edge.width, 280, 'the open size sets the width');
        await resized.context().close();

        // What stands beside the words can change while the rail is folded, both ways: they unfold with the lines they end with.
        const changing = await open('view=fold');
        for (const swapped of [true, false]) {
          await changing.evaluate(holdFold, { fold: true, finish: true });
          await changing.evaluate(async (next) => { window.__swap(next); await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }); }, swapped);
          await changing.evaluate(holdFold, { fold: false, at: 0.05 });
          const early = await changing.evaluate(readTiles, 'aside');
          await changing.evaluate(holdFold, { fold: false, finish: true });
          const late = await changing.evaluate(readTiles, 'aside');
          assert.deepEqual([late.edge.words.width, late.cover.words.width, late.neutral.words.width], swapped ? [192, 168, 116] : [128, 192, 192], 'the words have the room that is left');
          for (const name of ['edge', 'solid', 'cover', 'neutral']) assert.deepEqual([early[name].words.width, early[name].words.height], [late[name].words.width, late[name].words.height], `${name} ${swapped ? 'changed' : 'changed back'} while folded`);
        }
        await changing.context().close();
      } else t.diagnostic(`${engine} has no discrete transitions, so the fold's middle is not held`);
      await tab.context().close();

      // Reduced motion, from the system or a scope: the same two ends, with nothing between them.
      for (const [query, options] of [['view=fold', { reducedMotion: 'reduce' }], ['view=fold&motion=reduced', {}]]) {
        const still = await open(query, options);
        assert.equal((await still.evaluate(holdFold, { fold: true })).running, 0, `${query}: folding is instant`);
        await railOf(still, 32, 40);
        assert.equal((await still.evaluate(holdFold, { fold: false })).running, 0, `${query}: unfolding is instant`);
        assert.deepEqual(await still.evaluate(readTiles, 'aside'), rest.tiles, `${query}: the open tiles are back`);
        await still.context().close();
      }

      // Right to left, and a compact rail's smaller row.
      for (const [query, picture, row] of [['view=fold&folded=1&dir=rtl', 32, 40], ['view=fold&folded=1&density=compact', 24, 32]]) {
        const rail = await open(query);
        await railOf(rail, picture, row);
        // Compact rows touch, and the current tile under this one has a fill: a focused tile's ring shows whole over it.
        if (query.includes('compact')) {
          await rail.keyboard.press('Escape');
          await rail.locator('a[href="#neutral"]').focus();
          const { x, y, width, height } = await rail.locator('a[href="#neutral"]').boundingBox();
          const ring = async (top) => (await rail.evaluate(readPixels, (await rail.screenshot({ clip: { x: x + width / 2, y: top, width: 1, height: 1 } })).toString('base64')))[0].join();
          assert.equal(await ring(y + height + 2), await ring(y - 3), 'the ring under the tile is the ring over it');
          assert.notEqual(await ring(y + height + 2), await ring(y + height + 6), 'and not the fill of the tile below');
        }
        await rail.context().close();
      }
    });
  });
}
