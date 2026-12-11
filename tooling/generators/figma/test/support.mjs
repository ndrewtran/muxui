/*
 * Test support: synthetic CSS levels for the resolver, and a synthetic
 * Button-shaped family (catalog record, React types, anatomy, measurement)
 * so spec and applier tests run without a browser.
 */
import { resolveProperty } from '../src/css.mjs';
import { glyphName, partLonghands } from '../src/anatomy.mjs';
import { MODES } from '../src/measure.mjs';

/**
 * Parse flat CSS (`selector { name: value; }` blocks, in cascade order) into
 * one resolver level. As in measurement, every rule but a theme block
 * (`:root` or one `[data-muxui-…='…']` selector) is a component rule.
 */
export function cssLevel(css, { inside = true } = {}) {
  const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/gu)].map(([, selector, body]) => ({
    rule: selector.trim(),
    component: !/^(?::root|\[data-muxui-[a-z-]+='[a-z0-9-]+'\])$/u.test(selector.trim()),
    declarations: body.split(';').map((part) => part.trim()).filter(Boolean).map((declaration) => {
      const colon = declaration.indexOf(':');
      const value = declaration.slice(colon + 1).trim();
      return { name: declaration.slice(0, colon).trim(), value: value.replace(/\s*!important$/u, ''), important: /!important$/u.test(value) };
    }),
  }));
  return { rules, inside };
}

export const tokens = new Map([
  ['--muxui-semantic-surface-raised', 'semantic.surface.raised'],
  ['--muxui-semantic-surface-strong', 'semantic.surface.strong'],
  ['--muxui-semantic-selection-track', 'semantic.selection.track'],
  ['--muxui-semantic-content-strong', 'semantic.content.strong'],
  ['--muxui-semantic-focus-ring', 'semantic.focus.ring'],
  ['--muxui-semantic-focus-inner', 'semantic.focus.inner'],
  ['--muxui-semantic-control-size-md', 'semantic.control.size-md'],
]);

/** The theme block outside the instance: every synthetic token declared, as the generated theme does. */
export const themeLevel = () => cssLevel(`:root { ${[...tokens.keys()].map((name) => `${name}: #000;`).join(' ')} }`, { inside: false });

/** Resolve `longhand` for levels given as CSS text, element first, above the theme block. */
export function resolveCss(longhand, ...levels) {
  return resolveProperty({ levels: [...levels.map((level) => (typeof level === 'string' ? cssLevel(level) : level)), themeLevel()] }, longhand, tokens);
}

export const catalogRecord = {
  id: 'muxui:component:button',
  name: 'Button',
  states: ['idle', 'disabled'],
  bindings: { 'web.react': { api: { props: ['disabled', 'variant'], defaults: { disabled: false, variant: 'primary' } } } },
};
export const reactTypes = [
  "export type Tone = 'primary' | 'ghost';",
  'export interface ButtonProps { children?: React.ReactNode; disabled?: boolean; variant?: Tone; }',
].join('\n');

/** A small Button-shaped anatomy over the synthetic catalog record. */
export function syntheticAnatomy() {
  return {
    family: 'button',
    components: [{
      name: 'Button',
      component: 'Button',
      axes: ['variant'],
      rest: 'rest',
      states: ['rest', 'hovered', 'focus-visible', 'disabled'],
      semantics: { disabled: { disabled: true } },
      stateTarget: '.muxui-button',
      fixture: { children: 'Button' },
      parts: [
        { id: 'root', node: 'FRAME', selector: '.muxui-button', bind: ['fill', 'overlay', 'stroke', 'radius', 'padding', 'size', 'shadow'], layout: { direction: 'HORIZONTAL', align: 'CENTER', justify: 'CENTER', centerInMinHeight: true } },
        { id: 'icon', parent: 'root', node: 'INSTANCE', of: 'lucide/check', selector: '.muxui-button svg', bind: ['size', 'text'] },
        { id: 'label', parent: 'root', node: 'TEXT', selector: '.muxui-button__label', bind: ['text'] },
      ],
      preview: ['variant=primary,state=rest', 'variant=ghost,state=focus-visible'],
      notes: [],
    }],
  };
}

const literal = (value, computed = value) => ({ kind: 'literal', value, computed, rule: '.muxui-button' });
const token = (id) => ({ kind: 'token', token: id, rule: '.muxui-button' });

// Default-mode facts per variant; every mode repeats them unless `override` changes one.
function partFacts(variant) {
  const ghost = variant.axes.variant === 'ghost';
  const fill = ghost
    ? (variant.state === 'hovered' ? { kind: 'mix', token: 'semantic.surface.strong', percent: 8, rule: '.muxui-button:hover' } : literal('transparent', 'rgba(0, 0, 0, 0)'))
    : token('semantic.selection.track');
  const shadow = variant.state === 'focus-visible'
    ? { kind: 'shadow', rule: '.muxui-button:focus-visible', layers: [
      { inset: false, lengths: ['0', '0', '0', '2px'], color: { kind: 'token', token: 'semantic.focus.inner' } },
      { inset: false, lengths: ['0', '0', '0', '4px'], color: { kind: 'token', token: 'semantic.focus.ring' } },
    ] }
    : ghost ? literal('none') : token('semantic.elevation.control');
  return {
    root: {
      'background-color': fill,
      ...Object.fromEntries(['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => [`border-${corner}-radius`, token('semantic.control.radius')])),
      'padding-top': { kind: 'expression', value: 'calc(var(--muxui-semantic-control-size-md) / 4)', tokens: ['semantic.control.size-md'], computed: '10px', rule: '.muxui-button' },
      'padding-right': token('component.button.padding-inline'),
      'padding-left': token('component.button.padding-inline'),
      'min-height': token('component.button.min-height'),
      'outline-style': literal('solid'),
      'outline-width': literal('1px'),
      'outline-offset': literal('-1px'),
      'outline-color': literal('transparent', 'rgba(0, 0, 0, 0)'),
      'box-shadow': shadow,
      opacity: variant.state === 'disabled' ? literal('0.45') : { kind: 'none' },
    },
    icon: { color: token('semantic.action.foreground'), width: literal('0.75rem', '12px'), height: literal('0.75rem', '12px') },
    label: {
      color: token(ghost ? 'semantic.content.default' : 'semantic.action.foreground'),
      'font-family': token('semantic.typography.label-font-family'),
      'font-size': token('semantic.typography.label-m-font-size'),
      'font-weight': token('semantic.typography.control-weight'),
      'line-height': literal('1', '16px'),
      'letter-spacing': literal('normal'),
      opacity: variant.state === 'disabled' ? literal('0.45') : { kind: 'none' },
    },
  };
}

// FNV-1a: a small stable hash, so a synthetic value depends only on its seed text.
function hash(text) {
  let value = 0x811c9dc5;
  for (const character of text) value = Math.imul(value ^ character.codePointAt(0), 0x01000193) >>> 0;
  return value;
}

/**
 * Token IDs by Figma type from a token export, for synthetic measurements of
 * real anatomies: `{ COLOR: [...], FLOAT: [...], EFFECT: [...] }`. Variables
 * without a token (stand-ins, composed and derived colours) are left out.
 */
export function exportedTokenIds(exported) {
  const ids = { COLOR: [], FLOAT: [], EFFECT: exported.effectStyles.map(({ tokenId }) => tokenId).sort() };
  for (const { tokenId, type } of exported.variables) if (tokenId) ids[type]?.push(tokenId);
  ids.COLOR.sort();
  ids.FLOAT.sort();
  return ids;
}

/**
 * A token export with stand-in variables and effect styles added, and the
 * stand-in IDs by Figma type for `seededMeasurement` to pick from: its picks
 * then never move with the theme's token list, and no stand-in has a value.
 */
export function seedTokens(exported) {
  const standIns = (type, count) => Array.from({ length: count }, (_, index) => `seed.${type.toLowerCase()}-${index}`);
  const ids = { COLOR: standIns('COLOR', 64), FLOAT: standIns('FLOAT', 32), EFFECT: standIns('EFFECT', 8) };
  return {
    ids,
    exported: {
      ...exported,
      variables: [...exported.variables, ...['COLOR', 'FLOAT'].flatMap((type) => ids[type].map((tokenId) => ({ tokenId, type })))],
      effectStyles: [...exported.effectStyles, ...ids.EFFECT.map((tokenId) => ({ tokenId }))],
    },
  };
}

/**
 * A measurement for any resolved set whose every value is a stable function of
 * `seed(variant)`, the part and the longhand: tokens, literals, mixes,
 * overlays, shadows and expressions in turn. It makes no claim about real CSS;
 * it lets two versions of the anatomy model be compared through the spec
 * compiler without a browser. `parts` lists `{ part, longhands, present(variant),
 * text, glyph(variant) }` per anatomy part.
 */
export function seededMeasurement({ family, parts, variants, seed }, ids) {
  const pick = (list, value) => list[value % list.length];
  const px = (value, max) => `${value % max}px`;
  const glyphs = {};
  const valueFor = (variantSeed, part, longhand) => {
    const h = hash(`${variantSeed}|${part.id}|${longhand}`);
    const expression = part.layout?.expressionTokens;
    if (expression && longhand === (expression.from ?? (part.layout.direction === 'VERTICAL' ? 'row-gap' : 'column-gap'))) {
      return { kind: 'expression', value: `calc(var(--x) * ${h % 3})`, tokens: [expression.itemSpacing], computed: px(h, 9), rule: 'seed' };
    }
    const color = (value) => [
      { kind: 'token', token: pick(ids.COLOR, value >>> 4), rule: 'seed' },
      { kind: 'literal', value: `rgb(${value % 256}, ${(value >>> 8) % 256}, ${(value >>> 16) % 256})`, computed: `rgb(${value % 256}, ${(value >>> 8) % 256}, ${(value >>> 16) % 256})`, rule: 'seed' },
      { kind: 'mix', token: pick(ids.COLOR, value >>> 4), percent: 8, rule: 'seed' },
      { kind: 'none' },
    ][value % 4];
    const length = (value, max) => [
      { kind: 'token', token: pick(ids.FLOAT, value >>> 4), rule: 'seed' },
      { kind: 'literal', value: px(value >>> 4, max), computed: px(value >>> 4, max), rule: 'seed' },
      { kind: 'literal', value: 'auto', computed: px(value >>> 4, max), rule: 'seed' },
    ][value % 3];
    // One border colour, style and width per part: the compiler requires one stroke colour.
    const partHash = hash(`${variantSeed}|${part.id}|border`);
    if (/^border-(?:top|right|bottom|left)-color$/u.test(longhand)) return color(partHash);
    if (/^border-(?:top|right|bottom|left)-style$/u.test(longhand)) return { kind: 'literal', value: partHash % 3 ? 'none' : 'solid', rule: 'seed' };
    if (/^border-(?:top|right|bottom|left)-width$/u.test(longhand)) return { kind: 'literal', value: px(partHash >>> 3, 3), computed: px(partHash >>> 3, 3), rule: 'seed' };
    if (/radius$/u.test(longhand)) {
      const corner = hash(`${variantSeed}|${part.id}|radius`) % 3 ? hash(`${variantSeed}|${part.id}|radius`) : h;
      return [{ kind: 'token', token: pick(ids.FLOAT, corner >>> 4), rule: 'seed' }, { kind: 'literal', value: px(corner >>> 4, 12), rule: 'seed' }, { kind: 'literal', value: '50%', rule: 'seed' }][corner % 3];
    }
    switch (longhand) {
      case 'background-color':
      case 'color':
      case 'outline-color': return color(h);
      case 'background-image': return h % 2 ? { kind: 'literal', value: 'none', rule: 'seed' } : { kind: 'overlay', paint: color(h >>> 1), rule: 'seed' };
      case 'outline-style': return { kind: 'literal', value: h % 2 ? 'none' : 'solid', rule: 'seed' };
      case 'outline-width': return { kind: 'literal', value: px(h, 3), computed: px(h, 3), rule: 'seed' };
      case 'outline-offset': return { kind: 'literal', value: pick(['0', '-1px', '2px'], h), rule: 'seed' };
      case 'column-gap':
      case 'row-gap': return h % 4 === 3 ? { kind: 'literal', value: 'normal', rule: 'seed' } : length(h, 12);
      case 'padding-top':
      case 'padding-right':
      case 'padding-bottom':
      case 'padding-left': return h % 4 === 3 ? { kind: 'expression', value: 'calc(var(--y) / 2)', tokens: [], computed: px(h, 10), rule: 'seed' } : length(h, 16);
      case 'width': if (part.layout?.previewWidth || (part.parent && h % 5 === 0)) return { kind: 'literal', value: '100%', computed: '120px', rule: 'seed' };
      // falls through
      case 'height':
      case 'min-width':
      case 'min-height': return length(h, 48);
      case 'box-sizing': return { kind: 'literal', value: h % 2 ? 'border-box' : 'content-box', rule: 'seed' };
      case 'box-shadow': return [
        { kind: 'literal', value: 'none', rule: 'seed' },
        { kind: 'token', token: pick(ids.EFFECT, h >>> 2), rule: 'seed' },
        { kind: 'shadow', rule: 'seed', layers: [{ inset: false, lengths: ['0', '0', '0', px(1 + (h >>> 2), 4)], color: color(h >>> 3) }] },
      ][h % 3];
      case 'font-family': return { kind: 'literal', value: 'Inter, sans-serif', rule: 'seed' };
      case 'font-size': return h % 2 ? { kind: 'token', token: pick(ids.FLOAT, h >>> 1), rule: 'seed' } : { kind: 'literal', value: px(10 + (h >>> 1), 8), rule: 'seed' };
      case 'font-weight': return { kind: 'literal', value: pick(['400', '500', '600'], h), rule: 'seed' };
      case 'line-height': return h % 2 ? { kind: 'literal', value: '1.25', rule: 'seed' } : { kind: 'literal', value: 'normal', computed: px(16 + (h >>> 1), 6), rule: 'seed' };
      case 'letter-spacing': return { kind: 'literal', value: 'normal', rule: 'seed' };
      case 'left':
      case 'top': return { kind: 'literal', value: px(h, 6), rule: 'seed' };
      case 'opacity': return [{ kind: 'none' }, { kind: 'literal', value: '1', rule: 'seed' }, { kind: 'literal', value: '0.5', rule: 'seed' }][h % 3];
      default: return { kind: 'none' };
    }
  };
  return {
    family,
    modes: MODES.map(({ key }) => key),
    glyphs,
    variants: variants.map((variant) => {
      const variantSeed = seed(variant);
      const measuredParts = {};
      for (const part of parts) {
        if (!part.present(variant)) continue;
        const value = Object.fromEntries(part.longhands.map((longhand) => [longhand, valueFor(variantSeed, part.part, longhand)]));
        const record = { properties: Object.fromEntries(Object.entries(value).map(([longhand, measured]) => [longhand, Object.fromEntries(MODES.map(({ key }) => [key, measured]))])) };
        if (part.text) record.text = `Text ${hash(`${variantSeed}|${part.part.id}`) % 100}`;
        const glyph = part.glyph?.(variant);
        if (glyph) {
          record.glyph = glyph;
          glyphs[glyph] = `<svg data-glyph="${glyph}"></svg>`;
        }
        measuredParts[part.part.id] = record;
      }
      return { key: variant.key, name: variant.name, axes: variant.axes, state: variant.state, parts: measuredParts };
    }),
  };
}

/**
 * Measurement document for the resolved synthetic set. `override(variant,
 * part, longhand, mode)` may return a different value for one mode.
 */
export function syntheticMeasurement(resolved, override = () => undefined) {
  const { key, anatomy, variants } = resolved;
  return {
    family: key,
    modes: MODES.map(({ key }) => key),
    glyphs: { 'lucide-check': '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><path d="M20 6 9 17l-5-5"></path></svg>' },
    variants: variants.map((variant) => {
      const facts = partFacts(variant);
      const parts = {};
      for (const part of anatomy.parts) {
        const longhands = partLonghands(part);
        const properties = {};
        for (const longhand of longhands) {
          properties[longhand] = Object.fromEntries(MODES.map(({ key }) => [key, override(variant, part.id, longhand, key) ?? facts[part.id]?.[longhand] ?? { kind: 'none' }]));
        }
        parts[part.id] = { properties, ...(part.node === 'TEXT' ? { text: 'Button' } : {}), ...(glyphName(part, variant) ? { glyph: glyphName(part, variant) } : {}) };
      }
      return { key: variant.key, name: variant.name, axes: variant.axes, state: variant.state, parts };
    }),
  };
}
