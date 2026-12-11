import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before } from 'node:test';
import { renderCatalogExamples } from '../support/catalog-example-renders.mjs';
import { contrastRatio, requiredContrast } from '../support/contrast.mjs';
import { readStylingFacts, stylingFor } from '../support/styling-reference.mjs';
import { launchBrowser, packageRoot, repositoryRoot, withDeadline } from './harness.mjs';
import { answerPlaceholderImages } from './placeholder-images.mjs';

// The generated recipe, run in Chromium: the authority for the recipe. The static cascade model that picks the steps cannot be
// complete against an arbitrary stylesheet, so the styling-recipes-*.test.mjs files are what hold it to the stylesheet that ships:
// the sweep (styling-recipes-sweep.test.mjs) applies every step the generator makes, for every family, to the real stylesheet in
// light and dark, and fails when a step does not change its property or when a step that paints a color leaves what it paints under
// the contrast guard (styling-recipes-cases.test.mjs). A real stylesheet change that breaks a step is caught there (both run in
// Chromium only); the cascade cases in styling-recipes-cases.test.mjs are hypothetical stylesheets that show the model never claims a
// step the browser would not bear out.
//
// The static test (test/styling-recipes.test.mjs) proves every recipe is valid for every
// family; this proves that the changes work in a browser, for 18 families chosen by what could go wrong: a role reached from the
// wrapper, a field or collection scoped through a shared hook, a role read through a state, a change or a pseudo-class, a popup that
// portals out of the wrapper, a root that renders no element, motion, and elements with no text. Each family has one explicit fixture
// below, and the test in styling-recipes-cases.test.mjs asserts the recipe the
// generator makes equals it, so a generator change fails here by name instead of passing by accident.
//
// For each family the page holds the Basic example's server render twice: once bare, once inside `<div class="my-scope">` under the
// recipe's rules. Each step's target is read in both, in light and in dark, after transitions settle, and must differ. A token's
// value must also be the one the recipe assigned. The examples are server markup, not hydrated: computed style needs no script.
//
// This module holds the fixtures, the page and the readers that the styling-recipes-*.test.mjs files share.
// Importing it registers one browser for the importing test file; each test opens its own page.

export const facts = await readStylingFacts(repositoryRoot);
export const stylesheet = await readFile(resolve(packageRoot, 'generated/styles.css'), 'utf8');
export const readRecord = async (slug) => {
  const raw = JSON.parse(await readFile(resolve(repositoryRoot, `catalog/components/${slug}/artifact.json`), 'utf8'));
  const { api } = JSON.parse(await readFile(resolve(packageRoot, `api/${slug}.json`), 'utf8'));
  return { ...raw, bindings: { 'web.react': { ...raw.bindings['web.react'], api } } };
};

// [kind, declaration, target, property, scope]. A token step is assigned on the wrapper; the others are rules in muxui.utilities.
export const fixtures = [
  ['Component roles reachable from the wrapper', [
    // Button's Basic example is a danger Button, which paints its own colors: only the radius reaches it. The primary Button the
    // control below uses is the one the background and foreground roles reach.
    { slug: 'button', steps: [
      ['token', '--muxui-component-button-radius: 999px', '.muxui-button', 'border-top-left-radius', 'wrapper'],
      ['part', 'letter-spacing: 0.04em', '.muxui-button__label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-button[data-muxui-state-disabled]', 'text-decoration-line', 'unavailable'],
    ] },
    { slug: 'icon-button', steps: [
      ['token', '--muxui-component-button-background: #7e62c9', ".muxui-button[data-muxui-variant='primary']", 'background-color', 'wrapper'],
      ['token', '--muxui-component-button-foreground: #ffffff', ".muxui-button[data-muxui-variant='primary']", 'color', 'wrapper'],
      ['part', 'letter-spacing: 0.04em', '.muxui-icon-button', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-icon-button[data-muxui-state-disabled]', 'text-decoration-line', 'wrapper'],
    ] },
    // The box holds a mark and no text: a violet fill that stands apart from the page in light and dark, with a white mark on it.
    { slug: 'checkbox', steps: [
      ['token', '--muxui-component-checkbox-selected-background: #7e62c9', '.muxui-checkbox__indicator[data-muxui-state-selected]', 'border-top-color', 'wrapper'],
      ['token', '--muxui-component-checkbox-selected-foreground: #ffffff', '.muxui-checkbox__indicator svg', 'color', 'wrapper'],
      ['part', 'letter-spacing: 0.04em', '.muxui-checkbox__label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-checkbox[data-muxui-state-selected]', 'text-decoration-line', 'wrapper'],
    ] },
    // The label is text on the page, which no fixed color reads on in light and dark. The thumb is drawn on a track the recipe cannot set
    // (a pseudo-element's), so no color for it can be shown to stand apart from that: neither role is a token step.
    { slug: 'switch', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-switch__label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-switch[data-muxui-state-selected]', 'text-decoration-line', 'wrapper'],
    ] },
    // The panel's foreground is text on the page: no token step.
    { slug: 'tabs', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-tabs__list', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-tabs__tab[data-muxui-state-selected]', 'text-decoration-line', 'wrapper'],
    ] },
  ]],
  ['Collections and shared fields', [
    // The label is text on the page, so only the tag's surface and the text drawn on it are token steps: navy and white, 16:1 in either scheme.
    { slug: 'tag-group', steps: [
      ['token', '--muxui-component-taggroup-tag-background: #1e1b4b', '.muxui-tag-group__tag', 'background-color', 'wrapper'],
      ['token', '--muxui-component-taggroup-tag-foreground: #ffffff', '.muxui-tag-group__tag', 'color', 'wrapper'],
      ['part', 'letter-spacing: 0.04em', '.muxui-tag-group .muxui-field-label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-tag-group__tag[data-muxui-state-selected]', 'text-decoration-line', 'unavailable'],
    ] },
    { slug: 'list-box', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-list-box__item', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-list-box__item[data-muxui-state-disabled]', 'text-decoration-line', 'unavailable'],
    ] },
    { slug: 'select', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-select .muxui-field-label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-select__value[data-muxui-state-placeholder]', 'text-decoration-line', 'wrapper'],
    ] },
  ]],
  ['Roles read through a pseudo-class, a state or a change', [
    // The label role is read by `:where(.muxui-text-field):not([data-muxui-state-invalid]) .muxui-field-label`, which the Basic example (not
    // invalid) matches, and the cascade test below shows the role changing that label. It is text on the page, which no single color
    // reads on in light and dark, so the recipe leaves it out and says so.
    { slug: 'text-field', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-text-field .muxui-field-label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-text-field[data-muxui-state-disabled]', 'text-decoration-line', 'unavailable'],
    ] },
    // Both roles are surfaces under text, including the + and - that say what changed (1.9:1 and 3.9:1 on the light page before any recipe):
    // a color lowers one of them in light or in dark, so neither is a token step.
    { slug: 'data-diff', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-data-diff__header', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-data-diff__row[data-muxui-state-selected]', 'text-decoration-line', 'wrapper'],
    ] },
  ]],
  ['Portals and overlays', [
    // Their popup roles are read by a rule on the portal, so there is no token step; the parts are the closed picker's own.
    { slug: 'date-picker', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-date-picker .muxui-field-label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-date-picker[data-muxui-state-disabled]', 'text-decoration-line', 'unavailable'],
    ] },
    { slug: 'date-range-picker', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-date-range-picker .muxui-field-label', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-date-range-picker[data-muxui-state-disabled]', 'text-decoration-line', 'unavailable'],
    ] },
    // A closed dialog renders only its trigger's markup, none of it Dialog's own, so there is nothing to target.
    { slug: 'dialog', steps: [['part', 'letter-spacing: 0.04em', '.muxui-dialog__title', 'letter-spacing', 'document']] },
  ]],
  ['A root that renders no element', [
    { slug: 'alert-dialog', steps: [['part', 'letter-spacing: 0.04em', '.muxui-alert-dialog__trigger', 'letter-spacing', 'wrapper']] },
  ]],
  ['Motion', [
    // The background is a surface under text, and the open panel's muted text has 5.7:1 on the light page to start with: only the icon size.
    { slug: 'disclosure-group', steps: [
      ['token', '--muxui-component-disclosuregroup-icon-size: calc(1.5rem + 0.5rem)', '.muxui-disclosure-group > .muxui-disclosure > .muxui-disclosure__header > .muxui-disclosure__trigger > .muxui-disclosure__trigger-icon', 'width', 'wrapper'],
      ['part', 'letter-spacing: 0.04em', '.muxui-disclosure', 'letter-spacing', 'wrapper'],
      ['state', 'text-decoration: line-through', '.muxui-disclosure[data-muxui-state-expanded]', 'text-decoration-line', 'wrapper'],
    ] },
    { slug: 'activity', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-activity__header', 'letter-spacing', 'wrapper'],
    ] },
  ]],
  ['Textless and root-only', [
    { slug: 'separator', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-separator', 'letter-spacing', 'wrapper'],
    ] },
    { slug: 'text', steps: [
      ['part', 'letter-spacing: 0.04em', '.muxui-text', 'letter-spacing', 'wrapper'],
    ] },
  ]],
];
export const families = fixtures.flatMap(([, list]) => list);
export let browser;
before(async () => { browser = await launchBrowser(); });
after(async () => { await browser?.close(); });
// A page for example markup: the Image example's remote picture is answered on the page, so `setContent` never waits on the network.
export const newPage = async () => {
  const page = await browser.newPage();
  await answerPlaceholderImages(page);
  return page;
};
assert.equal(families.length, 18);

export const renders = await renderCatalogExamples(families.map(({ slug }) => slug));
export const observations = renders.map(({ family, source, html }) => ({ family, source, html }));
export const recipeOf = async (slug) => {
  const examples = observations.filter(({ family }) => family === slug).map(({ source }) => ({ source: { content: source } }));
  return stylingFor({ slug, artifact: await readRecord(slug), examples, facts, observations }).recipe;
};
export const basicHtml = (slug) => observations.find(({ family }) => family === slug).html;

/** The document: the layer statement, the stylesheet, the recipe's rules, and the Basic example bare and inside the wrapper. */
export const documentOf = ({ html, rules, css = stylesheet, scheme, wrapperStyle = '' }) => `<!doctype html><html data-muxui-color-scheme="${scheme}"><head><meta charset="utf-8">`
  + `<style>@layer reset, muxui.tokens, muxui.components, muxui.utilities, app;</style><style>${css}</style><style>${rules}</style>`
  // The page is a themed one: its canvas and text are the scheme's, as a docs page's are.
  + '<style>body { margin: 0; background: var(--muxui-semantic-surface-canvas); color: var(--muxui-semantic-content-default); }</style></head>'
  + `<body><div id="bare">${html}</div><div id="scoped" class="my-scope"${wrapperStyle ? ` style="${wrapperStyle}"` : ''}>${html}</div></body></html>`;

/**
 * Reads each step's property on its target, bare and scoped, once transitions have settled. A step the Basic example already shows is
 * read first. A state step marked unavailable is then shown the state by hand (its attribute is added to the hook's element in both
 * panes) and read: reading it first would change what the other steps are reading, since a selected tag paints another background.
 */
export async function measure(page, { html, rules, steps, scheme, css, wrapperStyle }) {
  await page.setContent(documentOf({ html, rules, scheme, css, wrapperStyle }));
  return withDeadline(page.evaluate(async (list) => {
    // A change that starts a transition is read once the transition ends; a second frame lets styles that depend on it recompute.
    const settle = async () => {
      await Promise.race([Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))), new Promise((done) => setTimeout(done, 1000))]);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    };
    const read = (pane, target, property) => {
      const element = document.querySelector(`${pane} ${target}`);
      return element ? getComputedStyle(element).getPropertyValue(property) : null;
    };
    const results = new Array(list.length);
    const take = (scope) => list.forEach(({ target, property, scope: own }, index) => {
      if (own === scope) results[index] = { bare: read('#bare', target, property), scoped: read('#scoped', target, property) };
    });
    await settle();
    take('wrapper');
    for (const { target, scope } of list) {
      if (scope !== 'unavailable') continue;
      const [, base, attribute] = /^(.*)\[([\w-]+)\]$/u.exec(target);
      for (const pane of ['#bare', '#scoped']) for (const element of document.querySelectorAll(`${pane} ${base}`)) element.setAttribute(attribute, '');
    }
    await settle();
    take('unavailable');
    return results;
  }, steps.map(({ target, property, scope }) => ({ target, property, scope }))), 60_000, 'reading the styling steps once settled');
}

/**
 * The contrast guard. For each color step it reads EVERY element the step's target matches (not the first), in the scoped pane and, as
 * what the recipe changed it from, the same element in the bare pane, and holds it to a bar:
 * - text: every element under the match that holds text a reader sees, at 1.5x the WCAG rule for its own computed size and weight (4.5:1
 *   under 24px, or 18.66px when bold; 3:1 above), against the surface it is drawn on. Seen is a visible box of 2px or more; `aria-hidden`
 *   is not a reason to skip, since DataDiff's + and - are meant to be read by sight (their twins "Added row" are screen-reader text with
 *   no box, and are not read). No element is exempted as decorative.
 * - a mark (a `color` step on a match with no text: a check, an icon): 3:1 against the fill it is drawn on.
 * - a fill (a background or border color on a match with no text: a box, a thumb): 3:1 against what is behind it. A fill that holds no text
 *   is what shows the control, so it has to stand apart from the page, or the track it is drawn on; a fill that holds text is identified
 *   by its text and is held to the text rule only.
 * Non-text parts get the plain 3:1 and no margin: a fill that stands apart from the page in light and dark and carries a white mark has a
 * luminance window of 0.115 to 0.183, and the violet in it reads between 4.05 and 4.69 in each pairing. And nothing is lowered: an element that
 * is under its bar before the recipe has to stay at least where it was.
 * What is drawn on what comes from the ancestors' backgrounds, and from `underlays`: the parts that sit on a box a pseudo-element paints
 * (the thumb of a Switch sits on the track, which is the label's `::before`, and its label does not). A small reviewed list, because a
 * pseudo-element is not in the tree and the page cannot say which children it is behind.
 * Returns, for each step, null (a step that paints no color) or the readings and the text that has no box.
 */
export const underlays = [{ part: '.muxui-switch__indicator', host: '.muxui-switch', pseudo: '::before' }];

export async function contrasts(page, { html, rules, steps, scheme }) {
  await page.setContent(documentOf({ html, rules, scheme }));
  return withDeadline(page.evaluate(async ({ list, behind }) => {
    await Promise.race([Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined))), new Promise((done) => setTimeout(done, 1000))]);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const parse = (text) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = '#000000';
      canvas.fillStyle = text;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      return { r, g, b, a: a / 255 };
    };
    const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });
    const flatten = (layers) => [...layers].reverse().reduce((base, layer) => over(layer, base), { r: 255, g: 255, b: 255, a: 1 });
    // An element that layers a translucent surface (hover, or a change tint) over an opaque one, such as raised-opaque, paints it as a
    // one-colour gradient over its background colour: those gradients, top first, are part of its fill. Any other image is not a fill
    // the guard can read.
    const imageFills = (image) => {
      const layers = [];
      let depth = 0;
      let start = 0;
      for (let index = 0; index <= image.length; index += 1) {
        const char = image[index];
        if (char === '(') depth += 1;
        if (char === ')') depth -= 1;
        if (index === image.length || (char === ',' && depth === 0)) {
          layers.push(image.slice(start, index).trim());
          start = index + 1;
        }
      }
      return layers.map((layer) => /^linear-gradient\((.+), \1\)$/u.exec(layer)?.[1]).filter(Boolean);
    };
    /** What `part` is drawn on, from `element` up: backgrounds up to the first opaque one, translucent layers composited. */
    const surface = (element, part = element) => {
      const layers = [];
      for (let node = element; node; node = node.parentElement) {
        // A host's pseudo-element is drawn over the host's own background and under its children, for the parts the list names.
        const painted = [...behind.filter((entry) => part.closest(entry.part) !== null && node.matches(entry.host)).map(({ pseudo }) => getComputedStyle(node, pseudo).backgroundColor), ...imageFills(getComputedStyle(node).backgroundImage), getComputedStyle(node).backgroundColor].map(parse);
        for (const color of painted) {
          if (color.a > 0) layers.push(color);
          if (color.a === 1) return flatten(layers);
        }
      }
      return flatten(layers);
    };
    const holdsText = (element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== '');
    // An element with `display: contents` has no box of its own (TagGroup's cell): its text is drawn in the nearest box above it.
    const seen = (element) => {
      let boxed = element;
      while (boxed.parentElement && getComputedStyle(boxed).display === 'contents') boxed = boxed.parentElement;
      const box = boxed.getBoundingClientRect();
      return box.width >= 2 && box.height >= 2 && getComputedStyle(element).visibility === 'visible';
    };
    const label = (element) => `${element.tagName.toLowerCase()}${typeof element.className === 'string' && element.className ? `.${element.className.split(' ')[0]}` : ''} ${JSON.stringify(element.textContent.trim().slice(0, 16))}`;
    const family = (root) => [root, ...root.querySelectorAll('*')].filter((element) => !['SCRIPT', 'STYLE', 'TEMPLATE'].includes(element.tagName));
    return list.map(({ target, property }) => {
      if (!property.endsWith('color')) return null;
      const readings = [];
      const unseen = [];
      const bare = [...document.querySelectorAll(`#bare ${target}`)];
      [...document.querySelectorAll(`#scoped ${target}`)].forEach((match, index) => {
        // The same markup sits in both panes, so the element at the same place is what this one was before the recipe.
        const here = family(match);
        const there = family(bare[index]);
        const sample = (element, kind) => {
          const style = getComputedStyle(element);
          // A fill is the paint the step set, against what is behind the element; text and a mark are drawn on the element's own surface.
          return kind === 'fill' ? { foreground: parse(style.getPropertyValue(property)), surface: surface(element.parentElement, element) } : { foreground: parse(style.color), surface: surface(element) };
        };
        const read = (position, kind) => {
          const style = getComputedStyle(here[position]);
          return { match: index, label: label(here[position]), kind, fontSize: Number.parseFloat(style.fontSize), fontWeight: Number(style.fontWeight), after: sample(here[position], kind), before: sample(there[position], kind) };
        };
        const holders = here.map((element, position) => position).filter((position) => holdsText(here[position]));
        for (const position of holders) (seen(here[position]) ? readings.push(read(position, 'text')) : unseen.push(label(here[position])));
        if (holders.length === 0) readings.push(read(0, property === 'color' ? 'mark' : 'fill'));
      });
      return { readings, unseen };
    });
  }, { list: steps.map(({ target, property }) => ({ target, property })), behind: underlays }), 15_000, 'reading the styling contrasts once settled');
}

/** The room a generated step keeps over the rule for text: the palette is tuned to one theme, and a drift in its colors is caught before a step crosses the rule. */
export const contrastMargin = 1.5;

/** The readings of `contrasts` with their ratio after the recipe, before it, the rule for the element and the bar it is held to. */
export const ratiosOf = (readings) => readings.map((entry) => {
  const required = requiredContrast({ ...entry, text: entry.kind === 'text' });
  const ratio = contrastRatio(entry.after.foreground, entry.after.surface);
  const was = contrastRatio(entry.before.foreground, entry.before.surface);
  // The rule with the margin for text, the plain rule for a part, and no lower than it was when it was under that already.
  return { ...entry, ratio, was, required, bar: Math.min(entry.kind === 'text' ? required * contrastMargin : required, was) };
});

/** The readings that miss their bar, worded for a failure. */
export const shortfalls = (readings, where) => ratiosOf(readings).filter(({ ratio, bar }) => ratio < bar)
  .map((entry) => `${where}: match ${entry.match}, ${entry.label} (${entry.kind}${entry.kind === 'text' ? ` ${entry.fontSize}px/${entry.fontWeight}` : ''}) reads ${entry.ratio.toFixed(2)}:1, was ${entry.was.toFixed(2)}:1, and has to keep ${entry.bar.toFixed(2)}:1`);

/** What a declaration of `property` computes to on its own, taken from a probe element in the same page. */
export const computedOf = (page, property, value) => page.evaluate(([name, text]) => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden';
  probe.style.setProperty(name, text);
  document.body.append(probe);
  const computed = getComputedStyle(probe).getPropertyValue(name);
  probe.remove();
  return computed;
}, [property, value]);
