/*
 * Figma export: a deterministic projection of the canonical token source into
 * the Figma library's nine variable collections, its text styles and its
 * effect styles. Values change in the token source, never in Figma; the
 * only Figma-led values are the stand-ins in `FIGMA_STAND_INS`.
 */
import { canonicalDigest } from '@muxui/schema';
import { compileScalePresetTheme } from './authoring.mjs';
import { composedChannels, cssName, cssValue } from './core.mjs';
import { TokenContractError, compileTokenGraph } from './index.mjs';

export const FIGMA_EXPORT_FORMAT = 'muxui-figma-library-v1';
export const FIGMA_ROOT_FONT_SIZE_PX = 16;
/** Modes the library's plan allows per collection. */
export const FIGMA_MAX_MODES = 10;
// Conservative Figma name segment: lowercase letters, digits, and hyphens.
// Figma rejects `.` and some punctuation in variable names; `/` creates groups.
export const FIGMA_NAME_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

const TRANSPARENT = '#00000000';
const AXES = Object.freeze(['colorScheme', 'contrast', 'motion', 'density', 'direction']);
const PAINT = Object.freeze(['ALL_FILLS', 'STROKE_COLOR', 'EFFECT_COLOR']);
const VARIABLE_TYPES = Object.freeze({
  color: 'COLOR', dimension: 'FLOAT', number: 'FLOAT', string: 'STRING', duration: 'TIMING', easing: 'EASING', transition: 'STRING',
});
const MOTION_TYPES = new Set(['duration', 'easing', 'transition']);
const FONT_STYLES = Object.freeze({
  100: 'Thin', 200: 'Extra Light', 300: 'Light', 400: 'Regular', 500: 'Medium',
  600: 'Semi Bold', 700: 'Bold', 800: 'Extra Bold', 900: 'Black',
});
// Keyword easings as Figma cubic-bezier curves (CSS Easing Functions, level 1).
const KEYWORD_CURVES = Object.freeze({
  ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1],
});

/**
 * The library's collections in creation order. `axis` names the token mode
 * axis a collection's modes select; Theme and Theme monochrome select Scale
 * presets, and their modes come from `theme.scale`.
 */
const COLLECTIONS = Object.freeze([
  { key: 'primitives', name: 'Primitives', modes: ['Value'] },
  { key: 'theme-monochrome', name: 'Theme monochrome' },
  { key: 'theme', name: 'Theme' },
  { key: 'color', name: 'Colour', axis: 'colorScheme', modes: ['Light', 'Dark'], values: ['light', 'dark'] },
  { key: 'size', name: 'Size', axis: 'density', modes: ['Comfortable', 'Compact'], values: ['comfortable', 'compact'] },
  { key: 'typography', name: 'Typography', modes: ['Value'] },
  { key: 'motion', name: 'Motion', axis: 'motion', modes: ['Full', 'Reduced'], values: ['full', 'reduced'] },
  { key: 'icon-colour', name: 'Icon colour', modes: ['Default', 'Primary', 'Neutral', 'Ghost', 'Danger', 'Danger neutral', 'Danger ghost', 'Inverse'] },
  { key: 'icon-size', name: 'Icon size', modes: ['Default', 'Small', 'Medium and large'] },
]);

/**
 * Figma-led stand-ins: library variables with no token yet (React issue #532),
 * kept here so the export describes the whole library. Rows are
 * `[collection, name, type, scopes, valuesByMode]`. A value is a token ID (an
 * alias to its variable), `[tokenId, percent]` (a composed colour), a hex
 * colour or a number. Replace a row with a token when React gains one.
 */
export const FIGMA_STAND_INS = Object.freeze([
  ['color', 'component/activity/details-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-12', Dark: 'semantic.color.neutral-5' }],
  ['color', 'component/avatar/fallback-background', 'COLOR', PAINT, { Light: ['semantic.typography.text-color', 5], Dark: ['semantic.typography.text-color', 5] }],
  ['color', 'component/button/danger-ghost-background-hover', 'COLOR', PAINT, { Light: ['reference.color.error-60', 10], Dark: ['reference.color.error-60', 10] }],
  ['color', 'component/button/danger-ghost-background-pressed', 'COLOR', PAINT, { Light: ['reference.color.error-60', 5], Dark: ['reference.color.error-60', 5] }],
  ['color', 'component/combobox/field-input-background', 'COLOR', PAINT, { Light: '#00000000', Dark: 'semantic.field.background' }],
  ['color', 'component/combobox/first-option-foreground', 'COLOR', PAINT, { Light: 'semantic.selection.track', Dark: 'semantic.color.neutral-default-20' }],
  ['color', 'component/commandpalette/background', 'COLOR', PAINT, { Light: ['semantic.color.neutral-10', 44], Dark: ['semantic.color.neutral-10', 44] }],
  ['color', 'component/commandpalette/item-background-focus-visible', 'COLOR', PAINT, { Light: ['semantic.color.neutral-20', 50], Dark: ['semantic.color.neutral-20', 50] }],
  ['color', 'component/commandpalette/item-background-hover', 'COLOR', PAINT, { Light: ['semantic.color.neutral-18', 44], Dark: ['semantic.color.neutral-18', 44] }],
  ['color', 'component/commandpalette/item-background-pressed', 'COLOR', PAINT, { Light: ['semantic.color.neutral-22', 56], Dark: ['semantic.color.neutral-22', 56] }],
  ['color', 'component/commandpalette/shortcut-key-background', 'COLOR', PAINT, { Light: ['semantic.color.neutral-20', 56], Dark: ['semantic.color.neutral-20', 56] }],
  ['color', 'component/datepicker/icon-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-default-70', Dark: 'semantic.color.neutral-80' }],
  ['color', 'component/datepicker/label-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-default-70', Dark: 'semantic.color.neutral-default-30' }],
  ['color', 'component/dialog/close-icon-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-default-60', Dark: 'semantic.color.neutral-default-40' }],
  ['color', 'component/dropzone/background-canvas', 'COLOR', PAINT, { Light: 'semantic.color.neutral-10', Dark: 'semantic.field.background' }],
  ['color', 'component/dropzone/background-drop-target-background', 'COLOR', PAINT, { Light: 'component.dropzone.drop-target-background', Dark: 'semantic.field.background' }],
  ['color', 'component/headernav/background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-100', Dark: 'semantic.color.neutral-14' }],
  ['color', 'component/headernav/inverse-background-hover', 'COLOR', PAINT, { Light: ['semantic.color.neutral-default-10', 4], Dark: ['semantic.color.neutral-default-10', 4] }],
  ['color', 'component/headernav/nav-button-background-neutral-94', 'COLOR', PAINT, { Light: 'semantic.color.neutral-94', Dark: 'semantic.color.neutral-22' }],
  ['color', 'component/headernav/second-link-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-20', Dark: 'semantic.color.neutral-100' }],
  ['color', 'component/library/content-foreground', 'COLOR', PAINT, { Light: 'semantic.content.on-solid', Dark: 'semantic.color.neutral-default-100' }],
  ['color', 'component/lightbox/close-icon-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-60', Dark: 'semantic.color.neutral-default-40' }],
  ['color', 'component/listbox/item-1-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-5', Dark: 'semantic.content.default' }],
  ['color', 'component/message/toolbar-button-background-hover', 'COLOR', PAINT, { Light: ['semantic.surface.contrast', 10], Dark: ['semantic.surface.strong', 8] }],
  ['color', 'component/message/toolbar-button-background-pressed', 'COLOR', PAINT, { Light: ['semantic.surface.contrast', 5], Dark: ['semantic.surface.strong', 8] }],
  ['color', 'component/meter/label-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-default-80', Dark: 'semantic.color.neutral-default-28' }],
  ['color', 'component/meter/track-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-default-24', Dark: 'semantic.color.neutral-default-84' }],
  ['color', 'component/radiogroup/motion-dot-background', 'COLOR', PAINT, { Light: 'semantic.selection.indicator', Dark: 'semantic.action.selection-indicator' }],
  ['color', 'component/shared/neutral-100-4', 'COLOR', PAINT, { Light: ['semantic.color.neutral-100', 4], Dark: ['semantic.color.neutral-100', 4] }],
  ['color', 'component/shared/neutral-100-5', 'COLOR', PAINT, { Light: ['semantic.color.neutral-100', 5], Dark: ['semantic.color.neutral-100', 5] }],
  ['color', 'component/sidebar/background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-10', Dark: 'semantic.color.neutral-14' }],
  ['color', 'component/sidebar/feature-card-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-12', Dark: 'semantic.color.neutral-16' }],
  ['color', 'component/sidebar/feature-card-border', 'COLOR', PAINT, { Light: 'semantic.color.neutral-20', Dark: 'semantic.color.neutral-22' }],
  ['color', 'component/sidebar/nav-icon-foreground-neutral-90', 'COLOR', PAINT, { Light: 'semantic.color.neutral-90', Dark: 'semantic.color.neutral-100' }],
  ['color', 'component/sidebar/search-input-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-10', Dark: 'semantic.color.neutral-16' }],
  ['color', 'component/slider/thumb-border', 'COLOR', PAINT, { Light: '#00000000', Dark: 'semantic.color.neutral-default-70' }],
  ['color', 'component/slider/track', 'COLOR', PAINT, { Light: 'semantic.surface.track', Dark: 'semantic.color.neutral-default-88' }],
  ['color', 'component/tabs/background-hover', 'COLOR', PAINT, { Light: ['component.tabs.selected-foreground', 4], Dark: ['component.tabs.selected-foreground', 4] }],
  ['color', 'component/taggroup/opacity/dot/default', 'FLOAT', ['OPACITY'], { Light: 10, Dark: 16 }],
  ['color', 'component/taggroup/opacity/dot/hovered', 'FLOAT', ['OPACITY'], { Light: 16, Dark: 22 }],
  ['color', 'component/taggroup/opacity/dot/pressed', 'FLOAT', ['OPACITY'], { Light: 22, Dark: 28 }],
  ['color', 'component/taggroup/opacity/outline/default', 'FLOAT', ['OPACITY'], { Light: 8, Dark: 14 }],
  ['color', 'component/taggroup/opacity/outline/edge', 'FLOAT', ['OPACITY'], { Light: 32, Dark: 40 }],
  ['color', 'component/taggroup/opacity/outline/hovered', 'FLOAT', ['OPACITY'], { Light: 14, Dark: 20 }],
  ['color', 'component/taggroup/opacity/outline/pressed', 'FLOAT', ['OPACITY'], { Light: 20, Dark: 26 }],
  ['color', 'component/taggroup/opacity/soft/default', 'FLOAT', ['OPACITY'], { Light: 12, Dark: 20 }],
  ['color', 'component/taggroup/opacity/soft/hovered', 'FLOAT', ['OPACITY'], { Light: 18, Dark: 26 }],
  ['color', 'component/taggroup/opacity/soft/pressed', 'FLOAT', ['OPACITY'], { Light: 24, Dark: 32 }],
  ['color', 'component/taggroup/opacity/strong/default', 'FLOAT', ['OPACITY'], { Light: 24, Dark: 34 }],
  ['color', 'component/taggroup/opacity/strong/hovered', 'FLOAT', ['OPACITY'], { Light: 30, Dark: 40 }],
  ['color', 'component/taggroup/opacity/strong/pressed', 'FLOAT', ['OPACITY'], { Light: 36, Dark: 45 }],
  ['color', 'component/text/foreground', 'COLOR', PAINT, { Light: 'semantic.content.muted', Dark: 'semantic.color.neutral-default-60' }],
  ['color', 'component/texteditor/button-background-selected', 'COLOR', PAINT, { Light: 'reference.color.neutral-94', Dark: 'reference.color.neutral-88' }],
  ['color', 'component/texteditor/button-foreground-bubble-selected', 'COLOR', PAINT, { Light: 'semantic.border.emphasis', Dark: 'reference.color.neutral-14' }],
  ['color', 'component/texteditor/button-foreground-selected', 'COLOR', PAINT, { Light: 'reference.color.neutral-10', Dark: 'reference.color.neutral-14' }],
  ['color', 'component/texteditor/color-popup-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-100', Dark: 'semantic.color.neutral-14' }],
  ['color', 'component/texteditor/first-paragraph-foreground', 'COLOR', PAINT, { Light: 'semantic.color.neutral-90', Dark: 'semantic.color.neutral-94' }],
  ['color', 'component/texteditor/selection-actions-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-10', Dark: 'semantic.color.neutral-18' }],
  ['color', 'component/texteditor/selection-actions-border', 'COLOR', PAINT, { Light: 'semantic.color.neutral-22', Dark: 'semantic.color.neutral-26' }],
  ['color', 'component/texteditor/separator-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-30', Dark: 'semantic.color.neutral-22' }],
  ['color', 'component/texteditor/textbox-background-field-background', 'COLOR', PAINT, { Light: 'semantic.field.background', Dark: 'semantic.color.neutral-14' }],
  ['color', 'component/texteditor/textbox-background-neutral-18', 'COLOR', PAINT, { Light: 'semantic.color.neutral-18', Dark: 'semantic.color.neutral-12' }],
  ['color', 'component/texteditor/textbox-shadow-border', 'COLOR', PAINT, { Light: 'semantic.field.border', Dark: 'semantic.color.neutral-22' }],
  ['color', 'component/texteditor/toolbar-border', 'COLOR', PAINT, { Light: 'semantic.color.neutral-90', Dark: 'semantic.color.neutral-22' }],
  ['color', 'component/themepicker/swatch-background-preset-amber-grove-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-amber-grove-brand', Dark: '#ae8c64' }],
  ['color', 'component/themepicker/swatch-background-preset-antique-color', 'COLOR', PAINT, { Light: 'reference.color.preset-antique-color', Dark: '#cfae80' }],
  ['color', 'component/themepicker/swatch-background-preset-blueprint-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-blueprint-brand', Dark: '#6e94bf' }],
  ['color', 'component/themepicker/swatch-background-preset-fern-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-fern-brand', Dark: '#799a7d' }],
  ['color', 'component/themepicker/swatch-background-preset-forest-color', 'COLOR', PAINT, { Light: 'reference.color.preset-forest-color', Dark: '#90c080' }],
  ['color', 'component/themepicker/swatch-background-preset-harbour-brand', 'COLOR', PAINT, { Light: 'component.taggroup.bluegreen-selected-background', Dark: '#648f9b' }],
  ['color', 'component/themepicker/swatch-background-preset-lagoon-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-lagoon-brand', Dark: '#689b9b' }],
  ['color', 'component/themepicker/swatch-background-preset-mauve-color', 'COLOR', PAINT, { Light: 'reference.color.preset-mauve-color', Dark: '#daa5b2' }],
  ['color', 'component/themepicker/swatch-background-preset-mountain-meadow-color', 'COLOR', PAINT, { Light: 'reference.color.preset-mountain-meadow-color', Dark: '#86c0ac' }],
  ['color', 'component/themepicker/swatch-background-preset-rosewater-color', 'COLOR', PAINT, { Light: 'reference.color.preset-rosewater-color', Dark: '#ff93a0' }],
  ['color', 'component/themepicker/swatch-background-preset-sienna-color', 'COLOR', PAINT, { Light: 'reference.color.preset-sienna-color', Dark: '#e6a283' }],
  ['color', 'component/themepicker/swatch-background-preset-teal-color', 'COLOR', PAINT, { Light: 'reference.color.preset-teal-color', Dark: '#8cbbca' }],
  ['color', 'component/themepicker/swatch-background-preset-terracotta-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-terracotta-brand', Dark: '#c28177' }],
  ['color', 'component/themepicker/swatch-background-preset-violet-dusk-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-violet-dusk-brand', Dark: '#948bc3' }],
  ['color', 'component/themepicker/swatch-background-preset-wildflower-brand', 'COLOR', PAINT, { Light: 'reference.color.preset-wildflower-brand', Dark: '#b97f98' }],
  ['color', 'component/togglebuttongroup/border-neutral-22-neutral-28', 'COLOR', PAINT, { Light: 'semantic.color.neutral-22', Dark: 'semantic.color.neutral-28' }],
  ['color', 'component/togglebuttongroup/border-neutral-22-neutral-90', 'COLOR', PAINT, { Light: 'semantic.color.neutral-22', Dark: 'semantic.color.neutral-90' }],
  ['color', 'component/virtualizer/item-background', 'COLOR', PAINT, { Light: 'semantic.color.neutral-14', Dark: 'semantic.color.neutral-default-94' }],
  ['size', 'component/disclosure/trigger-inset-inline', 'FLOAT', ['GAP'], { Comfortable: 17.5, Compact: 8.75 }],
  ['icon-colour', 'icon/color', 'COLOR', ['ALL_FILLS', 'STROKE_COLOR'], { Default: 'semantic.content.default', Primary: 'component.button.foreground', Neutral: 'semantic.content.strong', Ghost: 'semantic.content.default', Danger: 'semantic.color.error-60-fg', 'Danger neutral': 'component.button.danger-neutral-foreground', 'Danger ghost': 'component.button.danger-ghost-foreground', Inverse: 'semantic.content.on-solid' }],
  ['icon-size', 'icon/size', 'FLOAT', ['WIDTH_HEIGHT'], { Default: 24, Small: 16, 'Medium and large': 'component.button.icon-size' }],
  ['icon-size', 'icon/stroke-width', 'FLOAT', ['STROKE_FLOAT'], { Default: 2, Small: 1.333333, 'Medium and large': 1.666667 }],
]);

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function fail(code, message, details) {
  throw new TokenContractError(code, message, details);
}

function round(value, places = 6) {
  return Number(value.toFixed(places));
}

/** Convert `#rrggbb[aa]` to Figma RGBA channels in 0..1. Source colors are already sRGB. */
export function hexToFigmaColor(hex) {
  const channel = (index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255;
  return { r: round(channel(1)), g: round(channel(3)), b: round(channel(5)), a: hex.length === 9 ? round(channel(7)) : 1 };
}

function opaque(hex) {
  return hex.length === 7 || hex.endsWith('ff');
}

function pxLength(length) {
  return length.unit === 'rem' ? round(length.value * FIGMA_ROOT_FONT_SIZE_PX) : length.value;
}

function dimensionPx(token) {
  return token.relative ? round(token.relative.value * FIGMA_ROOT_FONT_SIZE_PX) : round(token.value);
}

/** Deterministic Figma variable name: drop the layer, keep `component/`, and group by `/`. */
export function figmaVariableName(tokenId) {
  const [layer, ...rest] = tokenId.split('.');
  return (layer === 'component' ? ['component', ...rest] : rest).join('/');
}

function effectStyleName(tokenId) {
  const [layer, ...rest] = tokenId.split('.');
  return (layer === 'semantic' ? rest : [layer, ...rest]).join('/');
}

function assertFigmaName(name, subject) {
  if (!name.split('/').every((segment) => FIGMA_NAME_SEGMENT.test(segment))) {
    fail('MUXUI_FIGMA_NAME_INVALID', `${subject} maps to an invalid Figma name ${name}`, { subject, name });
  }
}

function firstFontFamily(stack) {
  const [first] = stack.split(',');
  return first.trim().replace(/^["']|["']$/gu, '');
}

function letterSpacing(value) {
  if (value === 'normal') return { unit: 'PERCENT', value: 0 };
  const match = /^(-?\d+(?:\.\d+)?)(em|px)$/u.exec(value);
  if (!match) return null;
  return match[2] === 'em' ? { unit: 'PERCENT', value: round(Number(match[1]) * 100) } : { unit: 'PIXELS', value: Number(match[1]) };
}

function figmaEasing(easing, tokenId) {
  if (easing.kind === 'keyword' && easing.value === 'linear') {
    return { type: 'LINEAR', easingFunctionCubicBezier: { x1: 0, y1: 0, x2: 1, y2: 1 } };
  }
  const curve = easing.kind === 'cubic-bezier' ? [easing.x1, easing.y1, easing.x2, easing.y2] : KEYWORD_CURVES[easing.value];
  if (!curve) fail('MUXUI_FIGMA_EASING_UNSUPPORTED', `${tokenId} has an easing Figma cannot express`, { tokenId });
  const [x1, y1, x2, y2] = curve;
  return { type: 'CUSTOM_CUBIC_BEZIER', easingFunctionCubicBezier: { x1, y1, x2, y2 } };
}

function figmaEffects(effect) {
  return effect.layers.map((layer) => ({
    type: layer.inset ? 'INNER_SHADOW' : 'DROP_SHADOW',
    color: (() => {
      const color = hexToFigmaColor(layer.color.value);
      return layer.color.alpha === undefined ? color : { ...color, a: round(layer.color.alpha) };
    })(),
    offset: { x: pxLength(layer.offsetX), y: pxLength(layer.offsetY) },
    radius: pxLength(layer.blur),
    spread: pxLength(layer.spread),
    visible: true,
    blendMode: 'NORMAL',
    ...(layer.inset ? {} : { showShadowBehindNode: false }),
  }));
}

// Placement rules from the 6 December overhaul: themeable ramp steps in Theme,
// every other reference token in Primitives, then colour, motion, typography
// and size by type and name.
function collectionFor(token, name, themed) {
  if (token.type === 'color') return token.layer !== 'reference' ? 'color' : themed.has(token.id) ? 'theme' : 'primitives';
  if (token.layer === 'reference') return 'primitives';
  if (MOTION_TYPES.has(token.type)) return 'motion';
  if (name.startsWith('typography/')) return 'typography';
  if (token.type === 'dimension') return 'size';
  return 'primitives';
}

function variableScopes(token) {
  if (token.type === 'duration' || token.type === 'easing') return ['ALL_SCOPES'];
  if (token.layer === 'reference' || token.type === 'string' || token.type === 'transition') return [];
  if (token.type === 'color') return [...PAINT];
  if (token.type === 'dimension') {
    if (/radius/u.test(token.id)) return ['CORNER_RADIUS'];
    if (/line-height$/u.test(token.id)) return ['LINE_HEIGHT'];
    if (/font-size|\.typography\..*size$/u.test(token.id)) return ['FONT_SIZE'];
    return ['WIDTH_HEIGHT', 'GAP'];
  }
  if (token.type === 'number' && /weight/u.test(token.id)) return ['FONT_WEIGHT'];
  return [];
}

/**
 * Compile the canonical token source into the Figma library document: the
 * nine collections with their modes, every variable (token-backed, derived per
 * Scale preset, effect layer parts, and the Figma-led stand-ins), text
 * styles, effect styles, and a report of what Figma cannot hold exactly.
 *
 * A mode value is `{ raw }`, `{ alias: '<collection key>:<name>' }`, or a
 * composed colour `{ alias, opacity }` with opacity in percent; a composed
 * colour's alias resolves to an opaque colour through plain aliases only.
 */
export function compileFigmaExport({ source }) {
  const baseGraph = compileTokenGraph(source);
  const defaults = source.theme.defaultModes;
  const tokenIds = Object.keys(baseGraph.tokens).sort(compareText);
  const graphs = new Map();
  const graph = (modes = {}) => {
    const selected = { ...defaults, ...modes };
    const key = AXES.map((axis) => selected[axis]).join('|');
    if (!graphs.has(key)) graphs.set(key, compileTokenGraph(source, { modes: selected }));
    return graphs.get(key);
  };

  const lossy = [];
  const noted = new Set();
  const note = (subject, code, detail) => {
    if (noted.has(`${subject}|${code}`)) return;
    noted.add(`${subject}|${code}`);
    lossy.push({ subject, code, detail });
  };

  // Scale presets: Theme has Base, the standard presets and Monochrome; Theme
  // monochrome has the monochrome presets. Each is compiled per scheme at
  // standard contrast, exactly as React's preset stylesheets are.
  const { standardPresets, monochromePresets } = source.theme.scale;
  const schemes = ['light', 'dark'];
  const presetContexts = [];
  const themed = new Set();
  for (const [collection, presets] of [['standard', standardPresets], ['monochrome', monochromePresets]]) {
    for (const preset of presets) {
      for (const colorScheme of schemes) {
        const compiled = compileScalePresetTheme({ source, collection, presetId: preset.id, modes: { colorScheme, contrast: 'standard' } });
        presetContexts.push({ collection, name: preset.name, colorScheme, tokens: compiled.compiled.tokens });
        for (const id of Object.keys(compiled.generated.assignmentsByMode[colorScheme])) {
          if (baseGraph.tokens[id].type === 'color') {
            if (baseGraph.tokens[id].layer === 'reference') themed.add(id);
          } else if (compiled.compiled.tokens[id].value !== graph({ colorScheme }).tokens[id].value) {
            note(id, 'preset-value-not-exported', `Scale presets change this ${baseGraph.tokens[id].type}; the library has no preset axis for it, so the Base value is exported.`);
          }
        }
      }
    }
  }
  const baseContext = (colorScheme) => ({ collection: 'base', name: 'Base', colorScheme, tokens: graph({ colorScheme }).tokens });
  const contextsFor = (colorScheme) => [baseContext(colorScheme), ...presetContexts.filter((context) => context.colorScheme === colorScheme)];
  const dependency = (colorScheme, id) => graph({ colorScheme }).dependencies[id]?.[0];

  const collections = COLLECTIONS.map(({ key, name, modes }) => ({
    key,
    name,
    modes: key === 'theme' ? ['Base', ...standardPresets.map((preset) => preset.name), 'Monochrome']
      : key === 'theme-monochrome' ? monochromePresets.map((preset) => preset.name) : [...modes],
  }));
  for (const { name, modes } of collections) {
    if (modes.length > FIGMA_MAX_MODES) fail('MUXUI_FIGMA_MODE_LIMIT', `${name} needs ${modes.length} modes; Figma allows ${FIGMA_MAX_MODES}`, { collection: name });
  }
  const collectionByKey = new Map(collections.map((collection) => [collection.key, collection]));

  // Every variable is keyed `<collection key>:<name>`. Token variables get
  // their keys first so values can alias any of them.
  const variables = new Map();
  const keyOf = new Map();
  const addVariable = (variable) => {
    assertFigmaName(variable.name, variable.tokenId ?? variable.name);
    const key = `${variable.collection}:${variable.name}`;
    if (variables.has(key)) fail('MUXUI_FIGMA_NAME_COLLISION', `${key} is defined twice`, { key });
    variables.set(key, { ...variable, key });
    return key;
  };
  // `extra` carries scopes and description for transition parts, which are not source tokens.
  const tokenVariable = (id, name, collection, type, extra) => {
    const key = addVariable({
      collection, name, type, tokenId: id, hidden: false, codeSyntax: { WEB: `var(${cssName(id)})` }, values: {},
      ...(extra ?? { scopes: variableScopes(baseGraph.tokens[id]), description: `${source.tokens[id].meaning}\n\nMux token: ${id}` }),
    });
    keyOf.set(id, key);
    return key;
  };
  const effectIds = [];
  for (const id of tokenIds) {
    const token = baseGraph.tokens[id];
    if (token.type === 'effect') { effectIds.push(id); continue; }
    const name = figmaVariableName(id);
    const collection = collectionFor(token, name, themed);
    tokenVariable(id, name, collection, VARIABLE_TYPES[token.type]);
    if (collection === 'theme') {
      addVariable({
        collection: 'theme-monochrome', name, type: 'COLOR', tokenId: null, hidden: true, scopes: [],
        codeSyntax: { WEB: `var(${cssName(id)})` }, description: `Monochrome preset values for theme:${name} (read through Theme mode Monochrome).`, values: {},
      });
    }
    // A transition also exports the parts CSS declares for it: duration and
    // easing, plus the spring's bounce and visual duration when it has one.
    if (token.type === 'transition') {
      const parts = token.value.spring
        ? [['duration', 'TIMING'], ['easing', 'STRING'], ['spring-bounce', 'FLOAT'], ['spring-visual-duration', 'TIMING']]
        : [['duration', 'TIMING'], ['easing', 'EASING']];
      for (const [part, type] of parts) {
        const projection = `${id}-${part}`;
        tokenVariable(projection, `${name}-${part}`, collection, type, {
          scopes: type === 'TIMING' || type === 'EASING' ? ['ALL_SCOPES'] : [],
          codeSyntax: { WEB: `var(${cssName(projection)})` },
          description: `${source.tokens[id].meaning}\n\nMux token: ${id}\nProjection: ${projection}`,
        });
      }
    }
  }

  // Tokens whose modes the library cannot select (contrast, direction, and
  // any axis outside the variable's collection) export the default value.
  // Each axis is checked with the others at their defaults.
  const signature = (token) => JSON.stringify([token.value, token.relative ?? null, token.mix ?? null, token.effect ?? null]);
  for (const id of tokenIds) {
    const token = baseGraph.tokens[id];
    const collection = token.type === 'effect' ? null : variables.get(keyOf.get(id)).collection;
    const selectable = COLLECTIONS.find(({ key }) => key === collection)?.axis;
    const differing = AXES.filter((axis) => axis !== selectable
      && source.theme.modeAxes[axis].some((value) => signature(graph({ [axis]: value }).tokens[id]) !== signature(token)));
    if (differing.length) note(id, 'axis-not-exported', `The value differs on ${differing.join(', ')}, which its ${collection ? 'collection' : 'style'} does not select; the default-mode value is exported.`);
  }

  const responsiveGraph = compileTokenGraph(source, { responsive: true });
  const raw = (token, id = token.id) => {
    if (token.type === 'color') return { raw: hexToFigmaColor(token.value) };
    if (token.type === 'dimension') {
      if (token.fluid !== undefined) note(id, 'fluid-value-fallback', 'The responsive fluid recipe has no static default; its static fallback value is exported.');
      else if (responsiveGraph.tokens[id]?.fluid !== undefined) note(id, 'fluid-static-default', 'The responsive fluid recipe is exported as its static default size.');
      return { raw: dimensionPx(token) };
    }
    if (token.type === 'duration') return { raw: round(token.value / 1000) };
    if (token.type === 'easing') return { raw: figmaEasing(token.value, id) };
    if (token.type === 'transition') return { raw: cssValue(token) };
    if (token.type === 'string' && /-font(?:-family)?$/u.test(id)) return { raw: firstFontFamily(token.value) };
    if (token.source === 'formula') note(id, 'formula-resolved', 'Figma cannot express formulas; the computed value is exported.');
    return { raw: token.value };
  };
  // One mode of a non-colour variable: an alias to the source alias's variable, or the literal.
  const plainForm = (selected, id) => {
    const token = selected.tokens[id];
    const target = token.source === 'alias' ? keyOf.get(selected.dependencies[id][0]) : undefined;
    return target ? { alias: target } : raw(token);
  };

  // Theme ramp steps: Base aliases the Primitives palette step with the same
  // colour, presets hold their generated colours, Monochrome reads Theme monochrome.
  const primitiveByHex = new Map();
  for (const id of tokenIds) {
    const token = baseGraph.tokens[id];
    if (token.type === 'color' && token.layer === 'reference' && !themed.has(id) && opaque(token.value)) {
      const hex = token.value.slice(0, 7);
      primitiveByHex.set(hex, [...(primitiveByHex.get(hex) ?? []), id]);
    }
  }
  const step = (id) => /-(\d+)$/u.exec(id)?.[1];
  for (const id of [...themed].sort(compareText)) {
    const variable = variables.get(keyOf.get(id));
    const hex = baseGraph.tokens[id].value;
    const matches = primitiveByHex.get(hex.slice(0, 7)) ?? [];
    const match = opaque(hex) && (matches.find((candidate) => step(candidate) === step(id)) ?? matches[0]);
    variable.values.Base = match ? { alias: keyOf.get(match) } : raw(baseGraph.tokens[id]);
    if (graph({ colorScheme: 'dark' }).tokens[id].value !== graph({ colorScheme: 'light' }).tokens[id].value) {
      note(id, 'theme-scheme-differs', 'Base sets this step differently per scheme; Theme has no scheme axis, so the light value is exported.');
    }
    const mono = variables.get(`theme-monochrome:${variable.name}`);
    for (const context of presetContexts) {
      const value = context.tokens[id].value;
      const other = presetContexts.find((candidate) => candidate.collection === context.collection && candidate.name === context.name && candidate.colorScheme !== context.colorScheme).tokens[id].value;
      if (value !== other) note(id, 'theme-scheme-differs', `${context.name} sets this step differently per scheme; Theme has no scheme axis, so the light value is exported.`);
      if (context.colorScheme !== 'light') continue;
      if (context.collection === 'standard') variable.values[context.name] = raw(context.tokens[id]);
      else mono.values[context.name] = raw(context.tokens[id]);
    }
    variable.values.Monochrome = { alias: mono.key };
  }

  // Colour variables. Per scheme, a token keeps its Base recipe when that
  // recipe gives its colour under every preset: an alias, a composed colour
  // over a plain opaque variable, or one literal. Otherwise it reads a hidden
  // `derived/*` Theme variable holding its value per preset.
  const colourForms = new Map();
  const plainOpaque = (key) => {
    const variable = variables.get(key);
    if (variable.collection === 'color') colourFormsOf(variable.tokenId);
    return Object.values(variable.values).every((value) => (value.alias === undefined
      ? value.raw.a === 1
      : value.opacity === undefined && plainOpaque(value.alias)));
  };
  // The Theme or Primitives variable a colour reaches through plain aliases in one context.
  const root = (context, id, collection) => {
    let current = id;
    for (;;) {
      const variable = variables.get(keyOf.get(current));
      if (variable.collection === 'theme') return `${collection}:${variable.name}`;
      if (variable.collection === 'primitives') return variable.key;
      const token = context.tokens[current];
      if (token.source === 'alias') current = dependency(context.colorScheme, current);
      else if (token.mix?.weight === 1) current = token.mix.token;
      else return undefined;
    }
  };
  // Follow aliases and translucent mixes (weights multiply) to an opaque colour.
  const tint = (context, id) => {
    let current = id;
    let weight = 1;
    for (;;) {
      const token = context.tokens[current];
      if (token.source === 'alias') current = dependency(context.colorScheme, current);
      else if (token.mix?.color === TRANSPARENT) { weight *= token.mix.weight; current = token.mix.token; }
      else if (token.mix?.weight === 1) current = token.mix.token;
      else return opaque(token.value) ? { id: current, weight } : undefined;
    }
  };
  // A mixed colour keeps its unrounded channels, as CSS composes it; Figma stores floats.
  const composedRaw = (context, id) => {
    const [red, green, blue, alpha] = composedChannels(context.tokens, id);
    return { raw: { r: round(red / 255), g: round(green / 255), b: round(blue / 255), a: round(alpha) } };
  };
  const themeForm = (context, id, collection) => {
    const token = context.tokens[id];
    if (token.mix?.color === TRANSPARENT) {
      const base = tint(context, id);
      const target = base && root(context, base.id, collection);
      if (target) return { alias: target, opacity: round(base.weight * 100) };
    } else if (token.source === 'alias' || token.mix?.weight === 1) {
      const target = root(context, id, collection);
      if (target) return { alias: target };
    }
    return token.mix ? composedRaw(context, id) : raw(token, id);
  };
  // Tokens with the same value under every preset share one derived variable.
  // It is created under the first member visited; `nameDerivedVariables`
  // renames it after the member whose name sorts first once all are known.
  const derivedByValues = new Map();
  const derivedName = (id, colorScheme) => `derived/${colorScheme === 'dark' ? 'dark-' : ''}${figmaVariableName(id).replaceAll('/', '-')}`;
  const derivedDescriptions = (name, id, colorScheme) => ({
    mono: `Monochrome preset values for theme:${name}.`,
    theme: `${colorScheme === 'dark' ? 'Dark' : 'Light'} ${id} per Scale preset, for Colour variables whose recipe differs by preset.`,
  });
  const derived = (id, colorScheme) => {
    const name = derivedName(id, colorScheme);
    const values = {};
    const monoValues = {};
    for (const context of contextsFor(colorScheme)) {
      if (context.collection === 'monochrome') monoValues[context.name] = themeForm(context, id, 'theme-monochrome');
      else values[context.name] = themeForm(context, id, 'theme');
    }
    const shared = JSON.stringify([values, monoValues]);
    if (derivedByValues.has(shared)) {
      const group = derivedByValues.get(shared);
      group.members.push([name, id, colorScheme]);
      return group.key;
    }
    const descriptions = derivedDescriptions(name, id, colorScheme);
    const monoKey = addVariable({
      collection: 'theme-monochrome', name, type: 'COLOR', tokenId: null, hidden: true, scopes: [], codeSyntax: {},
      description: descriptions.mono, values: monoValues,
    });
    const key = addVariable({
      collection: 'theme', name, type: 'COLOR', tokenId: null, hidden: true, scopes: [], codeSyntax: {},
      description: descriptions.theme, values: { ...values, Monochrome: { alias: monoKey } },
    });
    derivedByValues.set(shared, { key, monoKey, members: [[name, id, colorScheme]] });
    return key;
  };
  // Rename each shared derived pair after its first member by name and point
  // every alias at the new keys, so a name never depends on visiting order.
  const nameDerivedVariables = () => {
    const renamed = new Map();
    for (const { key, monoKey, members } of derivedByValues.values()) {
      const [name, id, colorScheme] = members.sort(([left], [right]) => compareText(left, right))[0];
      if (`theme:${name}` === key) continue;
      const descriptions = derivedDescriptions(name, id, colorScheme);
      for (const [oldKey, description] of [[key, descriptions.theme], [monoKey, descriptions.mono]]) {
        const variable = variables.get(oldKey);
        variables.delete(oldKey);
        renamed.set(oldKey, addVariable({ ...variable, name, description }));
      }
    }
    for (const variable of variables.values()) {
      for (const value of Object.values(variable.values)) {
        if (renamed.has(value.alias)) value.alias = renamed.get(value.alias);
      }
    }
  };
  const sameHex = (left, right) => left === right || (left.length === 7 ? `${left}ff` : left) === (right.length === 7 ? `${right}ff` : right);
  const colourForm = (id, colorScheme) => {
    const contexts = contextsFor(colorScheme);
    const base = contexts[0].tokens[id];
    const target = base.source === 'alias' ? dependency(colorScheme, id) : base.mix?.weight === 1 ? base.mix.token : undefined;
    if (target && contexts.every(({ tokens }) => sameHex(tokens[id].value, tokens[target].value))) {
      if (variables.get(keyOf.get(target)).collection === 'color') colourFormsOf(target);
      return { alias: keyOf.get(target) };
    }
    const { mix } = base;
    if (mix?.color === TRANSPARENT && contexts.every(({ tokens }) => JSON.stringify(tokens[id].mix) === JSON.stringify(mix))
      && plainOpaque(keyOf.get(mix.token))) {
      return { alias: keyOf.get(mix.token), opacity: round(mix.weight * 100) };
    }
    if (!target && !mix && contexts.every(({ tokens }) => tokens[id].value === base.value)) return raw(base, id);
    return { alias: derived(id, colorScheme) };
  };
  function colourFormsOf(id) {
    if (!colourForms.has(id)) {
      colourForms.set(id, null);
      const variable = variables.get(keyOf.get(id));
      variable.values = { Light: colourForm(id, 'light'), Dark: colourForm(id, 'dark') };
      colourForms.set(id, variable.values);
    }
    return colourForms.get(id);
  }

  for (const id of tokenIds) {
    const token = baseGraph.tokens[id];
    if (token.type === 'effect') continue;
    const variable = variables.get(keyOf.get(id));
    const spec = COLLECTIONS.find(({ key }) => key === variable.collection);
    if (variable.collection === 'color') colourFormsOf(id);
    else if (variable.collection === 'theme') continue;
    else if (spec.axis) {
      spec.modes.forEach((mode, index) => {
        const selected = graph({ [spec.axis]: spec.values[index] });
        variable.values[mode] = plainForm(selected, id);
        if (token.type !== 'transition') return;
        const compiled = selected.tokens[id];
        const [durationId, secondId] = selected.dependencies[id] ?? [];
        const part = (name) => variables.get(keyOf.get(`${id}-${name}`)).values;
        const alias = (dependencyId, fallback) => (keyOf.has(dependencyId) ? { alias: keyOf.get(dependencyId) } : fallback);
        if (compiled.value.spring) {
          const [settle, easing] = cssValue(compiled).split(/ (.*)/u);
          part('duration')[mode] = { raw: round(Number.parseFloat(settle) / 1000) };
          part('easing')[mode] = { raw: easing };
          part('spring-bounce')[mode] = { raw: compiled.value.spring.bounce };
          part('spring-visual-duration')[mode] = alias(secondId, { raw: round(compiled.value.spring.visualDuration / 1000) });
        } else {
          part('duration')[mode] = alias(durationId, { raw: round(compiled.value.duration / 1000) });
          part('easing')[mode] = alias(secondId, { raw: figmaEasing(compiled.value.easing, id) });
        }
      });
    } else {
      variable.values[spec.modes[0]] = plainForm(baseGraph, id);
    }
  }

  // Effect layers: each non-zero field of a literal shadow layer is a
  // Primitives variable that the effect styles bind.
  const effectLayerKeys = new Map();
  for (const id of effectIds) {
    const token = baseGraph.tokens[id];
    if (token.source === 'alias') continue;
    const shadow = id.split('.').at(-1).replace(/^shadow-/u, '');
    effectLayerKeys.set(id, figmaEffects(token.effect ?? token.value).map((effect, index) => {
      const fields = { x: effect.offset.x, y: effect.offset.y, blur: effect.radius, spread: effect.spread, color: effect.color };
      const bound = {};
      for (const [field, value] of Object.entries(fields)) {
        if (value === 0 || value.a === 0) continue;
        bound[field] = addVariable({
          collection: 'primitives', name: `shadow/${shadow}/${index + 1}/${field}`, type: field === 'color' ? 'COLOR' : 'FLOAT',
          tokenId: null, hidden: false, scopes: [field === 'color' ? 'EFFECT_COLOR' : 'EFFECT_FLOAT'], codeSyntax: {},
          description: `${field} of layer ${index + 1} of shadow ${shadow} (effect style ${effectStyleName(id)}).`,
          values: { Value: { raw: value } },
        });
      }
      return bound;
    }));
  }

  // Figma-led stand-ins.
  for (const [collection, name, type, scopes, byMode] of FIGMA_STAND_INS) {
    const key = `${collection}:${name}`;
    const values = {};
    for (const mode of collectionByKey.get(collection).modes) {
      const value = byMode[mode];
      const [ref, opacity] = Array.isArray(value) ? value : [value];
      if (typeof ref === 'number') values[mode] = { raw: ref };
      else if (ref.startsWith('#')) values[mode] = { raw: hexToFigmaColor(ref) };
      else {
        if (!keyOf.has(ref)) fail('MUXUI_FIGMA_STAND_IN_TARGET', `${key} ${mode} names ${ref}, which is not a variable`, { key, mode, ref });
        if (variables.get(keyOf.get(ref)).collection === 'color') colourFormsOf(ref);
        values[mode] = opacity === undefined ? { alias: keyOf.get(ref) } : { alias: keyOf.get(ref), opacity };
        if (opacity !== undefined && !plainOpaque(keyOf.get(ref))) {
          note(key, 'composed-base-not-plain', `${mode} composes over ${ref}, which is not a plain opaque colour in every context; Figma ignores the inner opacity.`);
        }
      }
    }
    addVariable({
      collection, name, type, tokenId: null, hidden: true, scopes: [...scopes], codeSyntax: {},
      description: 'Figma-led stand-in with no React token yet (issue #532).', values,
    });
  }
  // Every Colour variable has its forms now, so every derived group is complete.
  nameDerivedVariables();

  // Text styles: one per typography role and size, bound to its family, size and weight variables.
  const textStyles = [];
  const roles = new Map();
  for (const id of tokenIds) {
    const match = /^semantic\.typography\.([a-z]+)-([a-z0-9]+)-font-size$/u.exec(id);
    if (match && source.tokens[`semantic.typography.${match[1]}-font-family`]) {
      roles.set(match[1], [...(roles.get(match[1]) ?? []), match[2]]);
    }
  }
  const sizeOrder = ['xs', 's', 'm', 'l', 'xl'];
  for (const role of [...roles.keys()].sort(compareText)) {
    const prefix = `semantic.typography.${role}`;
    const ids = {
      fontFamily: `${prefix}-font-family`,
      fontWeight: `${prefix}-font-weight`,
      lineHeight: undefined, // Each size has its own fixed line height, set below.
      letterSpacing: `${prefix}-letter-spacing`,
    };
    for (const size of roles.get(role).sort((a, b) => sizeOrder.indexOf(b) - sizeOrder.indexOf(a))) {
      const sizeId = `${prefix}-${size}-font-size`;
      ids.lineHeight = `${prefix}-${size}-line-height`;
      const weight = baseGraph.tokens[ids.fontWeight]?.value ?? 400;
      const lineHeight = baseGraph.tokens[ids.lineHeight];
      const spacing = letterSpacing(baseGraph.tokens[ids.letterSpacing]?.value ?? 'normal');
      const bindings = {};
      for (const [field, tokenId] of [['fontFamily', ids.fontFamily], ['fontSize', sizeId], ['fontWeight', ids.fontWeight]]) {
        if (keyOf.has(tokenId)) bindings[field] = tokenId;
      }
      if (lineHeight !== undefined) note(ids.lineHeight, 'text-style-line-height-unbound', 'Text styles use a literal pixel line height; only family, size and weight are bound to variables.');
      if (spacing) note(ids.letterSpacing, 'text-style-letter-spacing-unbound', 'Text styles use a literal letter spacing; Figma cannot bind a string variable to letter spacing.');
      else note(ids.letterSpacing, 'text-style-letter-spacing-unsupported', 'The letter-spacing value has no Figma equivalent; text styles use 0%.');
      textStyles.push({
        id: `text-style:${role}-${size}`,
        name: `${role[0].toUpperCase()}${role.slice(1)}/${size.toUpperCase()}`,
        description: `Mux typography role ${role}, size ${size}.\n\nMux tokens: ${[sizeId, ...Object.values(ids)].join(', ')}`,
        fontName: { family: firstFontFamily(baseGraph.tokens[ids.fontFamily].value), style: FONT_STYLES[weight] ?? 'Regular' },
        fontSize: dimensionPx(baseGraph.tokens[sizeId]),
        lineHeight: lineHeight === undefined ? { unit: 'AUTO' } : { unit: 'PIXELS', value: dimensionPx(lineHeight) },
        letterSpacing: spacing ?? { unit: 'PERCENT', value: 0 },
        bindings,
      });
    }
  }

  // Effect styles: resolved layers, each field bound to its layer variable
  // (an alias binds its target's variables).
  const effectStyles = effectIds.map((id) => {
    const token = baseGraph.tokens[id];
    const name = effectStyleName(id);
    assertFigmaName(name, id);
    let target = id;
    while (baseGraph.tokens[target].source === 'alias') [target] = baseGraph.dependencies[target];
    return {
      tokenId: id,
      name,
      description: `${source.tokens[id].meaning}\n\nMux token: ${id}`,
      effects: figmaEffects(token.effect ?? token.value),
      bindings: effectLayerKeys.get(target),
    };
  });

  const collectionOrder = new Map(collections.map(({ key }, index) => [key, index]));
  const ordered = [...variables.values()]
    .sort((left, right) => collectionOrder.get(left.collection) - collectionOrder.get(right.collection) || compareText(left.name, right.name))
    .map((variable) => {
      const { modes } = collectionByKey.get(variable.collection);
      const missing = modes.filter((mode) => !variable.values[mode]);
      if (missing.length) fail('MUXUI_FIGMA_MODE_VALUE_MISSING', `${variable.key} has no value for ${missing.join(', ')}`, { key: variable.key });
      return { ...variable, values: Object.fromEntries(modes.map((mode) => [mode, variable.values[mode]])) };
    });
  lossy.sort((left, right) => compareText(left.subject, right.subject) || compareText(left.code, right.code));
  const countBy = (entries, field) => Object.fromEntries([...entries.reduce((counts, entry) => counts.set(entry[field], (counts.get(entry[field]) ?? 0) + 1), new Map())]
    .sort(([left], [right]) => compareText(left, right)));

  const body = {
    format: FIGMA_EXPORT_FORMAT,
    provenance: {
      source: source.id,
      tokenContractVersion: baseGraph.tokenContractVersion,
      sourceDigest: baseGraph.sourceRevision,
      rootFontSizePx: FIGMA_ROOT_FONT_SIZE_PX,
      contrast: 'standard',
    },
    collections,
    variables: ordered,
    textStyles,
    effectStyles,
    report: {
      summary: {
        tokens: tokenIds.length,
        variables: ordered.length,
        variablesByCollection: Object.fromEntries(collections.map(({ key }) => [key, ordered.filter((variable) => variable.collection === key).length])),
        standIns: FIGMA_STAND_INS.length,
        textStyles: textStyles.length,
        effectStyles: effectStyles.length,
        lossyByCode: countBy(lossy, 'code'),
      },
      lossy,
    },
  };
  return { ...body, provenance: { ...body.provenance, exportDigest: canonicalDigest(body) } };
}

/** Keys (`<collection key>:<name>`) of the stand-in variables, which a binding names in place of a token ID. */
export const FIGMA_STAND_IN_KEYS = Object.freeze(FIGMA_STAND_INS.map(([collection, name]) => `${collection}:${name}`));

/**
 * Binding reference to library variable, `{ collection, name }` with the
 * collection's Figma name: every token (and transition part) that is a
 * variable by token ID, and every stand-in by its key (a key holds a `:`,
 * which no token ID does). Effect tokens are effect styles, not variables,
 * and are not in the map.
 */
export function figmaTokenMap(document) {
  const names = new Map(document.collections.map(({ key, name }) => [key, name]));
  const standIns = new Set(FIGMA_STAND_IN_KEYS);
  return Object.fromEntries(document.variables
    .filter(({ tokenId, key }) => tokenId || standIns.has(key))
    .map(({ tokenId, key, collection, name }) => [tokenId ?? key, { collection: names.get(collection), name }])
    .sort(([left], [right]) => compareText(left, right)));
}
