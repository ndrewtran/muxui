/*
 * Spec compiler: turns audited measurements into a deterministic Figma
 * component-spec document. Each resolved set (one component of a family's
 * record) becomes one component set whose variants hold auto-layout part
 * trees with variables, text styles, and effect styles bound by token ID,
 * plus its component properties and the layers that reference them. A
 * coverage report lists every field that is literal, derived, or unbound,
 * with its reason.
 *
 * A set's `family` field and its `component-set:` and `component:` IDs use the
 * set key: the family slug for the set named like the catalog record, else
 * `<family>/<component name>`. Lucide INSTANCE parts compile to GLYPH nodes
 * that instance the spec's glyph components; other INSTANCE parts compile to
 * INSTANCE nodes naming `of`, variant `values` and `expose`.
 */
import { canonicalDigest } from '@muxui/schema';
import { compileTokenGraph } from '@muxui/tokens';
import { FIGMA_STAND_IN_KEYS, compileFigmaExport } from '@muxui/tokens/figma';
import { glyphName, instanceOf, instanceValues, partModes, partPresent, propertyParts, selectorFor, statePosition } from './anatomy.mjs';
import { DEFAULT_MODE, GLYPH_STROKE, libraryPreferences, mixTint, unifyModes } from './measure.mjs';
import { comparable, pinnedValue, RELATIVE_LENGTH } from './audit.mjs';
import { LIBRARY_EXCEPTIONS } from './library-exceptions/index.mjs';
import { transformScaleRotation } from './css.mjs';

const SPEC_FORMAT = 'muxui-figma-components-v2';
const ROOT_FONT_SIZE_PX = 16;
const FULL_RADIUS = 9999;
const FONT_STYLES = Object.freeze({
  100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black',
});

/**
 * Reasons a painted field may stay unbound, by `<set key>.<part>.<field>`:
 * `fills`, `strokes`, `text.fills`, `glyph.strokes`, `overlay` (a background
 * image) or `effects` (a shadow colour). A documented field is reported
 * `literal` with its reason; any other unbound paint fails binding coverage.
 */
const PRESET_SWATCH = 'a theme preset\'s sample colour, passed inline';
const INLINE_HUE = 'React Aria paints the value\'s hue inline; no token names a value';
const INLINE_VALUE = 'React Aria paints the value inline; no token names a value';
const CURRENT_TINT = 'a tint of currentColor (color-mix with transparent), which follows the text around it; no token names it';
const UNBOUND_PAINT_REASONS = Object.freeze(Object.fromEntries([
  ...Array.from({ length: 8 }, (_, index) => [`theme-picker.standard-${index + 1}-swatch.fills`, PRESET_SWATCH]),
  ...Array.from({ length: 7 }, (_, index) => [`theme-picker.monochrome-${index + 1}-swatch.fills`, PRESET_SWATCH]),
  ['avatar.root.fills', CURRENT_TINT],
  ['tag-group/Tag.dot.fills', 'a selected tag\'s dot paints currentColor, the tag\'s text colour; the measurement reads the keyword, not the token behind the text colour'],
  ['sidebar.item-1-link.overlay', CURRENT_TINT],
  ['color-area.area.fills', INLINE_HUE],
  ['color-picker.area.fills', INLINE_HUE],
  ['color-wheel.face.fills', INLINE_HUE],
  ['color-area.area-thumb.fills', INLINE_VALUE],
  ['color-picker.area-thumb.fills', INLINE_VALUE],
  ['color-slider.thumb-face.fills', INLINE_VALUE],
  ['color-slider.track.overlay', 'React Aria paints the channel\'s range as an inline gradient from the value; no token names a value'],
  ['color-swatch.root.fills', 'the swatch paints the colour it shows, a value passed as a prop; no token names a value'],
  ['color-swatch.root.overlay', 'a two-colour swatch splits its value\'s colours in an inline gradient; no token names a value'],
  ['text-editor.textbox.effects', 'the focus glow layer is a 0 px shadow, which paints nothing; its colour, the neutral halo token, reaches it through nested custom properties the measurement does not resolve'],
]));

/** Why `unifyModes` took one of several variables, by its `decidedBy`. */
const TIE_RULES = Object.freeze({
  library: 'the library binds this one on the same layer.',
  alias: 'it or another of them aliases each of the others, and nothing aliases it.',
  own: 'this one is the set\'s own component variable.',
  semantic: 'this one is the only semantic token among them.',
});

/**
 * The one tint a `color-mix` of tints gives a share to (Tag's outline edge
 * mixes the weak tint at 0% and the heavy at 80%), with that share, or
 * undefined when it mixes several.
 */
function ringTint(measured) {
  const terms = [...(measured.value ?? '').matchAll(/var\(--muxui-([a-z0-9-]+)\)\s+(\d*\.?\d+)%/gu)]
    .map(([, name, percent]) => ({ token: (measured.tokens ?? []).find((id) => id.replaceAll('.', '-') === name), percent: Number(percent) }))
    .filter(({ percent }) => percent > 0);
  return terms.length === 1 && terms[0].token ? terms[0] : undefined;
}

/** The layer field each component property type references. */
const REFERENCE_FIELDS = Object.freeze({ TEXT: 'characters', BOOLEAN: 'visible', INSTANCE_SWAP: 'mainComponent', SLOT: 'slotContentId' });

/** The coverage reason of a root size taken from the rendered fixture. */
export const RENDERED_SIZE = 'A frame without auto layout cannot hug its content; Figma takes the rendered size, which depends on the fixture\'s sample text.';

/** Token facts the spec compiler needs from the canonical source and its token export. */
function tokenContext(source, exported) {
  const graph = compileTokenGraph(source);
  const standIns = new Set(FIGMA_STAND_IN_KEYS);
  return {
    // The Compact density's graph, to tell which bound lengths change with density.
    compact: compileTokenGraph(source, { modes: { ...source.theme.defaultModes, density: 'compact' } }),
    exportDigest: exported.provenance.exportDigest,
    // Bindable variables: tokens by ID, stand-ins by key.
    variableTypes: new Map(exported.variables.filter(({ tokenId, key }) => tokenId || standIns.has(key)).map(({ tokenId, key, type }) => [tokenId ?? key, type])),
    // Effect style token ID to its effects, in the export's (CSS) layer order.
    effectStyles: new Map(exported.effectStyles.map(({ tokenId, effects }) => [tokenId, effects])),
    textStyles: exported.textStyles.map(({ id, bindings }) => ({ id, bindings })),
    graph,
  };
}

function round(value) {
  return Number(value.toFixed(3));
}

/**
 * A bound FLOAT's value in the default mode, in pixels for a dimension, or 0
 * for a variable the token graph has no numeric value for (the tests' stand-ins).
 */
function tokenPx(tokens, id) {
  const token = tokens.graph.tokens[id];
  return round(token?.relative ? token.relative.value * ROOT_FONT_SIZE_PX : Number(token?.value) || 0);
}

// Pixels for a CSS length literal, or undefined when it is not a fixed length.
function lengthPx(text) {
  if (text === undefined) return undefined;
  const trimmed = text.trim();
  if (trimmed === '0') return 0;
  const match = /^(-?\d*\.?\d+)(px|rem)$/u.exec(trimmed);
  if (!match) return undefined;
  return round(Number(match[1]) * (match[2] === 'rem' ? ROOT_FONT_SIZE_PX : 1));
}

function parseRgba(text) {
  const match = /^rgba?\(([^)]+)\)$/u.exec(text ?? '');
  if (!match) return undefined;
  const [r, g, b, a = '1'] = match[1].split(/[\s,/]+/u).filter(Boolean);
  return { r: round(Number(r) / 255), g: round(Number(g) / 255), b: round(Number(b) / 255), a: round(Number(a)) };
}

function isTransparent(measured) {
  if (measured.kind !== 'literal') return false;
  const color = parseRgba(measured.computed);
  return measured.value === 'transparent' || measured.value === 'none' || (color !== undefined && color.a === 0);
}

/**
 * Compile one resolved set. `measured` is that set's measurement document
 * after `unifyModes`, so the default mode stands for every mode.
 */
function compileSet(resolved, measured, tokens) {
  const { key, anatomy, axes, states, variants } = resolved;
  const coverage = [];
  const note = (part, field, status, reason, value) => coverage.push({ part, field, status, reason, ...(value === undefined ? {} : { value }) });
  // An unbound paint, unless the table documents why it stays so.
  const unbound = (part, field, reason, value) => {
    const documented = UNBOUND_PAINT_REASONS[`${key}.${part}.${field.replace(/\[\d+\]$/u, '')}`];
    note(part, field, documented ? 'literal' : 'unbound', documented ?? reason, value);
  };
  const variable = (part, field, token, type) => {
    if (tokens.variableTypes.get(token) !== type) {
      throw new Error(`MUXUI_FIGMA_COMPONENTS_BINDING_TYPE: ${key} ${part} ${field} resolves to ${token}, which is not a ${type} variable`);
    }
    note(part, field, 'bound');
    return { token };
  };

  const byKey = new Map(measured.variants.map((variant) => [variant.key, variant]));
  const children = (parentId) => anatomy.parts.filter((part) => part.parent === parentId);
  // Grid: a row per combination of catalog axes; a column per record-axis value and state.
  const rowAxes = axes.filter((axis) => !axis.props);
  const columnAxes = axes.filter((axis) => axis.props);
  const stateIndex = new Map(states.map((state, index) => [state, index]));
  // Figma takes the top-left variant as the set's default: the default variant's row comes first, and each
  // record axis lists its default value first among the columns.
  const rowOf = (variant) => JSON.stringify(rowAxes.map(({ key: axis }) => variant.axes[axis]));
  const rowKeys = resolved.defaultVariant ? [rowOf(resolved.defaultVariant)] : [];
  const columnValues = new Map(columnAxes.map((axis) => [axis.key, [axis.default ?? axis.values[0], ...axis.values.filter((value) => value !== (axis.default ?? axis.values[0]))]]));
  const references = new Map();
  for (const property of anatomy.properties ?? []) {
    for (const part of propertyParts(property)) references.set(part, { ...references.get(part), [REFERENCE_FIELDS[property.type]]: property.name });
  }

  const compiled = variants.map((variant) => {
    const record = byKey.get(variant.key);
    if (!record) throw new Error(`MUXUI_FIGMA_COMPONENTS_MEASUREMENT_MISSING: ${key} ${variant.key}`);
    const unified = new Set();
    const value = (partId, longhand) => {
      const byMode = record.parts[partId]?.properties[longhand];
      if (!byMode) throw new Error(`MUXUI_FIGMA_COMPONENTS_MEASUREMENT_MISSING: ${key} ${variant.key} ${partId} ${longhand}`);
      const measuredValue = byMode[DEFAULT_MODE];
      for (const other of Object.values(byMode)) {
        if (comparable(other) !== comparable(measuredValue)) {
          throw new Error(`MUXUI_FIGMA_MODE_INCONSISTENT: ${key} ${variant.key} ${partId} ${longhand}; run unifyModes first`);
        }
      }
      if ((measuredValue.modeTokens || measuredValue.pinned) && !unified.has(`${partId} ${longhand}`)) {
        unified.add(`${partId} ${longhand}`);
        const tokensByMode = measuredValue.modeTokens && Object.entries(measuredValue.modeTokens).map(([mode, token]) => `${mode} ${token}`).join(', ');
        if (measuredValue.pinned && measuredValue.alternatives) {
          note(partId, longhand, 'derived', `CSS uses a different token per mode (${tokensByMode}); ${[measuredValue.token, ...measuredValue.alternatives].join(', ')} each carry them all and no rule prefers one, so the library exception ${measuredValue.pinned} takes the first by key.`, measuredValue.token);
        } else if (measuredValue.pinned) {
          note(partId, longhand, 'lossy', `The modes resolve differently and no one variable carries them; the library exception ${measuredValue.pinned} accepts the default mode's value, compiled the same in every mode.`, measuredValue.token ?? measuredValue.value);
        } else {
          const tie = measuredValue.alternatives ? ` ${measuredValue.alternatives.join(', ')} carry them too; ${TIE_RULES[measuredValue.decidedBy]}` : '';
          note(partId, longhand, 'derived', `CSS uses a different token per mode (${tokensByMode}); one variable carries them all.${tie}`, measuredValue.token);
        }
      }
      const { pinned, ...unpinned } = measuredValue;
      return unpinned;
    };

    // Numeric field: a FLOAT variable, a fixed literal, or nothing (hug/auto).
    const number = (part, field, measuredValue, { allowPercent = false, quiet = false } = {}) => {
      if (quiet) {
        const mark = coverage.length;
        const silent = number(part, field, measuredValue, { allowPercent });
        coverage.length = mark;
        return silent;
      }
      if (measuredValue.kind === 'token') return variable(part, field, measuredValue.token, 'FLOAT');
      if (measuredValue.kind === 'literal') {
        // Relative lengths use the browser's computed pixels; keywords such as
        // fit-content or auto leave the field to hug its content.
        const relative = RELATIVE_LENGTH.test(measuredValue.value);
        const px = lengthPx(measuredValue.value) ?? (relative ? lengthPx(measuredValue.computed) : undefined);
        if (px !== undefined) {
          if (px !== 0) note(part, field, 'literal', 'CSS declares a literal length.', `${measuredValue.value}`);
          return { value: px };
        }
        if (allowPercent && measuredValue.value === '50%') {
          note(part, field, 'literal', 'A 50% radius on a square part is fully round; Figma uses a 9999 radius.', '50%');
          return { value: FULL_RADIUS };
        }
        return undefined;
      }
      if (measuredValue.kind === 'expression') {
        const px = lengthPx(measuredValue.computed);
        note(part, field, 'literal', `Figma cannot express calc(); the default-mode computed value of ${measuredValue.value} is used.`, measuredValue.computed);
        return px === undefined ? undefined : { value: px };
      }
      return undefined;
    };

    // Colour: a COLOR variable paint, an overlay (token at N% opacity), or
    // nothing. Only a background (`fills`, `overlay`) may resolve to nothing,
    // meaning transparent; text, glyph, and painted stroke colours that resolve
    // to nothing or to a value outside the instance are unbound.
    const paint = (part, field, measuredValue, overlays) => {
      const background = field === 'fills' || field === 'overlay';
      if (measuredValue.kind === 'token') return [variable(part, field, measuredValue.token, 'COLOR')];
      if (measuredValue.kind === 'mix') {
        const bound = variable(part, field, measuredValue.token, 'COLOR');
        const opacity = round(measuredValue.percent / 100);
        if (background) {
          overlays.push({ token: measuredValue.token, opacity: { value: opacity }, mixed: true });
          return [];
        }
        note(part, `${field}.opacity`, 'derived', `color-mix(token ${measuredValue.percent}%, transparent) becomes the bound paint at that opacity.`, `${measuredValue.percent}%`);
        return [{ ...bound, opacity }];
      }
      if (measuredValue.kind === 'tint') {
        // A tint of one colour (`unifyModes` makes one only for a background): the colour on an overlay at an opacity variable's value.
        if (!background) throw new Error(`MUXUI_FIGMA_COMPONENTS_TINT: ${key} ${part} ${field} is a tint outside a background`);
        variable(part, field, measuredValue.token, 'COLOR');
        overlays.push({ token: measuredValue.token, opacity: variable(part, `${field}.opacity`, measuredValue.opacity, 'FLOAT'), tint: true });
        return [];
      }
      if (measuredValue.kind === 'overlay') return paint(part, field, measuredValue.paint, overlays);
      if (isTransparent(measuredValue)) return [];
      if (measuredValue.kind === 'none' || measuredValue.kind === 'outside') {
        if (background) return [];
        unbound(part, field, measuredValue.kind === 'none' ? 'No colour declaration resolves for this painted field.' : 'The colour comes from outside the component instance.', measuredValue.rule);
        return [];
      }
      const color = parseRgba(measuredValue.computed);
      unbound(part, field, `Painted colour ${measuredValue.value ?? measuredValue.kind} has no token.`, measuredValue.value);
      return color ? [{ color }] : [];
    };

    // Effects in Figma paint order: Figma draws later effects on top, CSS draws
    // the first box-shadow layer on top, so the layers are reversed.
    const shadow = (part, measuredValue) => {
      if (measuredValue.kind === 'token') {
        if (!tokens.effectStyles.has(measuredValue.token)) {
          throw new Error(`MUXUI_FIGMA_COMPONENTS_BINDING_TYPE: ${key} ${part} box-shadow resolves to ${measuredValue.token}, which is not an effect style`);
        }
        note(part, 'effects', 'bound');
        return { style: measuredValue.token };
      }
      if (measuredValue.kind === 'shadow') {
        const painted = measuredValue.layers.filter((layer) => !isTransparent(layer.color));
        return painted.flatMap((layer, index) => {
          const field = `effects[${index}]`;
          // A whole effect token beside other layers: a node takes one effect style, so its layers are copied.
          if (!layer.lengths.length && layer.color.kind === 'token' && tokens.effectStyles.has(layer.color.token)) {
            note(part, field, 'lossy', 'CSS adds this effect token to other shadow layers; a Figma node takes one effect style, so the style\'s layers are copied as literal effects.', layer.color.token);
            return tokens.effectStyles.get(layer.color.token).map(({ type, offset, radius, spread, color }) => ({ type, x: offset.x, y: offset.y, blur: radius, spread, color: { color } }));
          }
          const [x = 0, y = 0, blur = 0, spread = 0] = layer.lengths.map((length) => lengthPx(length) ?? 0);
          let color;
          const tint = mixTint(layer.color, tokens.graph);
          const ring = tint && ringTint(layer.color);
          if (layer.color.kind === 'token') color = variable(part, field, layer.color.token, 'COLOR');
          else if (ring) {
            // A tint ring (Tag's outline edge, 80% of the heavy tint): the one tint it mixes, bound, whose alpha follows the mode.
            color = variable(part, field, ring.token, 'COLOR');
            note(part, `${field}.alpha`, 'lossy', `A bound effect colour takes its variable's alpha: the ring draws ${ring.token} at its own alpha in each mode, where React draws ${ring.percent}% of it (${tint.percent}% in the default mode).`, `${ring.percent}% of ${ring.token}`);
          } else if (tint) {
            // Several tints mixed: the colour bound at full alpha.
            color = variable(part, field, tint.token, 'COLOR');
            note(part, `${field}.alpha`, 'lossy', `A bound effect colour takes the variable's alpha: the ring draws ${tint.token} opaque, where React draws ${tint.percent}% in the default mode.`, `${tint.percent}%`);
          }
          else if (layer.color.kind === 'mix') {
            variable(part, field, layer.color.token, 'COLOR');
            note(part, `${field}.alpha`, 'lossy', `A bound effect colour takes the variable's alpha; the ${layer.color.percent}% color-mix alpha is not kept.`, `${layer.color.percent}%`);
            color = { token: layer.color.token };
          } else {
            unbound(part, field, 'Shadow colour has no token.', layer.color.value);
            color = { color: parseRgba(layer.color.value) ?? { r: 0, g: 0, b: 0, a: 1 } };
          }
          if (layer.lengths.some((length) => lengthPx(length) !== 0)) note(part, `${field}.geometry`, 'literal', 'CSS declares literal shadow offsets, blur, and spread.', layer.lengths.join(' '));
          return [{ type: layer.inset ? 'INNER_SHADOW' : 'DROP_SHADOW', x, y, blur, spread, color }];
        }).reverse();
      }
      return undefined;
    };

    // Figma renders spread only on filled, clipped frames. A fill-less ring of
    // sharp spread shadows becomes outset frames with inside strokes, one band
    // per layer, as the hand-built pilot drew ghost focus rings.
    const ringsFor = (id, node, effects) => {
      if (node.fills.length || !Array.isArray(effects) || !effects.length) return undefined;
      if (!effects.every((effect) => effect.type === 'DROP_SHADOW' && effect.x === 0 && effect.y === 0 && effect.blur === 0 && effect.spread > 0)) return undefined;
      const corner = node.radius ?? node.radii?.topLeft;
      const radius = corner?.value ?? (corner?.token ? Number(tokens.graph.tokens[corner.token]?.value) : 0);
      const bands = [...effects].sort((left, right) => left.spread - right.spread);
      note(id, 'effects', 'derived', 'Figma draws spread shadows only on filled, clipped frames; this fill-less ring becomes outset frames with inside strokes, and their radii are default-mode pixels.');
      return bands.map((band, index) => {
        const weight = round(band.spread - (index ? bands[index - 1].spread : 0));
        return {
          part: `${id}-ring${index ? `-${index + 1}` : ''}`,
          type: 'FRAME',
          name: 'focus-ring',
          layout: { mode: 'NONE', positioning: 'ABSOLUTE', placement: 'outset', outset: band.spread },
          fills: [],
          strokes: [band.color],
          strokeWeights: { top: weight, right: weight, bottom: weight, left: weight },
          strokeAlign: 'INSIDE',
          ...(radius ? { radius: { value: radius >= FULL_RADIUS ? FULL_RADIUS : round(radius + band.spread) } } : {}),
        };
      });
    };

    const strokeOf = (partId, part) => {
      const sides = ['top', 'right', 'bottom', 'left'];
      // Declared widths first: Chromium snaps computed border widths to device pixels.
      const width = (side) => lengthPx(value(partId, `border-${side}-width`).value) ?? lengthPx(value(partId, `border-${side}-width`).computed) ?? 0;
      const painted = sides.filter((side) => value(partId, `border-${side}-style`).value !== 'none' && width(side) > 0);
      const overlays = [];
      if (painted.length) {
        const colors = new Set(painted.map((side) => comparable(value(partId, `border-${side}-color`))));
        if (colors.size > 1) throw new Error(`MUXUI_FIGMA_COMPONENTS_STROKE: ${key} ${part} borders use different colours per side`);
        const strokes = paint(part, 'strokes', value(partId, `border-${painted[0]}-color`), overlays);
        const weights = Object.fromEntries(sides.map((side) => [side, painted.includes(side) ? width(side) : 0]));
        note(part, 'strokeWeight', 'literal', 'CSS declares a literal border width.', `${weights.top} ${weights.right} ${weights.bottom} ${weights.left}`);
        return { strokes, weights, align: 'INSIDE', border: true };
      }
      const outlineWidth = lengthPx(value(partId, 'outline-width').value) ?? lengthPx(value(partId, 'outline-width').computed) ?? 0;
      if (value(partId, 'outline-style').value === 'none' || outlineWidth === 0) return undefined;
      const strokes = paint(part, 'strokes', value(partId, 'outline-color'), overlays);
      if (!strokes.length) return undefined;
      const offset = lengthPx(value(partId, 'outline-offset').value) ?? 0;
      note(part, 'strokeWeight', 'literal', 'CSS declares a literal outline width.', `${outlineWidth}px`);
      if (offset !== 0 && offset !== -outlineWidth) note(part, 'strokeAlign', 'literal', `The ${offset}px outline offset has no Figma equivalent; the outline is drawn as an outside stroke.`, `${offset}px`);
      const weights = { top: outlineWidth, right: outlineWidth, bottom: outlineWidth, left: outlineWidth };
      return { strokes, weights, align: offset === -outlineWidth ? 'INSIDE' : offset < 0 ? 'CENTER' : 'OUTSIDE' };
    };

    // A font size floored by max(<px>, token) (CommandPalette's input, kept at least 16 px) is the token wherever the token
    // clears the floor in both densities, as it does in the default theme; a floor that applies stays an expression.
    const flooredSize = (part, measuredValue) => {
      const match = measuredValue.kind === 'expression' && /^max\(\s*(\d*\.?\d+)px\s*,\s*var\(--muxui-([a-z0-9-]+)\)\s*\)$/u.exec(measuredValue.value ?? '');
      const token = match && (measuredValue.tokens ?? []).find((id) => id.replaceAll('.', '-') === match[2]);
      const floor = match && Number(match[1]);
      if (!token || tokenPx(tokens, token) < floor || tokenPx({ graph: tokens.compact }, token) < floor) return measuredValue;
      note(part, 'text.fontSize', 'derived', `CSS floors ${token} at ${floor}px, which it clears in every density, so the text takes the token.`, measuredValue.value);
      return { kind: 'token', token, ...(measuredValue.rule ? { rule: measuredValue.rule } : {}) };
    };

    const textOf = (partId, part, characters) => {
      const overlays = [];
      const fills = paint(part, 'text.fills', value(partId, 'color'), overlays);
      const size = flooredSize(part, value(partId, 'font-size'));
      const weight = value(partId, 'font-weight');
      const family = value(partId, 'font-family');
      const lineHeight = value(partId, 'line-height');
      const text = { characters, fills };
      const style = size.kind === 'token' && weight.kind === 'token'
        ? tokens.textStyles.find(({ bindings }) => bindings.fontSize === size.token && bindings.fontWeight === weight.token)
        : undefined;
      if (style) {
        note(part, 'text.style', 'bound');
        text.style = style.id;
        return text;
      }
      const fontSize = number(part, 'text.fontSize', size);
      if (fontSize) text.fontSize = fontSize;
      if (weight.kind === 'token') text.fontWeight = variable(part, 'text.fontWeight', weight.token, 'FLOAT');
      const familyValue = family.kind === 'token' ? tokens.graph.tokens[family.token]?.value : family.value;
      const weightValue = weight.kind === 'token' ? tokens.graph.tokens[weight.token]?.value : Number(weight.value);
      text.fontName = { family: String(familyValue ?? 'Inter').split(',')[0].trim().replace(/^["']|["']$/gu, ''), style: FONT_STYLES[weightValue] ?? 'Regular' };
      note(part, 'text.fontName', 'literal', 'Figma needs a single family name; the CSS font stack resolves to its first family.', text.fontName.family);
      // Line-height tokens are pixel lengths, written as the token's value (the applier binds no variable); a unitless literal is a multiplier.
      const multiplier = lineHeight.kind === 'token' ? Number.NaN : Number(lineHeight.value);
      if (lineHeight.kind === 'token') {
        const token = tokens.graph.tokens[lineHeight.token];
        text.lineHeight = { unit: 'PIXELS', value: round(token.relative ? token.relative.value * ROOT_FONT_SIZE_PX : token.value) };
        note(part, 'text.lineHeight', 'literal', `The ${lineHeight.token} token's pixel value is written as a fixed line height, not bound to its variable.`, lineHeight.token);
      } else if (Number.isFinite(multiplier)) {
        text.lineHeight = { unit: 'PERCENT', value: round(multiplier * 100) };
        note(part, 'text.lineHeight', 'literal', 'Figma binds line height to pixel values only; the CSS unitless multiplier becomes a percent.', String(lineHeight.token ?? lineHeight.value));
      } else {
        const px = lengthPx(lineHeight.computed);
        text.lineHeight = px === undefined ? { unit: 'AUTO' } : { unit: 'PIXELS', value: px };
        if (px !== undefined) note(part, 'text.lineHeight', 'literal', 'CSS line height computes to a literal pixel value.', lineHeight.computed);
      }
      return text;
    };

    // Opacity of any part: a FLOAT variable or a literal. A part measured on
    // its parent's element (a text value inside its input) inherits the
    // parent's layer opacity in Figma, so it does not repeat it.
    const opacityOf = (part) => {
      const opacity = value(part.id, 'opacity');
      const parent = anatomy.parts.find(({ id }) => id === part.parent);
      if (parent && part.pseudo === parent.pseudo && selectorFor(part.selector, variant) === selectorFor(parent.selector, variant)) {
        if (opacity.kind !== 'none' && Number(opacity.value) !== 1) note(part.id, 'opacity', 'derived', `The part shares the ${parent.id} element, whose layer carries this opacity.`, opacity.value ?? opacity.token);
        return undefined;
      }
      if (opacity.kind === 'token') return variable(part.id, 'opacity', opacity.token, 'FLOAT');
      if (opacity.kind === 'literal' && Number(opacity.value) !== 1) {
        note(part.id, 'opacity', 'literal', 'CSS declares a literal opacity.', opacity.value);
        return { value: Number(opacity.value) };
      }
      return undefined;
    };

    const build = (part, parentLayout) => {
      const id = part.id;
      const layout = part.layout ?? {};
      const partRecord = record.parts[id];
      const node = { part: id, type: part.node, name: part.name ?? id };
      if (references.has(id)) node.componentPropertyReferences = references.get(id);
      const modes = partModes(part, variant);
      if (modes.length) node.modes = modes;
      const opacity = opacityOf(part);
      if (opacity) node.opacity = opacity;
      if (part.node === 'TEXT') {
        node.text = textOf(id, id, partRecord.text);
        return node;
      }
      if (part.node === 'INSTANCE') {
        if (glyphName(part, variant)) {
          node.type = 'GLYPH';
          node.glyph = partRecord.glyph;
          node.strokes = paint(id, 'glyph.strokes', value(id, 'color'), []);
          // Glyph components draw Lucide's stroke; an instance that draws another carries its own, in viewBox units.
          if (partRecord.glyphStroke !== undefined && partRecord.glyphStroke !== GLYPH_STROKE) node.strokeWidth = partRecord.glyphStroke;
        } else {
          node.of = instanceOf(part, variant);
          const values = instanceValues(part, variant);
          if (Object.keys(values).length) node.values = values;
          if (part.expose) node.expose = true;
        }
        if (part.bind.includes('size')) {
          const width = number(id, 'width', value(id, 'width'));
          const height = number(id, 'height', value(id, 'height'));
          if (width) node.width = width;
          if (height) node.height = height;
        }
        return node;
      }
      const has = (group) => part.bind.includes(group);
      let borders;
      const direction = typeof layout.direction === 'function' ? layout.direction(variant) : layout.direction;
      node.layout = {
        mode: direction ?? 'NONE',
        ...(direction ? {
          primary: typeof layout.justify === 'function' ? layout.justify(variant) : layout.justify ?? 'MIN',
          counter: layout.align ?? 'MIN',
        } : {}),
        ...(layout.placement ? { positioning: 'ABSOLUTE', placement: layout.placement } : {}),
      };
      // A centred layer sits with its centre on its measured left and top, as translate(-50%, -50%) puts it in CSS.
      if (layout.placement === 'centre') {
        const offset = (longhand) => {
          const measured = value(id, longhand);
          const px = lengthPx(measured.computed ?? measured.value);
          if (px === undefined) throw new Error(`MUXUI_FIGMA_COMPONENTS_PLACEMENT: ${key} ${variant.key} ${id} ${longhand} is ${measured.computed ?? measured.value}, not a length in pixels`);
          return round(px);
        };
        node.layout.at = { x: offset('left'), y: offset('top') };
      }
      const overlays = [];
      node.fills = has('fill') ? paint(id, 'fills', value(id, 'background-color'), overlays) : [];
      if (has('overlay')) {
        const image = value(id, 'background-image');
        // A plain token overlay paints at full opacity; a color-mix one at its percent.
        if (image.kind === 'overlay' && image.paint.kind === 'token') overlays.push({ token: variable(id, 'overlay', image.paint.token, 'COLOR').token, opacity: { value: 1 } });
        else if (image.kind === 'overlay') paint(id, 'overlay', image, overlays);
        else if (!(image.kind === 'literal' && image.value === 'none') && image.kind !== 'none') unbound(id, 'overlay', 'Background image is not a single-colour overlay.', image.value);
      }
      if (has('stroke')) {
        const stroke = strokeOf(id, id);
        if (stroke) Object.assign(node, { strokes: stroke.strokes, strokeWeights: stroke.weights, strokeAlign: stroke.align });
        if (stroke?.border) borders = stroke.weights;
      }
      if (has('radius')) {
        // One radius when all four corners agree; otherwise Figma's per-corner fields.
        const corners = [['topLeft', 'border-top-left-radius'], ['topRight', 'border-top-right-radius'], ['bottomRight', 'border-bottom-right-radius'], ['bottomLeft', 'border-bottom-left-radius']];
        const quiet = corners.map(([, longhand]) => number(id, 'cornerRadius', value(id, longhand), { allowPercent: true, quiet: true }));
        const empty = (radius) => !radius || radius.value === 0;
        if (quiet.every((radius) => JSON.stringify(radius ?? null) === JSON.stringify(quiet[0] ?? null))) {
          const radius = number(id, 'cornerRadius', value(id, 'border-top-left-radius'), { allowPercent: true });
          if (!empty(radius)) node.radius = radius;
        } else {
          node.radii = Object.fromEntries(corners.map(([corner, longhand]) => {
            const radius = number(id, `${corner}Radius`, value(id, longhand), { allowPercent: true });
            return [corner, empty(radius) ? { value: 0 } : radius];
          }));
        }
      }
      // A margin wrapper pads by the element's margins.
      const box = layout.marginAsPadding ? 'margin' : 'padding';
      if ((has(box) || layout.paddingFrom) && direction) {
        const padding = {};
        for (const side of ['top', 'right', 'bottom', 'left']) {
          const field = `padding${side[0].toUpperCase()}${side.slice(1)}`;
          if (layout.ignore?.[field]) {
            note(id, field, 'derived', layout.ignore[field]);
            continue;
          }
          if (layout.paddingFrom && (side === 'left' || side === 'right')) {
            const measuredInset = value(layout.paddingFrom.part, layout.paddingFrom.longhand);
            const inset = number(id, field, measuredInset, { quiet: true });
            if (inset?.token) note(id, field, 'bound');
            else note(id, field, 'literal', `CSS insets the absolutely positioned ${layout.paddingFrom.part} by this literal; Figma pads the auto layout by it instead.`, measuredInset.value);
            // The inset runs from this part's outer edge; Figma lays out inside its stroke.
            if (inset?.value && borders?.[side]) {
              inset.value = round(inset.value - borders[side]);
              note(id, field, 'derived', 'Figma includes the border in layout, so the inset loses the border width.', `-${borders[side]}px`);
            }
            if (inset) padding[side] = inset;
            continue;
          }
          if (layout.centerInMinHeight && (side === 'top' || side === 'bottom')) {
            note(id, field, 'derived', 'CSS derives vertical padding from the bound min height; Figma centres content within that min height instead.');
            continue;
          }
          if (!has(box)) continue;
          const resolvedPadding = number(id, field, value(id, `${box}-${side}`));
          if (resolvedPadding && !('value' in resolvedPadding && resolvedPadding.value === 0)) padding[side] = resolvedPadding;
        }
        if (Object.keys(padding).length) node.padding = padding;
      }
      if (has('gap') && direction) {
        const expressionToken = layout.expressionTokens?.itemSpacing;
        const gap = value(id, direction === 'HORIZONTAL' ? 'column-gap' : 'row-gap');
        if (expressionToken) {
          const source = layout.expressionTokens.from ? value(id, layout.expressionTokens.from) : gap;
          if (!(source.tokens ?? []).includes(expressionToken) && source.token !== expressionToken) {
            throw new Error(`MUXUI_FIGMA_COMPONENTS_EXPRESSION_TOKEN: ${key} ${id} itemSpacing expects ${expressionToken} in ${source.value ?? source.token}`);
          }
          node.gap = variable(id, 'itemSpacing', expressionToken, 'FLOAT');
          note(id, 'itemSpacing', 'derived', `CSS spaces this part with ${source.value ?? source.token}; Figma binds the named token as item spacing.`);
        } else if (!(gap.kind === 'literal' && gap.value === 'normal')) {
          const resolvedGap = number(id, 'itemSpacing', gap);
          if (resolvedGap) node.gap = resolvedGap;
        }
      }
      if (has('size')) {
        // Figma frames are border-box; a content-box CSS size excludes the
        // border and padding, so literal sizes add them back: the border the
        // part measures, and its padding (bound or not, with or without auto
        // layout), a bound padding at its token's default-mode value.
        // A `revert` declaration computes to the browser's value, so the computed sizing decides.
        const sizing = value(id, 'box-sizing');
        const contentBox = (sizing.computed ?? sizing.value) !== 'border-box';
        const measuredLength = (longhand) => {
          const byMode = partRecord.properties[longhand];
          if (!byMode) return undefined;
          const measured = value(id, longhand);
          if (measured.kind === 'token') return { token: measured.token, value: tokenPx(tokens, measured.token) };
          return { value: lengthPx(measured.value) ?? lengthPx(measured.computed) ?? 0 };
        };
        const edges = (axis) => (axis === 'width' ? ['left', 'right'] : ['top', 'bottom']).flatMap((side) => {
          const padding = node.padding?.[side] ? { ...node.padding[side], value: node.padding[side].token ? tokenPx(tokens, node.padding[side].token) : node.padding[side].value } : measuredLength(`padding-${side}`);
          const style = partRecord.properties[`border-${side}-style`] && value(id, `border-${side}-style`);
          const border = borders ? { value: borders[side] ?? 0 } : style && style.value !== 'none' && style.kind !== 'none' ? measuredLength(`border-${side}-width`) : undefined;
          return [padding, border].filter((edge) => edge?.value);
        });
        // A bound edge whose token changes with density: the added pixels hold in Comfortable only.
        const densityBound = (added) => added.filter(({ token }) => token && tokenPx({ graph: tokens.compact }, token) !== tokenPx(tokens, token)).map(({ token }) => token);
        for (const [field, longhand] of [['width', 'width'], ['height', 'height'], ['minWidth', 'min-width'], ['minHeight', 'min-height']]) {
          if (layout.ignore?.[field]) {
            note(id, field, 'derived', layout.ignore[field]);
            continue;
          }
          const measuredSize = value(id, longhand);
          if (measuredSize.kind === 'literal' && measuredSize.value === '100%' && parentLayout) {
            node.layout[field === 'width' ? 'fillWidth' : 'fillHeight'] = true;
            continue;
          }
          // A fluid root has no container in Figma; it gets the anatomy's fixed
          // preview width, never a measured one, which depends on text shaping.
          // A block root with no declared width fills its container too.
          const autoWidth = !parentLayout && layout.previewWidth && (measuredSize.kind === 'none' || (measuredSize.kind === 'literal' && measuredSize.value === 'auto'));
          if (field === 'width' && (autoWidth || (measuredSize.kind === 'literal' && measuredSize.value === '100%'))) {
            if (!layout.previewWidth) throw new Error(`MUXUI_FIGMA_COMPONENTS_FLUID_WIDTH: ${key} ${id} fills its container; declare layout.previewWidth in the anatomy`);
            note(id, field, 'literal', 'CSS fills its container at 100% width; Figma uses the anatomy\'s fixed preview width.', `${layout.previewWidth}px`);
            node.width = { value: layout.previewWidth };
            continue;
          }
          const resolvedSize = number(id, field, measuredSize);
          const addedEdges = contentBox && resolvedSize && (resolvedSize.token || resolvedSize.value) ? edges(/width/iu.test(field) ? 'width' : 'height') : [];
          const added = round(addedEdges.reduce((total, edge) => total + edge.value, 0));
          if (added && resolvedSize.token) {
            note(id, field, 'lossy', `CSS sizes the content box with ${resolvedSize.token}; Figma binds the frame's border-box size to it, so the frame is the border and padding smaller than React's box.`, `-${added}px`);
          } else if (added) {
            const drifting = densityBound(addedEdges);
            if (drifting.length) note(id, field, 'lossy', `CSS sizes the content box; Figma sizes the frame, so the border and padding are added at their Comfortable values, and ${drifting.join(', ')} change with density.`, `+${added}px`);
            else note(id, field, 'derived', 'CSS sizes the content box; Figma sizes the frame, so the border and padding are added.', `+${added}px`);
            resolvedSize.value = round(resolvedSize.value + added);
          }
          if (resolvedSize && !('value' in resolvedSize && resolvedSize.value === 0)) node[field] = resolvedSize;
          // A literal frame size should be the size React renders, or the arithmetic above missed an edge (or an
          // ancestor's transform, a flex or min-size override changed the box): a `mismatch` the CLI's report fails on.
          const rendered = partRecord.rect?.[DEFAULT_MODE]?.[field];
          if ((field === 'width' || field === 'height') && node[field]?.value !== undefined && rendered !== undefined && !has('transform') && Math.abs(node[field].value - rendered) > 1) {
            note(id, field, 'mismatch', `The literal size compiles to ${node[field].value}px, but React renders ${rendered}px (${variant.key}).`, `${node[field].value}px`);
          }
        }
      }
      // A root without auto layout cannot hug its content, so it takes React's rendered size.
      if (!parentLayout && !direction) {
        const rect = record.parts[id]?.rect?.[DEFAULT_MODE];
        for (const field of ['width', 'height']) {
          if (node[field] !== undefined || !rect?.[field]) continue;
          node[field] = { value: round(rect[field]) };
          note(id, field, 'literal', RENDERED_SIZE, `${round(rect[field])}px`);
        }
      }
      if (has('transform')) {
        // A CSS transform paints the part scaled and rotated around its origin
        // without moving layout: Figma draws the scaled size and a node
        // rotation (counter-clockwise, where CSS turns clockwise). Translation
        // stays with layout.
        const computed = (longhand) => {
          const measured = value(id, longhand);
          if (measured.kind === 'none') return 'none';
          if (typeof measured.computed !== 'string') throw new Error(`MUXUI_FIGMA_COMPONENTS_TRANSFORM: ${key} ${variant.key} ${id} declares ${longhand} but the measurement has no computed value`);
          return measured.computed;
        };
        const { scaleX, scaleY, rotation } = transformScaleRotation({ transform: computed('transform'), scale: computed('scale'), rotate: computed('rotate') });
        const origin = computed('transform-origin');
        for (const [field, factor] of [['width', scaleX], ['height', scaleY]]) {
          if (factor === 1) continue;
          const size = partRecord.box[DEFAULT_MODE][field];
          if (node[field]?.token) throw new Error(`MUXUI_FIGMA_COMPONENTS_TRANSFORM: ${key} ${variant.key} ${id} scales a ${field} bound to ${node[field].token}`);
          node[field] = { value: round(size * factor) };
          note(id, field, 'derived', `CSS scales the part by ${factor} around ${origin}; Figma draws the scaled size.`, `${round(size)}px x ${factor}`);
        }
        // Figma reads rotation back from -180 to 180 degrees, so the spec stays in that range.
        const turned = -rotation % 360;
        const figmaRotation = turned > 180 ? turned - 360 : turned <= -180 ? turned + 360 : turned;
        if (figmaRotation) {
          node.rotation = round(figmaRotation);
          note(id, 'rotation', 'derived', `CSS rotates the part ${rotation}deg clockwise around ${origin}; Figma turns the node ${node.rotation}deg counter-clockwise about its top-left corner.`, `${node.rotation}`);
        }
      }
      let rings;
      if (has('shadow')) {
        const effects = shadow(id, value(id, 'box-shadow'));
        rings = ringsFor(id, node, effects);
        if (effects && !rings) node.effects = effects;
      }
      const kids = [];
      overlays.forEach((overlay, index) => {
        kids.push({
          part: `${id}-overlay${index ? `-${index + 1}` : ''}`,
          type: 'FRAME',
          name: 'overlay',
          layout: { mode: 'NONE', positioning: 'ABSOLUTE', placement: 'fill' },
          fills: [{ token: overlay.token }],
          opacity: overlay.opacity,
          ...(node.radius ? { radius: node.radius } : {}),
          ...(node.radii ? { radii: node.radii } : {}),
        });
        note(id, 'overlay', 'derived', overlay.tint
          ? `A tint becomes an overlay layer with the colour bound and its opacity bound to ${overlay.opacity.token}.`
          : overlay.mixed
            ? `color-mix(token ${round(overlay.opacity.value * 100)}%, transparent) becomes an overlay layer at that opacity with the token bound.`
            : 'A single-colour background image becomes an overlay layer with the token bound.');
      });
      for (const child of children(id)) {
        if (!partPresent(child, variant)) continue;
        kids.push(build(child, node.layout));
      }
      if (rings) kids.push(...rings);
      if (kids.length) node.children = kids;
      return node;
    };

    const rowKey = rowOf(variant);
    if (!rowKeys.includes(rowKey)) rowKeys.push(rowKey);
    const recordColumn = columnAxes.reduce((index, axis) => index * axis.values.length + columnValues.get(axis.key).indexOf(variant.axes[axis.key]), 0);
    const column = recordColumn * Math.max(states.length, 1) + (stateIndex.get(variant.state) ?? 0);
    return {
      id: `component:${key}/${variant.key}`,
      key: variant.key,
      name: variant.name,
      grid: [rowKeys.indexOf(rowKey), column],
      node: build(anatomy.parts[0], null),
    };
  });

  const componentProperties = (anatomy.properties ?? []).map((property) => {
    let fallback = property.default;
    if (property.type === 'TEXT' && fallback === undefined) {
      const first = variants.find((variant) => partPresent(anatomy.parts.find(({ id }) => id === property.part), variant));
      fallback = first && byKey.get(first.key).parts[property.part]?.text;
      if (typeof fallback !== 'string') throw new Error(`MUXUI_FIGMA_COMPONENTS_PROPERTY: ${key} ${property.name} has no measured text in ${property.part}`);
    }
    if (property.type === 'SLOT' && fallback) {
      const { instanceOf: of, count, values } = fallback;
      fallback = { instanceOf: of, count, ...(values ? { values: Array.from({ length: count }, (_, index) => values(index)) } : {}) };
    }
    return { name: property.name, type: property.type, ...(fallback === undefined ? {} : { default: fallback }), ...(property.preferred ? { preferred: property.preferred } : {}) };
  });

  const properties = axes.map(({ name, values }) => ({ name, values }));
  if (states.length) properties.splice(statePosition(anatomy, axes), 0, { name: 'State', values: states });
  return {
    set: {
      id: `component-set:${key}`,
      family: key,
      name: anatomy.name,
      ...(resolved.private ? { private: true } : {}),
      properties,
      ...(componentProperties.length ? { componentProperties } : {}),
      variants: compiled,
      preview: (anatomy.preview ?? []).map((previewKey) => {
        const match = compiled.find((variant) => variant.key === previewKey);
        if (!match) throw new Error(`MUXUI_FIGMA_COMPONENTS_PREVIEW: ${key} preview names ${previewKey}, which is not a variant`);
        return match.id;
      }),
    },
    coverage: summarizeCoverage(coverage),
  };
}

// Count every field by status and keep one entry per distinct exception.
function summarizeCoverage(entries) {
  const counts = { bound: 0, literal: 0, derived: 0, lossy: 0, unbound: 0, mismatch: 0 };
  const exceptions = new Map();
  for (const entry of entries) {
    counts[entry.status] += 1;
    if (entry.status === 'bound') continue;
    const key = JSON.stringify([entry.part, entry.field, entry.status, entry.value ?? null, entry.reason]);
    const existing = exceptions.get(key);
    if (existing) existing.count += 1;
    else exceptions.set(key, { part: entry.part, field: entry.field, status: entry.status, ...(entry.value === undefined ? {} : { value: entry.value }), reason: entry.reason, count: 1 });
  }
  const sortKey = (entry) => JSON.stringify([entry.part, entry.field, entry.status, entry.value ?? '', entry.reason]);
  const sorted = [...exceptions.values()].sort((left, right) => (sortKey(left) < sortKey(right) ? -1 : 1));
  return { ...counts, exceptions: sorted };
}

/**
 * The `unifyModes` refusals a library exception pins: its family and set are
 * the refused set's, its field `modeConsistency:<part>.<property>`, and its
 * `generator` the per-mode values as value parity reports them (whatever the
 * variant). A pinned property takes its default mode's value in every mode,
 * or a pinned tie its first candidate, marked `pinned` with the field; the
 * other refusals are returned.
 */
function applyModePins(measurements, refusals, resolvedSets, exceptions) {
  const sets = new Map(resolvedSets.map((resolved) => [resolved.key, resolved]));
  const pinned = new Map();
  const used = new Set();
  // Pins whose named variant has a refusal they pin.
  const witnessed = new Set();
  const unpinned = refusals.filter(({ family: setKey, variant, part, property, candidates }) => {
    const resolved = sets.get(setKey);
    const measurement = measurements.find(({ family }) => family === setKey);
    const byMode = measurement.variants.find(({ key }) => key === variant).parts[part].properties[property];
    const field = `modeConsistency:${part}.${property}`;
    const generator = JSON.stringify(Object.fromEntries(measurement.modes.map((mode) => [mode, pinnedValue(byMode[mode])])));
    const pin = resolved && exceptions.find((exception) => exception.family === resolved.family && exception.set === resolved.name && exception.field === field
      && (exception.library ?? null) === null && JSON.stringify(exception.generator ?? null) === generator);
    if (pin) {
      used.add(pin);
      if (pin.variant === variant) witnessed.add(pin);
      pinned.set(JSON.stringify([setKey, variant, part, property]), { field, candidates });
    }
    return !pin;
  });
  if (!pinned.size) return { measurements, unpinned, used, witnessed };
  return {
    unpinned,
    used,
    witnessed,
    measurements: measurements.map((measurement) => (measurement.error ? measurement : {
      ...measurement,
      variants: measurement.variants.map((variant) => ({
        ...variant,
        parts: Object.fromEntries(Object.entries(variant.parts).map(([part, record]) => [part, {
          ...record,
          properties: Object.fromEntries(Object.entries(record.properties).map(([property, byMode]) => {
            const pin = pinned.get(JSON.stringify([measurement.family, variant.key, part, property]));
            if (!pin) return [property, byMode];
            // A tie no rule decides binds its first candidate, which carries every mode; any other refusal the default mode's value.
            const [first, ...alternatives] = pin.candidates ?? [];
            const modeTokens = first && Object.fromEntries(measurement.modes.map((mode) => [mode, byMode[mode].token]));
            return [property, Object.fromEntries(measurement.modes.map((mode) => [mode, first
              ? { kind: 'token', token: first, modeTokens, alternatives, pinned: pin.field }
              : { ...byMode[DEFAULT_MODE], pinned: pin.field }]))];
          })),
        }])),
      })),
    })),
  };
}

/**
 * Compile the component spec for resolved sets and their measurements, which
 * are keyed by set key in their `family` field. `exported`, the source's
 * token export, saves compiling it again when the caller has it.
 * Throws when a set's measurements are missing, a binding has the wrong type,
 * or a property differs by mode in a way no one variable can carry
 * (`unifyModes`) and no `modeConsistency` library exception pins.
 */
export function compileComponentSpec({ resolvedSets, measurements, source, exported = compileFigmaExport({ source }), exceptions = LIBRARY_EXCEPTIONS, preferred = libraryPreferences(resolvedSets, { exported }) }) {
  const tokens = tokenContext(source, exported);
  const unifiedModes = unifyModes(measurements, { source, exported, preferred });
  const { measurements: unified, unpinned: refusals } = applyModePins(unifiedModes.measurements, unifiedModes.refusals, resolvedSets, exceptions);
  if (refusals.length) {
    const lines = refusals.map(({ family, variant, part, property, modes, reason }) => [
      `${family} ${part} ${property} (${variant}): ${reason}`,
      ...Object.entries(modes).map(([mode, token]) => `  ${mode}: ${token}`),
    ].join('\n'));
    throw new Error(`MUXUI_FIGMA_MODE_INCONSISTENT: ${refusals.length} part properties cannot bind one variable in every mode\n${lines.join('\n')}`);
  }
  const bySet = new Map(unified.map((measurement) => [measurement.family, measurement]));
  const families = [];
  const coverage = {};
  const glyphs = new Map();
  for (const resolved of resolvedSets) {
    const measurement = bySet.get(resolved.key);
    if (!measurement) throw new Error(`MUXUI_FIGMA_COMPONENTS_MEASUREMENT_MISSING: ${resolved.key}`);
    const compiled = compileSet(resolved, measurement, tokens);
    families.push(compiled.set);
    coverage[resolved.key] = compiled.coverage;
    for (const [name, svg] of Object.entries(measurement.glyphs)) {
      if (glyphs.has(name) && glyphs.get(name) !== svg) throw new Error(`MUXUI_FIGMA_COMPONENTS_GLYPH_CONFLICT: ${name} renders differently in two families`);
      glyphs.set(name, svg);
    }
  }
  const body = {
    format: SPEC_FORMAT,
    provenance: {
      tokenExportDigest: tokens.exportDigest,
      tokenSourceDigest: tokens.graph.sourceRevision,
      defaultMode: DEFAULT_MODE,
      families: families.map(({ family }) => family),
    },
    glyphs: [...glyphs].sort(([left], [right]) => (left < right ? -1 : 1)).map(([name, svg]) => ({ id: `glyph:${name}`, name: `Glyph/${name}`, svg })),
    families,
    coverage,
  };
  return { ...body, provenance: { ...body.provenance, specDigest: canonicalDigest(body) } };
}

/**
 * The `modeConsistency` exceptions of the compiled families (`resolvedSets`)
 * whose named variant has no refusal they pin in the four-mode measurements
 * (whether or not they pin one elsewhere): value parity audits only a sample
 * of variants, so the full compile finds these.
 */
export function unusedModePins({ resolvedSets, measurements, source, exported = compileFigmaExport({ source }), exceptions = LIBRARY_EXCEPTIONS, preferred = libraryPreferences(resolvedSets, { exported }) }) {
  const { measurements: unified, refusals } = unifyModes(measurements, { source, exported, preferred });
  const { witnessed } = applyModePins(unified, refusals, resolvedSets, exceptions);
  const families = new Set(resolvedSets.map(({ family }) => family));
  return exceptions.filter((exception) => families.has(exception.family) && exception.field.startsWith('modeConsistency:') && !witnessed.has(exception));
}

/** Literal frame sizes more than 1 px from the size React renders (`mismatch` coverage entries). */
export function sizeMismatches(spec) {
  return Object.entries(spec.coverage).flatMap(([family, { exceptions }]) => exceptions
    .filter(({ status }) => status === 'mismatch')
    .map((exception) => ({ family, ...exception })));
}

/** Painted colours that are not bound to a variable or style and have no documented reason. */
export function bindingCoverageErrors(spec) {
  return Object.entries(spec.coverage).flatMap(([family, { exceptions }]) => exceptions
    .filter(({ status }) => status === 'unbound')
    .map((exception) => ({ family, ...exception })));
}
