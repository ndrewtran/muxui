import { contrast } from './tabs-fixture.mjs';

// The selected underline label, which tabs-motion.test.mjs and tab-nav.test.mjs check alike: it and the indicator take
// the underline selected colour (the link colour by default), at 4.5:1 on whatever fill the tab paints in each state.

export const UNDERLINE_SELECTED = '--muxui-component-tabs-underline-selected';

const SELECTED = ':is(.muxui-tabs__tab[data-muxui-state-selected], .muxui-tabs__tab[aria-selected="true"])';

/** Waits for every transition and animation on the page, then two frames. */
const settle = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null)))
  .then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));

/**
 * Reads the selected tab under `selector` once it settles: its label colour, its indicator's colour (the measured one
 * once the motion is ready, else the CSS stand-in on the label or the tab), and the colours named by `names` (custom
 * properties, resolved beside the tab), each as an opaque pixel, its opacity, and the fill painted just inside its
 * start edge, beside the label, read from a screenshot so the hover layer and every ancestor count.
 */
export async function readSelectedLabel(page, selector, names = [UNDERLINE_SELECTED]) {
  await settle(page);
  const read = await page.locator(`${selector} ${SELECTED}`).evaluate((tab, names) => {
    const swatch = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    const pixel = (color) => {
      swatch.fillStyle = '#fff';
      swatch.fillRect(0, 0, 1, 1);
      swatch.fillStyle = color;
      swatch.fillRect(0, 0, 1, 1);
      return [...swatch.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const resolve = (name) => {
      const probe = tab.parentElement.appendChild(document.createElement('span'));
      probe.style.color = `var(${name})`;
      const color = getComputedStyle(probe).color;
      probe.remove();
      return pixel(color);
    };
    const box = tab.getBoundingClientRect();
    const label = tab.querySelector('.muxui-tabs__tab-label');
    const motion = tab.closest('.muxui-tabs__motion');
    const standIn = [label, tab].map((host) => getComputedStyle(host, '::after')).find((style) => style.content !== 'none' && style.content !== 'normal');
    const indicator = motion.hasAttribute('data-muxui-tabs-ready') ? getComputedStyle(motion.querySelector('.muxui-tabs__motion-underline')) : standIn;
    return {
      label: pixel(getComputedStyle(label).color),
      indicator: indicator ? pixel(indicator.backgroundColor) : null,
      named: Object.fromEntries(names.map((name) => [name, resolve(name)])),
      opacity: getComputedStyle(tab).opacity,
      point: { x: Math.floor(box.left + 2), y: Math.floor(box.top + box.height / 2) },
    };
  }, names);
  const png = (await page.screenshot({ clip: { ...read.point, width: 1, height: 1 } })).toString('base64');
  const fill = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png);
  return { ...read, fill };
}

/**
 * Puts the selected tab under `selector` in `state` (rest, hover, pressed or focus-visible), returns
 * readSelectedLabel's reading, and puts it back. Pressed is released off the tab, so nothing navigates; focus-visible
 * comes from `tabKey` presses (WebKit reaches links with Alt+Tab).
 */
export async function readInState(page, selector, state, tabKey = 'Tab') {
  const tab = page.locator(`${selector} ${SELECTED}`);
  await page.mouse.move(0, 0);
  if (state === 'hover' || state === 'pressed') {
    const box = await tab.boundingBox();
    await page.mouse.move(box.x + (box.width / 2), box.y + (box.height / 2));
    if (state === 'pressed') await page.mouse.down();
  }
  if (state === 'focus-visible') {
    // Forward one stop from the tab and back again, so the keyboard puts focus on it for the browser and React Aria.
    await tab.focus();
    await page.keyboard.press(tabKey);
    await page.keyboard.press(`Shift+${tabKey}`);
    if (!(await tab.evaluate((node) => node === document.activeElement && node.matches(':focus-visible')))) throw new Error(`${selector}: the selected tab did not take keyboard focus`);
  }
  const reading = await readSelectedLabel(page, selector);
  if (state === 'pressed') {
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await page.evaluate(() => getSelection().removeAllRanges());
  }
  if (state === 'focus-visible') await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(0, 0);
  return reading;
}

/**
 * Checks the selected label of each underline root in `selectors`, in the light and dark schemes and each of `states`:
 * it is the underline selected colour, at 4.5:1 on the fill, and the indicator is the same colour. Returns the problems found, each
 * prefixed with `where`.
 */
export async function underlineLabelProblems(page, selectors, where, { tabKey, states = ['rest', 'hover', 'pressed', 'focus-visible'] } = {}) {
  const problems = [];
  for (const scheme of ['light', 'dark']) {
    await page.evaluate((value) => document.documentElement.setAttribute('data-muxui-color-scheme', value), scheme);
    for (const selector of selectors) {
      for (const state of states) {
        const { label, indicator, named, fill } = await readInState(page, selector, state, tabKey);
        const expected = named[UNDERLINE_SELECTED];
        const at = `${where} ${selector} ${state} in the ${scheme} scheme`;
        if (String(label) !== String(expected)) problems.push(`${at}: label rgb(${label}) is not ${UNDERLINE_SELECTED} rgb(${expected})`);
        if (String(indicator) !== String(label)) problems.push(`${at}: indicator rgb(${indicator}) is not the label's rgb(${label})`);
        const ratio = contrast(label, fill);
        if (ratio < 4.5) problems.push(`${at}: label rgb(${label}) on fill rgb(${fill}) is ${ratio.toFixed(2)}:1`);
      }
    }
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-muxui-color-scheme', 'light'));
  return problems;
}
