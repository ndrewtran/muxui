/*
 * Browser measurement: render each family's fixtures through the public
 * @muxui/react entry (see render.mjs), force every state, and resolve each bound part property's winning
 * declaration in every measured mode through CDP matched styles.
 *
 * Output is deterministic for one rendering environment: stable ordering,
 * stylesheet paths instead of protocol IDs, and no timestamps.
 */
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJsonStrict } from '@muxui/schema';
import { compileTokenGraph } from '@muxui/tokens';
import { cssName } from '@muxui/tokens/core';
import { FIGMA_STAND_INS, compileFigmaExport, figmaTokenMap } from '@muxui/tokens/figma';
import { TRANSFORM_LONGHANDS, glyphName, partLonghands, partPresent, repositoryRoot, selectorFor } from './anatomy.mjs';
import { comparable } from './audit.mjs';
import { LONGHAND_SOURCES, resolveProperty } from './css.mjs';
import { FIXTURE_ENTRIES, STYLESHEET_PATH, launchBrowser, pageShell, startServer } from './render.mjs';

/** Measured modes: Figma's Light/Dark color modes by Comfortable/Compact density modes. */
export const MODES = Object.freeze([
  { key: 'light+comfortable', colorScheme: 'light', density: 'comfortable' },
  { key: 'light+compact', colorScheme: 'light', density: 'compact' },
  { key: 'dark+comfortable', colorScheme: 'dark', density: 'comfortable' },
  { key: 'dark+compact', colorScheme: 'dark', density: 'compact' },
]);
export const DEFAULT_MODE = MODES[0].key;

/** Stable source name for the published stylesheet in rule descriptions; its document defaults count as the component's. */
const LIBRARY_STYLESHEET = 'packages/react/generated/styles.css';

/** Token source and the CSS custom property name of every token. */
export async function loadTokenSource() {
  const source = parseJsonStrict(await readFile(resolve(repositoryRoot, 'catalog/tokens/default-theme.json'), 'utf8'));
  const tokens = new Map(Object.keys(source.tokens).map((id) => [cssName(id), id]));
  return { source, tokens };
}

/** Longhands whose initial value is `none`, so no declaration and a declared `none` draw alike. */
const NONE_INITIAL = new Set(['background-image']);
/** Collections whose modes follow a measured mode axis, and the Figma mode each axis value selects. */
const AXIS_MODES = Object.freeze({
  color: ({ colorScheme }) => (colorScheme === 'dark' ? 'Dark' : 'Light'),
  size: ({ density }) => (density === 'compact' ? 'Compact' : 'Comfortable'),
});

/**
 * The library snapshot (`src/library-structure.json`, refreshed from the
 * library by the steps in AGENTS.md), read once. The compile reads it for
 * `libraryPreferences`, so it lives with the source, not the tests.
 */
let snapshotCache;
export const librarySnapshot = () => (snapshotCache ??= JSON.parse(readFileSync(new URL('./library-structure.json', import.meta.url), 'utf8')));

/**
 * Each part's layer path in a set's default variant, as the snapshot names
 * layers, by part ID: the root `[]`, and TEXT layers `text[n]` by document
 * order among the TEXT layers whose parent has the same path (as
 * `layerBindings` in library-values.mjs names them). The snapshot numbers
 * other repeated paths among bound layers only, so a path two parts share is
 * left out rather than guessed.
 */
export function partPaths(resolved) {
  const variant = resolved.defaultVariant;
  const parts = resolved.anatomy.parts.filter((part) => partPresent(part, variant));
  const texts = new Map();
  const paths = [];
  const visit = (part, path) => {
    paths.push([part.id, path.join(' > ')]);
    for (const child of parts.filter(({ parent }) => parent === part.id)) {
      const key = path.join(' > ');
      const index = texts.get(key) ?? 0;
      if (child.node === 'TEXT') texts.set(key, index + 1);
      visit(child, [...path, child.node === 'TEXT' ? `text[${index}]` : child.name ?? child.id]);
    }
  };
  visit(parts[0], []);
  const counts = new Map();
  for (const [, joined] of paths) counts.set(joined, (counts.get(joined) ?? 0) + 1);
  return new Map(paths.filter(([, joined]) => counts.get(joined) === 1));
}

/**
 * The variables (token IDs and stand-in keys) the library binds on each
 * part's layer in the set's default variant, by set key and part ID, for
 * `unifyModes`' tie-break. The snapshot holds default-variant bindings only,
 * so a part takes its default-variant layer's bindings in every variant; a
 * layer the snapshot numbers (` [2]`) is left out.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedSets
 */
export function libraryPreferences(resolvedSets, { exported, snapshot = librarySnapshot() }) {
  const refs = new Map(Object.entries(figmaTokenMap(exported)).map(([ref, { collection, name }]) => [`${collection}/${name}`, ref]));
  const strings = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : []);
  const variables = (layer) => new Set(strings({ ...layer, path: undefined, node: undefined }).map((text) => refs.get(text)).filter(Boolean));
  return new Map(resolvedSets.map((resolved) => {
    const set = (snapshot.families[resolved.family] ?? []).find((candidate) => candidate.name === resolved.name && !candidate.occurrence);
    const { layers = [], ...root } = set?.bindings ?? {};
    const byPath = new Map([['', variables(root)], ...layers.map((layer) => [layer.path.join(' > '), variables(layer)])]);
    const numbered = new Set(layers.filter(({ path }) => / \[\d+\]$/u.test(path.at(-1))).map(({ path }) => [...path.slice(0, -1), path.at(-1).replace(/ \[\d+\]$/u, '')].join(' > ')));
    const byPart = [...partPaths(resolved)].filter(([, path]) => byPath.has(path) && !numbered.has(path)).map(([part, path]) => [part, byPath.get(path)]);
    return [resolved.key, new Map(byPart)];
  }));
}

/**
 * Figma binds one variable per part property and lets its modes vary the
 * value, so a property that CSS points at different tokens per measured mode
 * is rewritten to one binding, the same in every mode, when one exists:
 *   1. the default mode's token, when each mode's token has its value there;
 *   2. else the variable (token or stand-in, by its key) that resolves
 *      through each mode's token in that mode, as an alias chain;
 *   3. else the variable whose value equals each mode's token's in that mode.
 * Values compare as the token export resolves them in that mode's Colour and
 * Size modes under every Theme and Theme monochrome mode, so a match holds for
 * every preset, alpha included; a token the export has no variable for
 * matches nothing. Where several variables qualify, the first rule that
 * leaves exactly one decides (`decidedBy`):
 *   `library`: the one the library binds on the same layer (`preferred`,
 *     from `libraryPreferences`);
 *   `alias`: the one no other qualifying variable aliases;
 *   `own`: the set's own component variable (`component.<family>.` or
 *     `component/<family>/`);
 *   `semantic`: the one semantic token.
 * The binding lists the others as `alternatives`. A tie no rule decides is
 * refused with its `candidates` sorted by key, and needs a pin, which binds
 * the first. A non-token value or no variable is a refusal and the property
 * stays as measured, for the mode audit to name. An accepted binding keeps
 * each mode's rule and lists `modeTokens`. Returns new measurements; entries
 * with an `error` pass through.
 * @param {{ source: any, exported?: any, preferred?: Map<string, Map<string, Set<string>>> }} options
 */
export function unifyModes(measurements, { source, exported = undefined, preferred = new Map() }) {
  const graphs = new Map();
  const graphFor = (modeKey) => {
    if (!graphs.has(modeKey)) {
      const { colorScheme, density } = MODES.find(({ key }) => key === modeKey);
      graphs.set(modeKey, compileTokenGraph(source, { modes: { ...source.theme.defaultModes, colorScheme, density } }));
    }
    return graphs.get(modeKey);
  };
  // A variable's raw value, by key, in a measured mode's Colour and Size modes under every Theme and Theme monochrome mode.
  let everywhere;
  const exportValues = (modeKey, ref) => {
    if (!everywhere) {
      exported ??= compileFigmaExport({ source });
      const variables = new Map(exported.variables.map((variable) => [variable.key, variable]));
      const keys = new Map(exported.variables.filter(({ tokenId }) => tokenId).map(({ tokenId, key }) => [tokenId, key]));
      const modesOf = new Map(exported.collections.map(({ key, modes }) => [key, modes]));
      const presets = modesOf.get('theme').flatMap((theme) => modesOf.get('theme-monochrome').map((monochrome) => ({ theme, 'theme-monochrome': monochrome })));
      const cache = new Map();
      everywhere = (mode, id) => {
        const key = keys.get(id) ?? (variables.has(id) ? id : undefined);
        if (!key) return undefined;
        const cacheKey = `${mode}|${key}`;
        if (!cache.has(cacheKey)) {
          const selected = MODES.find(({ key: measured }) => measured === mode);
          // An alias step may add an opacity (a percent), which multiplies the alpha of the colour it reaches.
          const raw = (preset) => {
            let variable = variables.get(key);
            let alpha = 1;
            for (let depth = 0; variable && depth < 20; depth += 1) {
              const value = variable.values[(AXIS_MODES[variable.collection]?.(selected)) ?? preset[variable.collection] ?? modesOf.get(variable.collection)[0]];
              if (value?.alias === undefined) return value?.raw && typeof value.raw === 'object' ? { ...value.raw, a: (value.raw.a ?? 1) * alpha } : value?.raw;
              alpha *= (value.opacity ?? 100) / 100;
              variable = variables.get(value.alias);
            }
            return undefined;
          };
          // Colours compare in 8-bit channels, as CSS draws them; numbers to four places.
          const rounded = (value) => (typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value && typeof value === 'object' ? ['r', 'g', 'b', 'a'].map((channel) => Math.round(value[channel] * 255)) : value);
          cache.set(cacheKey, JSON.stringify(presets.map((preset) => rounded(raw(preset)))));
        }
        return cache.get(cacheKey);
      };
    }
    return everywhere(modeKey, ref);
  };
  // Whether two variables draw alike in a measured mode under every preset.
  const sameEverywhere = (modeKey, left, right) => {
    const value = exportValues(modeKey, left);
    return value !== undefined && value === exportValues(modeKey, right);
  };
  // The token and every token it aliases in a mode.
  const chain = (modeKey, id) => {
    const { tokens, dependencies } = graphFor(modeKey);
    const ids = [id];
    for (let token = tokens[id]; token?.source === 'alias' || token?.mix?.weight === 1; token = tokens[ids.at(-1)]) {
      ids.push(token.source === 'alias' ? dependencies[ids.at(-1)][0] : token.mix.token);
    }
    return ids;
  };
  let candidates;
  let types;
  // Bindable variables with their type and, per mode, the token they read (stand-ins) or are.
  const candidateList = () => {
    exported ??= compileFigmaExport({ source });
    types = new Map(exported.variables.filter(({ tokenId }) => tokenId).map(({ tokenId, type }) => [tokenId, type]));
    const flattened = new Set(exported.report.lossy.filter(({ code }) => code === 'axis-not-exported').map(({ subject }) => subject));
    const tokenVariables = exported.variables
      .filter(({ tokenId, collection }) => tokenId && AXIS_MODES[collection] && !flattened.has(tokenId))
      .map(({ tokenId, type }) => ({ ref: tokenId, type, token: () => tokenId }));
    const standIns = FIGMA_STAND_INS
      .filter(([collection, , , , byMode]) => AXIS_MODES[collection] && Object.values(byMode).every((value) => typeof value === 'string' && !value.startsWith('#')))
      .map(([collection, name, type, , byMode]) => ({
        ref: `${collection}:${name}`,
        type,
        token: (modeKey) => byMode[AXIS_MODES[collection](MODES.find(({ key }) => key === modeKey))],
      }));
    return [...tokenVariables, ...standIns];
  };
  const typeOf = (id) => {
    candidates ??= candidateList();
    return types.get(id);
  };
  // The one candidate left once candidates another one aliases are dropped, or every survivor.
  const outermost = (matches, modes) => {
    const aliased = new Set(matches.flatMap((match) => modes.flatMap((modeKey) => chain(modeKey, match.token(modeKey)).filter((id) => id !== match.ref))));
    return matches.filter(({ ref }) => !aliased.has(ref));
  };

  // Opacity stand-ins (`component/taggroup/opacity/...`) with their percent per mode.
  const opacityVariables = FIGMA_STAND_INS
    .filter(([collection, , type, scopes, byMode]) => type === 'FLOAT' && scopes.includes('OPACITY') && AXIS_MODES[collection] && Object.values(byMode).every((value) => typeof value === 'number'))
    .map(([collection, name, , , byMode]) => ({ ref: `${collection}:${name}`, percent: (modeKey) => byMode[AXIS_MODES[collection](MODES.find(({ key }) => key === modeKey))] }));
  /**
   * A `color-mix` in srgb of tints of one colour (each its mix with
   * transparent, as the tag tints are) is that colour at an alpha per mode:
   * the sum of each tint's weight times its share. It binds the colour and
   * the opacity variable that holds those alphas, as the library's composed
   * tag colours do; undefined when the mix is not of that shape, and a
   * refusal when no one opacity variable holds the alphas, or outside a
   * `background`: only a background's overlay layer binds the opacity
   * variable, and the library draws no paint opacity over a bound colour.
   */
  const tintOf = (modes, values, refuse, background) => {
    const [first] = values;
    if (!values.every(({ kind, value }) => kind === 'expression' && value === first.value)) return undefined;
    let base;
    const alphas = {};
    for (const modeKey of modes) {
      const tint = mixTint(first, graphFor(modeKey));
      if (!tint || tint.token !== (base ?? tint.token)) return undefined;
      base = tint.token;
      alphas[modeKey] = tint.percent;
    }
    if (typeOf(base) !== 'COLOR') return undefined;
    if (!background) return refuse('a tint binds its opacity variable only as a background overlay; this colour would need a paint opacity over a bound colour, which the library does not draw');
    const matches = opacityVariables.filter(({ percent }) => modes.every((modeKey) => Math.abs(percent(modeKey) - alphas[modeKey]) < 0.5));
    if (matches.length > 1) return refuse(`several opacity variables hold this tint's alphas: ${matches.map(({ ref }) => ref).join(', ')}`);
    if (!matches.length) return refuse(`no opacity variable holds this tint's alphas (${modes.map((modeKey) => `${modeKey} ${alphas[modeKey]}%`).join(', ')})`);
    return Object.fromEntries(modes.map((modeKey, index) => {
      const { rule, via } = values[index];
      return [modeKey, { kind: 'tint', token: base, opacity: matches[0].ref, percent: alphas[modes[0]], ...(rule ? { rule } : {}), ...(via ? { via } : {}) }];
    }));
  };

  const refusals = [];
  // Only a background draws a tint as an overlay whose opacity binds the variable; a text, stroke or effect colour takes one opacity.
  const TINT_BACKGROUNDS = new Set(['background-color', 'background-image']);
  const unify = (family, modes, variant, part, property, byMode) => {
    const values = modes.map((modeKey) => byMode[modeKey]);
    const modeTokens = Object.fromEntries(modes.map((modeKey) => [modeKey, byMode[modeKey].token]));
    const refuse = (reason, candidates) => {
      refusals.push({ family, variant, part, property, modes: Object.fromEntries(modes.map((modeKey) => [modeKey, byMode[modeKey].token ?? comparable(byMode[modeKey])])), reason, ...(candidates ? { candidates } : {}) });
      return byMode;
    };
    // A shadow layer tinted with one alpha in light mode and another in dark (Tag's outline edge): a bound effect colour takes its
    // variable's alpha, so the compile can follow the mode only through a tint variable whose alphas are not React's (see spec.mjs).
    const shadowTint = values[0].kind === 'shadow' && values[0].layers.some((_, layer) => {
      const alphas = modes.map((modeKey) => mixTint(byMode[modeKey].layers?.[layer]?.color ?? {}, graphFor(modeKey))?.percent);
      return alphas[0] !== undefined && alphas.some((alpha) => alpha !== alphas[0]);
    });
    if (shadowTint) return refuse('a shadow colour is a tint whose alpha differs by mode, and a bound effect colour takes its variable\'s alpha, not the tint\'s');
    if (values.every((value) => comparable(value) === comparable(values[0]))) return byMode;
    if (NONE_INITIAL.has(property) && values.every(({ kind, value }) => kind === 'none' || (kind === 'literal' && value === 'none'))) {
      return Object.fromEntries(modes.map((modeKey) => [modeKey, { kind: 'none', ...(byMode[modeKey].rule ? { rule: byMode[modeKey].rule } : {}) }]));
    }
    const tint = tintOf(modes, values, refuse, TINT_BACKGROUNDS.has(property));
    if (tint) return tint;
    if (!values.every(({ kind }) => kind === 'token')) return refuse('only a token in every mode can become one variable');
    const bind = (ref, alternatives = [], decidedBy = undefined) => Object.fromEntries(modes.map((modeKey) => {
      const { rule, via } = byMode[modeKey];
      return [modeKey, { kind: 'token', token: ref, modeTokens, ...(alternatives.length ? { alternatives, decidedBy } : {}), ...(rule ? { rule } : {}), ...(via ? { via } : {}) }];
    }));
    const fallback = modeTokens[modes[0]];
    if (modes.every((modeKey) => sameEverywhere(modeKey, fallback, modeTokens[modeKey]))) return bind(fallback);
    const type = typeOf(fallback);
    if (!type) return refuse(`${fallback} is not a variable`);
    const typed = candidates.filter((candidate) => candidate.type === type && modes.every((modeKey) => candidate.token(modeKey)));
    for (const matches of [
      typed.filter((candidate) => modes.every((modeKey) => chain(modeKey, candidate.token(modeKey)).includes(modeTokens[modeKey]))),
      typed.filter((candidate) => modes.every((modeKey) => sameEverywhere(modeKey, candidate.ref, modeTokens[modeKey]))),
    ]) {
      if (!matches.length) continue;
      const refs = matches.map(({ ref }) => ref).sort();
      if (refs.length === 1) return bind(refs[0]);
      const others = (chosen) => refs.filter((ref) => ref !== chosen);
      const library = preferred.get(family)?.get(part) ?? new Set();
      const own = family.split('/')[0].replaceAll('-', '');
      const outer = outermost(matches, modes).map(({ ref }) => ref).sort();
      for (const [decidedBy, left] of [
        ['library', refs.filter((ref) => library.has(ref))],
        ['alias', outer],
        ['own', outer.filter((ref) => ref.startsWith(`component.${own}.`) || ref.includes(`:component/${own}/`))],
        ['semantic', outer.filter((ref) => ref.startsWith('semantic.'))],
      ]) {
        if (left.length === 1) return bind(left[0], others(left[0]), decidedBy);
      }
      return refuse(`several variables have these values per mode (${outer.join(', ')}), and none is the one the library binds on this layer, the set's own or the only semantic token`, outer);
    }
    return refuse('no variable has these values per mode');
  };

  const unified = measurements.map((measurement) => (measurement.error || measurement.modes.length < 2 ? measurement : {
    ...measurement,
    variants: measurement.variants.map((variant) => ({
      ...variant,
      parts: Object.fromEntries(Object.entries(variant.parts).map(([part, record]) => [part, {
        ...record,
        properties: Object.fromEntries(Object.entries(record.properties).map(([property, byMode]) => [property, unify(measurement.family, measurement.modes, variant.key, part, property, byMode)])),
      }])),
    })),
  }));
  return { measurements: unified, refusals };
}

// Fixture props are JSON: '$noop' is a no-op function and an object with `$h` an element (see anatomy.mjs);
// a component's `after` element renders after it in the fixture.
// Export paths name the exports of every fixture entry (render.mjs).
const entryModule = (fixtures) => `import React from 'react';
import { createRoot } from 'react-dom/client';
${FIXTURE_ENTRIES.map((entry, index) => `import * as Entry${index} from '${entry}';`).join('\n')}
const Mux = { ${FIXTURE_ENTRIES.map((_, index) => `...Entry${index}`).join(', ')} };
const fixtures = ${JSON.stringify(fixtures)};
const h = React.createElement;
const noop = () => {};
const lookup = (path) => {
  if (/^[a-z]/.test(path)) return path;
  const found = path.split('.').reduce((value, name) => value?.[name], Mux);
  if (!found) throw new Error('MUXUI_FIGMA_FIXTURE: @muxui/react exports no ' + path);
  return found;
};
const value = (item, key) => {
  if (item === '$noop') return noop;
  if (Array.isArray(item)) return item.map((child, index) => value(child, index));
  if (item && typeof item === 'object' && typeof item.$h === 'string') {
    const { $h, ...rest } = item;
    return h(lookup($h), { ...props(rest), key });
  }
  return item;
};
const props = (values) => Object.fromEntries(Object.entries(values).map(([key, item]) => [key, value(item, key)]));
createRoot(document.getElementById('root')).render(h('div', { 'data-figma-fixtures': '' },
  fixtures.map((fixture) => h('div', { key: fixture.key, 'data-fixture': fixture.key, style: { padding: '12px', boxSizing: 'content-box', width: fixture.width ? fixture.width + 'px' : 'max-content' } },
    h(lookup(fixture.component), props(fixture.props)), fixture.after ? value(fixture.after, 'after') : null))));
`;

// Stable rule description: at-rule context, selector, and stylesheet location.
function describeRule(rule, sources) {
  const context = [
    ...(rule.media ?? []).map((media) => `@media ${media.text}`),
    ...(rule.scopes ?? []).map((scope) => `@scope ${scope.text}`),
  ];
  const source = rule.origin === 'user-agent' ? 'user-agent' : `${sources.get(rule.styleSheetId) ?? 'inline'}:${(rule.style.range?.startLine ?? 0) + 1}`;
  return `${[...context, rule.selectorList.text.replace(/\s+/gu, ' ')].join(' ')} (${source})`;
}

// Skip CSS whitespace and comments from `index`; a comment ends at its first `*/`.
function skipTrivia(text, index) {
  let position = index;
  for (;;) {
    if (/[ \t\n\r\f]/u.test(text[position] ?? '')) {
      position += 1;
    } else if (text.startsWith('/*', position)) {
      const end = text.indexOf('*/', position + 2);
      position = end < 0 ? text.length : end + 2;
    } else {
      return position;
    }
  }
}

/**
 * Chrome leaves the priority annotation in the value text of an important
 * declaration: `!`, then `important` in any case, with whitespace or comments
 * around the word. The scan runs left to right, so a `!` inside a comment or a
 * string, or after a backslash, is value text and never the annotation. The
 * value is returned untouched unless its last real `!` starts exactly that
 * annotation and nothing else follows.
 */
function withoutPriority(value) {
  let bang = -1;
  for (let index = 0; index < value.length;) {
    const character = value[index];
    if (character === '\\') {
      index += 2;
    } else if (value.startsWith('/*', index)) {
      index = skipTrivia(value, index);
    } else if (character === '"' || character === "'") {
      index += 1;
      while (index < value.length && value[index] !== character) index += value[index] === '\\' ? 2 : 1;
      index += 1;
    } else {
      if (character === '!') bang = index;
      index += 1;
    }
  }
  if (bang < 0) return value;
  const word = skipTrivia(value, bang + 1);
  if (value.slice(word, word + 'important'.length).toLowerCase() !== 'important' || skipTrivia(value, word + 'important'.length) !== value.length) return value;
  return value.slice(0, bang).replace(/[ \t\n\r\f]+$/u, '');
}

function declarations(style) {
  const authored = style.cssProperties.some((property) => property.range);
  return style.cssProperties
    .filter((property) => (authored ? property.range : !property.implicit) && !property.disabled && property.parsedOk !== false)
    .map(({ name, value, important }) => ({ name, value: important ? withoutPriority(value) : value, important: Boolean(important) }));
}

// Names of the cascade layers a rule sits in, outermost first (Chrome 145 and
// 154 list them that way, although the protocol documents innermost first).
// A dotted name such as `muxui.tokens` is a path of nested layers.
const layerNames = (rule) => (rule.layers ?? []).map(({ text }) => text);

// A generated theme block: a top-level library rule on `:root` or one
// `[data-muxui-<axis>='<value>']` selector, unlayered or in the `muxui.tokens`
// layer. Token custom properties declared anywhere else are overrides the
// resolver follows, so the audit sees them.
const THEME_SELECTOR = /^(?::root|\[data-muxui-[a-z-]+=(?:'[a-z0-9-]+'|"[a-z0-9-]+")\])$/u;
const TOKENS_LAYER = 'muxui.tokens';
function isThemeRule(rule, sources) {
  return sources.get(rule.styleSheetId) === LIBRARY_STYLESHEET
    && (!rule.layers?.length || layerNames(rule).join('.') === TOKENS_LAYER)
    && !rule.media?.length && !rule.scopes?.length && !rule.supports?.length && !rule.containerQueries?.length
    && THEME_SELECTOR.test(rule.selectorList.text.trim());
}

/**
 * Cascade order of every named layer in a `CSS.getLayersForNode` tree, keyed
 * by dotted path. Chrome numbers layers by the document's layer declaration
 * order, a layer's sublayers before its own rules; a higher number wins for
 * normal declarations. Anonymous layers cannot be addressed by name, so they
 * are left out.
 * @param {{ subLayers?: any[] }} root The tree's `rootLayer`.
 * @returns {Map<string, number>}
 */
export function layerOrders(root) {
  const orders = new Map();
  const visit = (layer, path) => {
    for (const sub of layer.subLayers ?? []) {
      if (!sub.name) continue;
      const key = path ? `${path}.${sub.name}` : sub.name;
      orders.set(key, sub.order);
      visit(sub, key);
    }
  };
  visit(root, '');
  return orders;
}

// Declarations the resolver can read: custom properties and the sources of every measured longhand.
const MEASURED_NAMES = new Set(Object.values(LONGHAND_SOURCES).flat());
const measuredDeclaration = ({ name }) => name.startsWith('--') || MEASURED_NAMES.has(name);

// Cascade order of a rule's layer, or undefined for an unlayered rule. Chrome
// lists a rule's layers outermost first; if a version listed them the other
// way, a path that also exists reversed would silently take the wrong layer, so
// such a rule fails. So does a layer the page does not list by name (an
// anonymous one) rather than being guessed at.
function cascadeLayer(rule, layers, sources) {
  if (!rule.layers?.length) return undefined;
  const names = layerNames(rule);
  const order = names.includes('') ? undefined : layers.get(names.join('.'));
  if (order === undefined) {
    throw new Error(`MUXUI_FIGMA_COMPONENTS_LAYER_UNORDERED: ${describeRule(rule, sources)} sits in cascade layer ${names.map((name) => name || '(anonymous)').join(' > ')}; the measurement can only order named layers listed by the page`);
  }
  const reversed = layers.get([...names].reverse().join('.'));
  if (reversed !== undefined && reversed !== order) {
    throw new Error(`MUXUI_FIGMA_COMPONENTS_LAYER_AMBIGUOUS: ${describeRule(rule, sources)} sits in cascade layer ${names.join(' > ')}, which names two layers of the page (${names.join('.')} and ${[...names].reverse().join('.')}) depending on the order Chrome lists them`);
  }
  return order;
}

function level(matches, inline, inside, sources, layers) {
  const rules = matches.flatMap(({ rule }) => {
    // A layered rule that sets nothing measured (React Aria's injected
    // touch-action rule, in an anonymous layer) cannot change a result, so it
    // is left out rather than ordered.
    if (rule.layers?.length && !declarations(rule.style).some(measuredDeclaration)) return [];
    const layer = cascadeLayer(rule, layers, sources);
    return [{
      rule: describeRule(rule, sources),
      component: rule.origin !== 'user-agent' && !isThemeRule(rule, sources),
      library: rule.origin !== 'user-agent' && sources.get(rule.styleSheetId) === LIBRARY_STYLESHEET,
      ...(rule.origin === 'user-agent' ? { userAgent: true } : {}),
      ...(layer === undefined ? {} : { layer }),
      declarations: declarations(rule.style),
    }];
  });
  if (inline) rules.push({ rule: 'inline style', component: true, inline: true, declarations: declarations(inline) });
  return { rules, inside };
}

/**
 * Resolver input from a `CSS.getMatchedStylesForNode` payload: the
 * pseudo-element's rules (when measuring one), the element, then its
 * ancestors nearest first. `depth` counts the ancestors inside the measured
 * component instance (below the fixture wrapper); the rest are outside.
 * `layers` orders the named cascade layers (see `layerOrders`); without it a
 * layered rule that sets a measured property fails.
 * @param {{ matchedCSSRules: any[], inlineStyle?: any, inherited: { matchedCSSRules: any[], inlineStyle?: any }[], pseudoElements?: { pseudoType: string, matches: any[] }[] }} matched
 * @param {{ depth: number, pseudo?: string, sources: Map<string, string>, at?: string, layers?: Map<string, number> }} options
 * @returns {import('./css.mjs').StyleContext}
 */
export function styleContext(matched, { depth, pseudo, sources, at = 'part', layers = new Map() }) {
  const element = level(matched.matchedCSSRules, matched.inlineStyle, true, sources, layers);
  const ancestors = matched.inherited.map((entry, ancestor) => level(entry.matchedCSSRules, entry.inlineStyle, ancestor < depth, sources, layers));
  if (!pseudo) return { levels: [element, ...ancestors] };
  const pseudoMatches = (matched.pseudoElements ?? []).find(({ pseudoType }) => pseudoType === pseudo)?.matches;
  if (!pseudoMatches) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${at} has no ::${pseudo}`);
  return { levels: [level(pseudoMatches, null, true, sources, layers), element, ...ancestors] };
}

/**
 * The text a pseudo-element draws from its computed `content`: its strings
 * joined, escapes decoded, up to any `/` alternative text; `none` and
 * `normal` draw none. Generated values (`counter()`, `attr()`, quotes,
 * images) have no fixed text, so they fail by name.
 */
export function pseudoText(content, at) {
  let text = '';
  for (let index = 0; index < content.length;) {
    const character = content[index];
    if (/\s/u.test(character)) {
      index += 1;
    } else if (character === '"' || character === "'") {
      for (index += 1; index < content.length && content[index] !== character; index += 1) {
        if (content[index] !== '\\') {
          text += content[index];
          continue;
        }
        const hex = /^[0-9a-f]{1,6}\s?/iu.exec(content.slice(index + 1));
        if (hex) {
          text += String.fromCodePoint(Number.parseInt(hex[0].trim(), 16));
          index += hex[0].length;
        } else {
          index += 1;
          if (content[index] !== '\n') text += content[index] ?? '';
        }
      }
      index += 1;
    } else if (character === '/') {
      break;
    } else {
      const word = /^[a-z-]+\(?/iu.exec(content.slice(index))?.[0] ?? character;
      if (['none', 'normal'].includes(word) && content.trim() === word) return '';
      throw new Error(`MUXUI_FIGMA_COMPONENTS_PSEUDO_CONTENT: ${at} draws ${word.endsWith('(') ? `${word})` : word}, which has no fixed text; only strings are drawn`);
    }
  }
  return text;
}

/**
 * Measure `variants` of one resolved set in a live page that renders the set.
 * Returns their measurement records in order and the glyphs they draw.
 * @param {import('playwright-core').CDPSession} cdp
 */
async function measureVariants(cdp, resolved, variants, tokens, sources, modes) {
  const { key: setKey, anatomy } = resolved;
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const query = async (nodeId, selector) => (await cdp.send('DOM.querySelector', { nodeId, selector })).nodeId;
  const html = await query(root.nodeId, 'html');
  const layers = layerOrders((await cdp.send('CSS.getLayersForNode', { nodeId: html })).rootLayer);
  const output = variants.map(({ key, name, axes, state }) => ({ key, name, axes, state, parts: {} }));
  const glyphs = {};

  // Resolve `longhands` for one element (or its pseudo-element) in the current
  // mode. `matched` keeps one matched-styles payload per element for the
  // variant and mode: the call is slow, as it carries the whole theme.
  const measureElement = async (wrapper, selector, pseudo, longhands, at, matched, ownText = false) => {
    const found = await query(wrapper, selector);
    if (!found) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${at.family} ${at.variant} part ${at.part} matches nothing for ${selector}`);
    // An input's placeholder is an element in its user-agent shadow root, which CDP does not list as a pseudo-element.
    const nodeId = pseudo === 'placeholder' ? await placeholderNode(found, at) : found;
    if (pseudo === 'placeholder') pseudo = undefined;
    const { object } = await cdp.send('DOM.resolveNode', { nodeId });
    const facts = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      returnByValue: true,
      arguments: [{ value: longhands }, { value: pseudo ? `::${pseudo}` : null }, { value: ownText }],
      functionDeclaration: `function (longhands, pseudo, ownText) {
        // A portalled part's ancestors up to the body count as the component's; a shadow root's host is its parent.
        const up = (node) => node.parentElement ?? (node.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
        let depth = 0;
        for (let node = up(this); node && node !== document.body && !node.hasAttribute('data-fixture'); node = up(node)) depth += 1;
        const style = getComputedStyle(this, pseudo);
        const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
        const edges = (sides) => (style.boxSizing === 'content-box' ? sides.reduce((total, side) => total + px('padding-' + side) + px('border-' + side + '-width'), 0) : 0);
        return {
          depth,
          computed: Object.fromEntries(longhands.map((name) => [name, style.getPropertyValue(name)])),
          // A pseudo-element's text is its content value, which pseudoText reads.
          // An own-text part reads only the element's own text nodes, not its children's.
          text: pseudo ? style.content : ownText ? [...this.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join('').trim()
            : 'value' in this && typeof this.value === 'string' ? this.value : this.textContent.trim(),
          svg: this instanceof SVGElement ? this.outerHTML : null,
          strokeWidth: style.getPropertyValue('stroke-width'),
          // The untransformed border box, which a transform scales.
          box: longhands.includes('transform') ? { width: px('width') + edges(['left', 'right']), height: px('height') + edges(['top', 'bottom']) } : null,
          rect: (({ width, height }) => ({ width: Math.round(width * 1000) / 1000, height: Math.round(height * 1000) / 1000 }))(this.getBoundingClientRect()),
        };
      }`,
    });
    await cdp.send('Runtime.releaseObject', { objectId: object.objectId });
    const { depth, computed, text, svg, strokeWidth, box, rect } = facts.result.value;
    if (!matched.has(nodeId)) matched.set(nodeId, await cdp.send('CSS.getMatchedStylesForNode', { nodeId }));
    const context = styleContext(matched.get(nodeId), { depth, pseudo, sources, layers, at: `${at.family} ${at.variant} part ${at.part}` });
    const resolutions = {};
    for (const longhand of longhands) {
      const measured = resolveProperty(context, longhand, tokens);
      // The spec draws a transform from computed values, whichever kind (a token, say) declared it.
      if (measured.kind === 'literal' || measured.kind === 'expression' || TRANSFORM_LONGHANDS.includes(longhand)) measured.computed = computed[longhand];
      resolutions[longhand] = measured;
    }
    return { resolutions, text, svg, strokeWidth, box, rect };
  };

  // The placeholder element in an input's user-agent shadow root.
  const placeholderNode = async (nodeId, at) => {
    const { node } = await cdp.send('DOM.describeNode', { nodeId, depth: 2, pierce: true });
    const holder = (node.shadowRoots ?? []).flatMap((shadow) => shadow.children ?? []).find((child) => child.pseudoIdentifier === 'placeholder' || child.attributes?.includes('-webkit-input-placeholder'));
    if (!holder) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${at.family} ${at.variant} part ${at.part} has no placeholder`);
    const { nodeIds: [placeholder] } = await cdp.send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds: [holder.backendNodeId] });
    return placeholder;
  };

  // Wait in the page for the transitions a change started (see settleInPage); a page error or an animation still running fails.
  const settle = async (after) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression: `(${settleInPage})({ rounds: 20, milliseconds: 5000 })`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`MUXUI_FIGMA_COMPONENTS_SETTLE: ${setKey} after ${after}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    const stuck = result.value;
    if (stuck) throw new Error(`MUXUI_FIGMA_COMPONENTS_SETTLE: ${setKey} after ${after}: ${stuck.name} on the element of class ${stuck.target} is still running after 20 rounds or 5 s`);
  };

  // Attributes a state effect names that an element does not already carry.
  const missingAttributes = async (nodeId, attributes) => {
    const present = new Set((await cdp.send('DOM.getAttributes', { nodeId })).attributes.filter((_, index) => index % 2 === 0));
    return attributes.filter((attribute) => !present.has(attribute));
  };

  for (const mode of modes) {
    await cdp.send('DOM.setAttributeValue', { nodeId: html, name: 'data-muxui-color-scheme', value: mode.colorScheme });
    await cdp.send('DOM.setAttributeValue', { nodeId: html, name: 'data-muxui-density', value: mode.density });
    // A mode switch starts the CSS transitions on colours it changes; measure their end values.
    await settle(`switching to ${mode.key}`);
    for (const [index, variant] of variants.entries()) {
      // A portal set's page renders one variant, whose parts may sit anywhere in the document.
      const wrapper = anatomy.portal ? root.nodeId : await query(root.nodeId, `[data-fixture="${variant.key}"]`);
      // A set without states has no state target.
      const { effect, stateTarget } = variant;
      const target = stateTarget ? await query(wrapper, stateTarget) : undefined;
      if (stateTarget && !target) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${setKey} ${variant.key} has no state target`);
      if (target) await cdp.send('CSS.forcePseudoState', { nodeId: target, forcedPseudoClasses: effect.pseudo });
      for (const attribute of target ? effect.attributes : []) await cdp.send('DOM.setAttributeValue', { nodeId: target, name: attribute, value: 'true' });
      // Part effects set attributes on named parts; only the ones added are removed after.
      const added = [];
      for (const { part: partId, attributes } of effect.parts) {
        const part = anatomy.parts.find(({ id }) => id === partId);
        if (!partPresent(part, variant)) continue;
        const nodeId = await query(wrapper, selectorFor(part.selector, variant));
        if (!nodeId) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${setKey} ${variant.key} part ${partId} has no element for its state effect`);
        const missing = await missingAttributes(nodeId, attributes);
        for (const attribute of missing) await cdp.send('DOM.setAttributeValue', { nodeId, name: attribute, value: '' });
        added.push({ nodeId, attributes: missing });
      }
      // A forced state starts the transitions it changes (a hover fill); measure their end values.
      if (target || added.length) await settle(`forcing ${variant.key} in ${mode.key}`);

      const matched = new Map();
      for (const part of anatomy.parts) {
        if (!partPresent(part, variant)) continue;
        const own = selectorFor(part.selector, variant);
        const from = part.measureFrom?.(variant) ?? {};
        const groups = new Map();
        for (const longhand of partLonghands(part)) {
          const selector = from[longhand] ?? own;
          groups.set(selector, [...(groups.get(selector) ?? []), longhand]);
        }
        const record = (output[index].parts[part.id] ??= { properties: {} });
        for (const [selector, longhands] of groups) {
          const facts = await measureElement(wrapper, selector, selector === own ? part.pseudo : undefined, longhands, { family: setKey, variant: variant.key, part: part.id }, matched, selector === own && part.ownText);
          for (const longhand of longhands) (record.properties[longhand] ??= {})[mode.key] = facts.resolutions[longhand];
          if (facts.box) (record.box ??= {})[mode.key] = facts.box;
          if (selector !== own) continue;
          // The rendered size: the root's for value parity, every part's for the compile's size check; the audit compares only properties.
          if (!part.pseudo) (record.rect ??= {})[mode.key] = facts.rect;
          // A placeholder is an element; a ::before or ::after draws its content value.
          if (part.node === 'TEXT') record.text = part.pseudo && part.pseudo !== 'placeholder' ? pseudoText(facts.text, `${setKey} ${variant.key} part ${part.id} ::${part.pseudo}`) : facts.text;
          const glyph = glyphName(part, variant);
          if (glyph) {
            record.glyph = glyph;
            // The stroke this instance draws, in viewBox units; the glyph component draws Lucide's.
            const stroke = Number.parseFloat(facts.strokeWidth);
            if (Number.isFinite(stroke)) record.glyphStroke = stroke;
            const svg = normalizeSvg(facts.svg);
            if (glyphs[glyph] !== undefined && glyphs[glyph] !== svg) {
              throw new Error(`MUXUI_FIGMA_COMPONENTS_GLYPH_CONFLICT: ${glyph} renders differently within ${setKey} (${variant.key} ${mode.key})`);
            }
            glyphs[glyph] = svg;
          }
        }
      }
      if (target) await cdp.send('CSS.forcePseudoState', { nodeId: target, forcedPseudoClasses: [] });
      for (const attribute of target ? effect.attributes : []) await cdp.send('DOM.removeAttribute', { nodeId: target, name: attribute });
      for (const { nodeId, attributes } of added) for (const attribute of attributes) await cdp.send('DOM.removeAttribute', { nodeId, name: attribute });
    }
  }
  return { variants: output, glyphs };
}

/**
 * A deterministic sample of a resolved set for tests: every state of one base
 * combination of axis values (the first preview variant's, else the first
 * variant's), the rest state of each combination that changes one axis from
 * it, a diagonal that measures each other state once at one of those
 * neighbours, and the preview variants. Neighbours are listed axis by axis;
 * the diagonal pairs the last state with the last neighbour and runs
 * backwards, wrapping round the neighbours. The CLI measures every variant.
 * @template {{ anatomy: { rest?: string, preview?: string[] }, variants: { key: string, axes: Record<string, string>, state?: string }[] }} T
 * @param {T} resolved
 * @returns {T}
 */
export function sampleVariants(resolved) {
  const { anatomy, variants } = resolved;
  const preview = new Set(anatomy.preview ?? []);
  const base = (variants.find(({ key }) => key === anatomy.preview?.[0]) ?? variants[0]).axes;
  const changedAxes = (axes) => Object.keys(base).filter((axis) => axes[axis] !== base[axis]);
  const rest = anatomy.rest ?? variants[0].state;
  const atRest = (variant) => variant.state === undefined || variant.state === rest;
  const neighbours = Object.keys(base).flatMap((axis) => variants.filter((variant) => atRest(variant) && changedAxes(variant.axes).join() === axis));
  const states = [...new Set(variants.map(({ state }) => state))].filter((state) => state !== undefined && state !== rest);
  const diagonal = new Set(neighbours.length === 0 ? [] : states.flatMap((state, index) => {
    const fromEnd = states.length - 1 - index;
    const at = neighbours[neighbours.length - 1 - (fromEnd % neighbours.length)].axes;
    // `exclude` may have removed the combination in this state.
    return variants.filter((variant) => variant.state === state && Object.keys(base).every((axis) => variant.axes[axis] === at[axis])).map(({ key }) => key);
  }));
  return {
    ...resolved,
    variants: variants.filter((variant) => {
      const changed = changedAxes(variant.axes).length;
      return preview.has(variant.key) || changed === 0 || (changed === 1 && atRest(variant)) || diagonal.has(variant.key);
    }),
  };
}

function sortKeys(object) {
  return Object.fromEntries(Object.entries(object).sort(([left], [right]) => (left < right ? -1 : 1)));
}

/** The stroke width, in viewBox units, of every glyph component: Lucide's default. */
export const GLYPH_STROKE = 2;

/**
 * Keep only the glyph geometry and stroke attributes; colour is bound in
 * Figma. Every rendering of an icon becomes one SVG, at its viewBox size with
 * Lucide's stroke: an instance takes its size from its part and its stroke
 * from its measured `glyphStroke`.
 */
export function normalizeSvg(svg) {
  if (!svg) throw new Error('MUXUI_FIGMA_COMPONENTS_GLYPH_MISSING: a GLYPH part must select an <svg> element');
  const [, , width, height] = (/\sviewBox="([^"]*)"/u.exec(svg)?.[1] ?? '0 0 24 24').trim().split(/[\s,]+/u);
  return svg
    .replace(/\s(?:class|aria-hidden|focusable|style|data-[a-z-]+)="[^"]*"/gu, '')
    .replace(/\swidth="[^"]*"/u, ` width="${width}"`)
    .replace(/\sheight="[^"]*"/u, ` height="${height}"`)
    .replace(/stroke-width="[^"]*"/u, `stroke-width="${GLYPH_STROKE}"`)
    .replace(/stroke="currentColor"/gu, 'stroke="#000000"')
    .replace(/\s+/gu, ' ')
    .replace(/>\s+</gu, '><')
    .trim();
}

/**
 * Whether a set has motion states: a state effect that sets a
 * `data-muxui-motion-*` attribute on a part. Such a set measures with motion
 * allowed, since reduced-motion rules undo what the state draws (the Switch
 * thumb's squash), and with transitions and animations stopped instead.
 */
export function hasMotionStates(resolved) {
  return resolved.variants.some(({ effect }) => effect.parts.some(({ attributes }) => attributes.some((attribute) => attribute.startsWith('data-muxui-motion-'))));
}

/**
 * The locale every page renders in, whatever the machine's: date and number
 * fixtures (Calendar's week start, a DateField's segment order) depend on it.
 * US English is headless Chrome's own default, which the pins were taken in;
 * calendar records find a date's cell by its attributes, not its place.
 */
export const MEASURE_LOCALE = 'en-US';

/**
 * Pages measured at once per set by default. Each browser context has its own
 * renderer, so the matched-styles calls run in parallel. The count is fixed,
 * not taken from the machine's cores, so every machine slices a set's
 * variants and modes over its pages the same way.
 */
const PARALLEL_PAGES = 4;

/**
 * Wait in the page until every finite transition or animation has ended, for
 * at most `rounds` rounds and `milliseconds`. Infinite ones never end and are
 * left running. Returns undefined when settled, else the first animation still
 * running, by name and its target's class.
 * @param {import('playwright-core').Page} page
 */
export async function settleAnimations(page, { rounds = 20, milliseconds = 5000 } = {}) {
  return page.evaluate(settleInPage, { rounds, milliseconds });
}

/** `settleAnimations`' body, run in the page (also through CDP after a mode switch). */
async function settleInPage({ rounds, milliseconds }) {
  const deadline = performance.now() + milliseconds;
  const running = () => document.getAnimations().filter((animation) => animation.playState === 'running' && animation.effect?.getComputedTiming().endTime !== Infinity);
  // getAnimations() brings style up to date, so a change that starts no transition returns at once.
  if (running().length === 0) return undefined;
  for (let round = 0; round < rounds && performance.now() < deadline; round += 1) {
    // Two frames, or the deadline: a hidden page may not run frames at all.
    await Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), new Promise((done) => setTimeout(done, Math.max(0, deadline - performance.now())))]);
    const finite = running();
    if (finite.length === 0) return undefined;
    const timeout = new Promise((done) => setTimeout(done, Math.max(0, deadline - performance.now())));
    await Promise.race([Promise.all(finite.map((animation) => animation.finished.catch(() => undefined))), timeout]);
  }
  const [stuck] = running();
  if (!stuck) return undefined;
  return { name: stuck.animationName || stuck.transitionProperty || stuck.id || 'unnamed', target: stuck.effect?.target?.getAttribute('class') || '(none)' };
}

/** The fixtures whose root selector matches nothing, in the page: in the fixture, or anywhere for a portal set. */
const absentRoots = ({ roots, portal }) => roots.filter(({ key, selector }) => !(portal ? document : document.querySelector(`[data-fixture="${key}"]`))?.querySelector(selector));

/**
 * A measured `color-mix` in srgb of two tints of one colour (each that colour
 * mixed with transparent, as the tag tints are), in one token graph's mode:
 * the colour and its alpha in percent (each tint's weight times its share,
 * scaled down when the shares sum under 100%), or undefined for any other value.
 * @param {{ kind: string, value?: string, tokens?: string[] }} measured
 * @param {ReturnType<typeof compileTokenGraph>} graph
 */
export function mixTint(measured, graph) {
  if (measured.kind !== 'expression' || !/^color-mix\(in srgb,/u.test(measured.value ?? '')) return undefined;
  const terms = [...measured.value.matchAll(/var\(--muxui-([a-z0-9-]+)\)\s+(\d*\.?\d+)%/gu)].map(([, name, percent]) => ({
    mix: graph.tokens[(measured.tokens ?? []).find((id) => id.replaceAll('.', '-') === name)]?.mix,
    share: Number(percent) / 100,
  }));
  if (terms.length !== 2 || terms.some(({ mix }) => !mix || !/^#[0-9a-f]{6}00$/iu.test(mix.color) || mix.token !== terms[0].mix?.token)) return undefined;
  const total = terms.reduce((sum, { share }) => sum + share, 0);
  if (!total) return undefined;
  const alpha = (terms.reduce((sum, { share, mix }) => sum + share * mix.weight, 0) / total) * Math.min(total, 1);
  return { token: terms[0].mix.token, percent: Math.round(alpha * 10000) / 100 };
}

/**
 * One slice's measurements taken on several pages, each in some of the
 * modes, as one: every per-mode record (properties, box, rect) in `modes`
 * order, the rest from the first page.
 */
function mergeModes(measured, modes) {
  if (measured.length === 1) return measured[0];
  const inOrder = (records) => Object.fromEntries(modes.flatMap(({ key }) => records.filter((record) => record && key in record).map((record) => [key, record[key]])));
  return {
    glyphs: Object.assign({}, ...measured.map(({ glyphs }) => glyphs)),
    variants: measured[0].variants.map((variant, index) => ({
      ...variant,
      parts: Object.fromEntries(Object.entries(variant.parts).map(([id, record]) => {
        const records = measured.map((slice) => slice.variants[index].parts[id]);
        const merged = { ...record, properties: Object.fromEntries(Object.keys(record.properties).map((longhand) => [longhand, inOrder(records.map((each) => each.properties[longhand]))])) };
        for (const field of ['box', 'rect']) if (record[field]) merged[field] = inOrder(records.map((each) => each[field]));
        return [id, merged];
      })),
    })),
  };
}

/**
 * Render and measure resolved anatomies. One server serves every set; each set
 * renders into its own document, measured in slices on `parallelPages` pages.
 * With `isolate`, a set that fails gives `{ family, error }` in its place and
 * the others are still measured. `modes` limits the measured modes; the
 * mode audit needs them all, and measurements of several modes come back
 * through `unifyModes`.
 * @param {ReturnType<typeof import('./anatomy.mjs').resolveAnatomy>} resolvedFamilies
 * @param {{ parallelPages?: number, isolate?: boolean, modes?: string[] }} [options]
 */
export async function measureFamilies(resolvedFamilies, { parallelPages = PARALLEL_PAGES, isolate = false, modes: keys = MODES.map(({ key }) => key) } = {}) {
  const modes = MODES.filter(({ key }) => keys.includes(key));
  if (!modes.length) throw new Error(`MUXUI_FIGMA_COMPONENTS_MODES: modes must name measured modes (${MODES.map(({ key }) => key).join(', ')})`);
  if (!Number.isInteger(parallelPages) || parallelPages < 1) throw new Error(`MUXUI_FIGMA_COMPONENTS_PAGES: parallelPages must be a positive integer, not ${parallelPages}`);
  const { source, tokens } = await loadTokenSource();
  const pages = {};
  const modules = {};
  // One page per resolved set, named after its position and key.
  const pageNames = new Map(resolvedFamilies.map(({ key }, index) => [key, `figma-${index}-${key.replace(/[^a-z0-9-]+/giu, '-')}`]));
  const pageName = (key) => pageNames.get(key);
  // A set's page renders every variant; a portal set has a page per variant, named by its position.
  const pageOf = (resolved, variant) => (resolved.anatomy.portal ? `${pageName(resolved.key)}-${resolved.variants.indexOf(variant)}` : pageName(resolved.key));
  for (const resolved of resolvedFamilies) {
    const rendered = resolved.anatomy.portal ? resolved.variants.map((variant) => [variant]) : [resolved.variants];
    for (const variants of rendered) {
      const page = pageOf(resolved, variants[0]);
      // A root with a preview width renders at that width, as Figma draws it.
      modules[`/${page}.mjs`] = entryModule(variants.map((variant) => ({ key: variant.key, component: variant.component, props: variant.props, width: resolved.anatomy.parts[0].layout?.previewWidth, after: resolved.anatomy.after })));
      pages[`/${page}.html`] = pageShell({
        attributes: `data-muxui-color-scheme="${MODES[0].colorScheme}" data-muxui-density="${MODES[0].density}"`,
        entry: `/${page}.mjs`,
        stillMotion: hasMotionStates(resolved),
      });
    }
  }
  const server = await startServer({ pages, modules });
  let browser;
  try {
    browser = await launchBrowser();
    // Open the page that renders a slice of a set's variants and measure the slice.
    const measureSlice = async (resolved, slice, sliceModes = modes) => {
      const rendered = resolved.anatomy.portal ? slice : resolved.variants;
      const motion = hasMotionStates(resolved);
      const context = await browser.newContext({ viewport: { width: 1600, height: 1200 }, locale: MEASURE_LOCALE, reducedMotion: motion ? 'no-preference' : 'reduce' });
      try {
        return await measurePage(resolved, slice, rendered, context, sliceModes);
      } finally {
        await context.close();
      }
    };
    const measurePage = async (resolved, slice, rendered, context, sliceModes) => {
      const browserPage = await context.newPage();
      const errors = [];
      browserPage.on('pageerror', (error) => errors.push(error.message));
      const cdp = await context.newCDPSession(browserPage);
      const sources = new Map();
      cdp.on('CSS.styleSheetAdded', ({ header }) => {
        const path = header.sourceURL ? new URL(header.sourceURL, server.url).pathname.replace(/^\//u, '') : '';
        if (path) sources.set(header.styleSheetId, `/${path}` === STYLESHEET_PATH ? LIBRARY_STYLESHEET : path);
      });
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      await browserPage.goto(`${server.url}/${pageOf(resolved, slice[0])}.html`);
      // A page error (a fixture naming no export, say) fails at once rather than at the timeout.
      const fixtures = () => browserPage.evaluate(() => document.querySelectorAll('[data-fixture]').length);
      for (const deadline = Date.now() + 30_000; await fixtures() !== rendered.length;) {
        if (errors.length || Date.now() > deadline) throw new Error(`MUXUI_FIGMA_COMPONENTS_RENDER: ${resolved.key} rendered ${await fixtures()} of ${rendered.length} fixtures\n${errors.join('\n')}`);
        await new Promise((done) => setTimeout(done, 100));
      }
      // Every fixture has rendered; its root, which an overlay opens after mounting, gets a few seconds more.
      const root = resolved.anatomy.parts[0];
      const roots = rendered.map((variant) => ({ key: variant.key, selector: selectorFor(root.selector, variant) }));
      const args = { roots, portal: Boolean(resolved.anatomy.portal) };
      let absent = await browserPage.evaluate(absentRoots, args);
      for (const deadline = Date.now() + 5_000; absent.length && Date.now() < deadline;) {
        await new Promise((done) => setTimeout(done, 100));
        absent = await browserPage.evaluate(absentRoots, args);
      }
      const [missing] = absent;
      if (missing) throw new Error(`MUXUI_FIGMA_COMPONENTS_PART_MISSING: ${resolved.key} ${missing.key} part ${root.id} matches nothing for ${missing.selector}${errors.length ? `\n${errors.join('\n')}` : ''}`);
      // Settle before measuring: fonts load, layout effects (for example the
      // Tabs indicator) run, and every finite transition or animation they start ends.
      await browserPage.evaluate(() => document.fonts.ready.then(() => undefined));
      const stuck = await settleAnimations(browserPage);
      if (stuck) throw new Error(`MUXUI_FIGMA_COMPONENTS_SETTLE: ${resolved.key}: ${stuck.name} on the element of class ${stuck.target} is still running after 20 rounds or 5 s`);
      const measured = await measureVariants(cdp, resolved, slice, tokens, sources, sliceModes);
      if (errors.length) throw new Error(`MUXUI_FIGMA_COMPONENTS_PAGE_ERROR: ${resolved.key}: ${errors.join('\n')}`);
      return measured;
    };
    const measureSet = async (resolved) => {
      const size = Math.ceil(resolved.variants.length / parallelPages);
      const slices = [];
      for (let start = 0; start < resolved.variants.length; start += size) slices.push(resolved.variants.slice(start, start + size));
      // A portal set measures a page per variant, `parallelPages` at a time.
      const measured = [];
      if (resolved.anatomy.portal) {
        for (let start = 0; start < resolved.variants.length; start += parallelPages) {
          measured.push(...await Promise.all(resolved.variants.slice(start, start + parallelPages).map((variant) => measureSlice(resolved, [variant]))));
        }
      } else {
        // Fewer slices than modes (a set of few variants, as value parity measures, or a machine of few cores):
        // each slice's modes are split over up to one page per mode, so one large variant is not measured on one page.
        const groups = Math.max(1, Math.min(modes.length, Math.floor(Math.max(parallelPages, modes.length) / slices.length)));
        const modeGroups = Array.from({ length: groups }, (_, group) => modes.filter((_, index) => index % groups === group));
        const parts = await Promise.all(slices.flatMap((slice) => modeGroups.map((group) => measureSlice(resolved, slice, group))));
        for (let start = 0; start < parts.length; start += groups) measured.push(mergeModes(parts.slice(start, start + groups), modes));
      }
      const glyphs = {};
      for (const [glyph, svg] of measured.flatMap((slice) => Object.entries(slice.glyphs))) {
        if (glyphs[glyph] !== undefined && glyphs[glyph] !== svg) throw new Error(`MUXUI_FIGMA_COMPONENTS_GLYPH_CONFLICT: ${glyph} renders differently within ${resolved.key}`);
        glyphs[glyph] = svg;
      }
      return { family: resolved.key, modes: modes.map(({ key }) => key), glyphs: sortKeys(glyphs), variants: measured.flatMap((slice) => slice.variants) };
    };
    const results = [];
    for (const resolved of resolvedFamilies) {
      results.push(isolate ? await measureSet(resolved).catch((error) => ({ family: resolved.key, error: error.message })) : await measureSet(resolved));
    }
    if (modes.length < 2) return results;
    const exported = compileFigmaExport({ source });
    return unifyModes(results, { source, exported, preferred: libraryPreferences(resolvedFamilies, { exported }) }).measurements;
  } finally {
    await browser?.close();
    await server.close();
  }
}
