/*
 * Anatomy contract, spec format v2: one record per catalog family lists the
 * Figma components it owns (published sets, standalone and private nested
 * components). Each component maps rendered DOM parts to Figma nodes and
 * names its variant axes, states and component properties. Catalog axes take
 * their props, defaults and finite values from the catalog record: a derived
 * API's enum (Decision 0031), or else the React package's generated prop
 * types. Validation fails with a diagnostic naming the family and field.
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { mergeDerivedApis, parseJsonStrict } from '@muxui/schema';
import { parseAst } from 'vite';

export const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** @typedef {'FRAME' | 'TEXT' | 'INSTANCE'} NodeKind */
/** @typedef {'fill' | 'overlay' | 'stroke' | 'radius' | 'padding' | 'margin' | 'gap' | 'size' | 'shadow' | 'text' | 'inset' | 'transform'} BindGroup */
/** @typedef {'hovered' | 'pressed' | 'focus-visible' | 'focused'} Interaction */
/**
 * @typedef {string | string[]} StateSpec
 *   One segment (`hovered`, `disabled`, or the rest state's name), or a
 *   compound's segments in order (`['invalid', 'hovered']` is `invalid-hovered`).
 *   A segment is a generator interaction, a record semantic, target or scenario.
 */
/**
 * @typedef {{
 *   key: string,
 *   name: string,
 *   axes: Record<string, string>,
 *   state?: string,
 *   component: string,
 *   props: Record<string, unknown>,
 *   stateTarget?: string,
 *   effect: { pseudo: string[], attributes: string[], parts: { part: string, attributes: string[] }[] },
 * }} Variant
 *   `axes` holds each axis's value by axis key: a catalog prop name, or a record
 *   axis's name in lower case. `component` is the React export path the
 *   fixture renders and `props` are its props; `effect` is what
 *   measurement forces on `stateTarget` and on named parts.
 */
/**
 * @typedef {{
 *   direction?: 'HORIZONTAL' | 'VERTICAL' | ((variant: Variant) => 'HORIZONTAL' | 'VERTICAL'),
 *   align?: 'MIN' | 'CENTER' | 'MAX',
 *   justify?: 'MIN' | 'CENTER' | 'MAX' | 'SPACE_BETWEEN' | ((variant: Variant) => 'MIN' | 'CENTER' | 'MAX'),
 *   centerInMinHeight?: boolean,
 *   placement?: 'bottom-bar' | 'fill' | 'centre',
 *   previewWidth?: number,
 *   expressionTokens?: { itemSpacing: string, from?: string },
 *   paddingFrom?: { part: string, longhand: 'left' | 'top' },
 *   marginAsPadding?: boolean,
 *   ignore?: Record<string, string>,
 * }} Layout
 *   `centerInMinHeight`: vertical padding is a calc() of the bound min height;
 *   Figma centres content instead. `placement: 'bottom-bar'` positions an
 *   absolute indicator along the parent's bottom edge; `'fill'` stretches an
 *   absolute layer over its parent; `'centre'` centres an absolute layer on its
 *   measured `left` and `top` (the part binds `inset` and `size`), as a slider thumb's
 *   translate(-50%, -50%) does. `previewWidth` is the fixed Figma width
 *   of a root that fills its container in CSS (100% wide, or a block with no
 *   declared width). `expressionTokens`
 *   binds a Figma field to a token that a measured calc() names.
 *   `paddingFrom` takes horizontal padding from a child's measured inset.
 *   `marginAsPadding` draws the element's margins as this frame's padding:
 *   the library wraps a part in a `Margin / <part>` frame for its margin.
 *   `ignore` maps a Figma field to the reason it is intentionally not set.
 */
/**
 * @typedef {{
 *   id: string,
 *   name?: string,
 *   parent?: string,
 *   node: NodeKind,
 *   selector: string | ((variant: Variant) => string),
 *   pseudo?: 'before' | 'after' | 'placeholder',
 *   bind: BindGroup[],
 *   layout?: Layout,
 *   of?: string | ((variant: Variant) => string),
 *   values?: Record<string, string> | ((variant: Variant) => Record<string, string>),
 *   expose?: boolean,
 *   modes?: { collection: string, mode: string | ((variant: Variant) => string) }[],
 *   when?: (variant: Variant) => boolean,
 *   measureFrom?: (variant: Variant) => Record<string, string>,
 *   ownText?: true,
 * }} Part
 *   `name` is the Figma layer name (the part id by default). An `INSTANCE`
 *   part instances `of`: `<family>/<component name>` from another record, or
 *   `lucide/<icon>`, whose stroke is styled on its single "Vector" child;
 *   `values` sets its variant properties and `expose` exposes its properties
 *   on this component. `modes` sets explicit variable modes on the layer.
 *   `measureFrom` measures named longhands on another element, for example
 *   a label whose visible colour comes from an animated foreground copy.
 *   A `modes` function may return undefined: no explicit mode in that variant.
 *   `pseudo: 'placeholder'` measures an input's placeholder text. `ownText`
 *   reads a TEXT part's text from its element's own text nodes only, leaving
 *   out the text of child elements beside it (a marker, a visually hidden summary).
 */
/**
 * @typedef {{
 *   name: string,
 *   type: 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT',
 *   part: string | string[],
 *   default?: string | boolean | { instanceOf: string, count: number, values?: (index: number) => Record<string, string> },
 *   preferred?: string[],
 * }} ComponentProperty
 *   The part's layer references the property: a TEXT part's characters, any
 *   part's visibility (BOOLEAN), an INSTANCE part's main component
 *   (INSTANCE_SWAP, default and preferred values in `of` form), or a FRAME
 *   part's slot content (SLOT, default content built in the component master).
 *   A TEXT default is the measured text unless given. Only a BOOLEAN may
 *   name several parts, whose layers all show and hide with it.
 */
/**
 * @typedef {string
 *   | { prop: string, name?: string, values?: string[], default?: string }
 *   | { name: string, values: Record<string, Record<string, unknown>>, order?: string[], default?: string }} AxisSpec
 *   A catalog prop (its name capitalised unless `name` is given; `values`
 *   picks and orders a subset and must include the catalog default; `default`
 *   names the default variant's value, which without `values` leads; it is
 *   needed when the catalog states no default, and with `values` may only
 *   repeat a catalog default), or a record axis mapping
 *   each value to fixture props (`order` lists its values when JavaScript
 *   would reorder the object's keys, as it puts integer keys such as `3`
 *   first). With `values`, the default is the catalog
 *   default, else `default`, else the first value: the library lists Size as
 *   sm, md, lg with md as the default variant's. A library default that
 *   differs from React's is a `defaultVariant` exception, never a record
 *   default.
 */
/**
 * @typedef {{
 *   name: string,
 *   component: string | ((variant: Variant) => string),
 *   portal?: boolean,
 *   axes: AxisSpec[],
 *   rest?: string,
 *   states?: StateSpec[],
 *   statePosition?: number,
 *   semantics?: Record<string, Record<string, unknown>>,
 *   targets?: Record<string, string | ((variant: Variant) => string)>,
 *   scenarios?: Record<string, Record<string, unknown>>,
 *   partEffects?: Record<string, { part: string, attributes: string[] }[]>,
 *   stateTarget?: string | ((variant: Variant) => string),
 *   fixture: Record<string, unknown>,
 *   after?: { $h: string } & Record<string, unknown>,
 *   parts: Part[],
 *   properties?: ComponentProperty[],
 *   exclude?: (variant: Variant) => boolean,
 *   preview?: string[],
 *   private?: true,
 *   notes: string[],
 * }} Component
 *   One Figma component set (or standalone component when it has a single
 *   variant). A name starting with `.` is private, and so is one with
 *   `private: true`, which the library leaves unpublished (Menu). Privacy is
 *   compared with the library only: every generated node is named under
 *   `.Generated/`, so none is published. `component` is the React
 *   export the fixture renders, by name or path (`Input.Root`), or a function
 *   of the variant. Fixture props are JSON: `'$noop'` becomes a no-op
 *   function, and an object with `$h` (an export path, or a lower-case tag)
 *   becomes an element whose other fields are its props, so a fixture can
 *   pass compound parts as children. `after` is such an element rendered
 *   after the component in each fixture, for CSS that styles a last child
 *   differently (a lone Disclosure would lose its bottom border). `portal` marks a component that renders
 *   its parts outside the fixture (an open overlay): each variant is then
 *   measured on its own page, with parts found in the whole document.
 *   Without `states` the set has no State
 *   property. With them, `rest` names the rest state, which has no effect
 *   and may stand anywhere in `states`, as the library orders them;
 *   `semantics` gives each catalog state's fixture props (the segment must be
 *   in the catalog record's `states`), `targets` names elements an interaction
 *   may apply to instead of `stateTarget`, `scenarios` gives fixture props for
 *   record-only situations, and `partEffects` adds data attributes to named
 *   parts whenever a state has that segment. `statePosition` puts the State
 *   property at that index among the variant properties (last by default),
 *   as the library orders them, in each variant's key and name too. `preview` lists the variant keys
 *   the Light/Dark/Compact preview shows, in order.
 */
/**
 * A family's record. A family the library draws with another family's
 * component set owns none: it lists no components, names that family in
 * `drawnWith` and says how the library draws it in `note`.
 * @typedef {{ family: string, components: Component[], drawnWith?: string, note?: string }} Anatomy
 */

const NODE_KINDS = Object.freeze(['FRAME', 'TEXT', 'INSTANCE']);
const DIRECTIONS = Object.freeze(['HORIZONTAL', 'VERTICAL']);
const BIND_GROUPS = Object.freeze(['fill', 'overlay', 'stroke', 'radius', 'padding', 'margin', 'gap', 'size', 'shadow', 'text', 'inset', 'transform']);
const PROPERTY_TYPES = Object.freeze({ TEXT: 'characters', BOOLEAN: 'visible', INSTANCE_SWAP: 'mainComponent', SLOT: 'slotContentId' });

/** The interactions the generator owns: forced pseudo-classes and React Aria data attributes on the state target. */
export const STATE_EFFECTS = Object.freeze({
  hovered: { pseudo: ['hover'], attributes: ['data-muxui-state-hovered'] },
  pressed: { pseudo: ['hover', 'active'], attributes: ['data-muxui-state-hovered', 'data-muxui-state-pressed'] },
  'focus-visible': { pseudo: ['focus', 'focus-visible'], attributes: ['data-muxui-state-focused', 'data-muxui-state-focus-visible'] },
  focused: { pseudo: ['focus'], attributes: ['data-muxui-state-focused'] },
});

/** CSS longhands measured for each bind group. */
const BIND_LONGHANDS = Object.freeze({
  fill: ['background-color'],
  overlay: ['background-image'],
  stroke: [
    ...['top', 'right', 'bottom', 'left'].flatMap((side) => [`border-${side}-color`, `border-${side}-width`, `border-${side}-style`]),
    'outline-color', 'outline-width', 'outline-style', 'outline-offset',
  ],
  radius: ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  gap: ['column-gap', 'row-gap'],
  size: ['width', 'height', 'min-width', 'min-height', 'box-sizing'],
  shadow: ['box-shadow'],
  text: ['color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing'],
  inset: ['left', 'top'],
  transform: ['transform', 'scale', 'translate', 'rotate', 'transform-origin'],
});

// WAI-ARIA 1.2 roles. A Figma property named exactly like one was copied from the DOM.
const ARIA_ROLES = new Set(`alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox
  complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img
  insertion link list listbox listitem log main marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note
  option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider
  spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid
  treeitem`.split(/\s+/u));
// Kebab, BEM or `muxui` names: a CSS class, not a designer-facing name.
const CSS_CLASS = /^\.?(?:muxui|[a-z][a-z0-9]*(?:(?:-|--|__)[a-z0-9]+)+$)/u;

/** The longhands whose computed values the spec reads to draw a transform. */
export const TRANSFORM_LONGHANDS = BIND_LONGHANDS.transform;

/**
 * Longhands measured for a part: its bind groups plus opacity, which CSS can
 * apply to any part (a disabled field dims its label, for example).
 * @param {Part} part
 */
export function partLonghands(part) {
  return [...new Set([...part.bind.flatMap((group) => BIND_LONGHANDS[group]), 'opacity'])];
}

export class AnatomyError extends Error {
  constructor(family, field, message) {
    super(`MUXUI_FIGMA_ANATOMY_INVALID: ${family}.${field}: ${message}`);
    this.family = family;
    this.field = field;
  }
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
// `<family>/<component name>` or `lucide/<icon>`: the family is the text before the first `/`, and
// library component names may contain `/` (`Structural icon / …`).
const INSTANCE_OF = /^[a-z0-9]+(?:-[a-z0-9]+)*\/[^,=]+$/u;
// Library helpers are named `foundations/<helper name>` only in the library snapshot: the applier
// cannot find them yet, so a record may not instance one.
const FOUNDATIONS = 'foundations/';
const FOUNDATIONS_PROBLEM = 'names a Foundations helper, which the applier cannot build yet; instance a record\'s component or a Lucide icon';
const isInstanceOf = (value) => typeof value === 'string' && INSTANCE_OF.test(value) && !value.startsWith(FOUNDATIONS);
const ofProblem = (value) => (typeof value === 'string' && value.startsWith(FOUNDATIONS) ? FOUNDATIONS_PROBLEM : undefined);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const EXPORT_PATH = /^[A-Z][A-Za-z0-9]*(?:\.[A-Z][A-Za-z0-9]*)*$/u;
const isSelector = (value) => ['string', 'function'].includes(typeof value);

/** A record axis's key in variant keys and `variant.axes`: its name in lower case, spaces as hyphens. */
const axisKey = (name) => name.toLowerCase().replaceAll(' ', '-');

/** Why a designer-facing name (variant or component property) is not one, or undefined. */
function nameProblem(name) {
  if (typeof name !== 'string' || !name.trim() || name !== name.trim()) return 'must be a non-empty name without surrounding spaces';
  if (/[#=,]/u.test(name)) return 'must not contain #, = or ,';
  if (ARIA_ROLES.has(name)) return `${name} is an ARIA role, not a designer-facing name`;
  if (CSS_CLASS.test(name)) return `${name} reads as a CSS class, not a designer-facing name`;
  return undefined;
}

/** The segments of a state spec and its joined name. */
function stateSegments(spec) {
  return Array.isArray(spec) ? { segments: spec, name: spec.join('-') } : { segments: [spec], name: spec };
}

// The segment vocabulary of a component: generator interactions plus record semantics, targets and scenarios.
// Compound segments run semantics and scenarios first, then the target, then interactions.
const SEGMENT_ORDER = Object.freeze({ semantic: 0, scenario: 0, target: 1, interaction: 2 });

function vocabulary(component) {
  const groups = { semantic: component.semantics, target: component.targets, scenario: component.scenarios };
  const words = new Map(Object.keys(STATE_EFFECTS).map((word) => [word, 'interaction']));
  const clashes = [];
  for (const [kind, entries] of Object.entries(groups)) {
    for (const word of Object.keys(entries ?? {})) {
      if (words.has(word) || word === component.rest) clashes.push(word);
      words.set(word, kind);
    }
  }
  return { words, clashes };
}

/**
 * Structural validation that needs no catalog: every field has the right
 * type, component names and property names are unique and designer-facing,
 * states follow the grammar, part IDs are unique slugs, parents precede
 * children, and the root part is a frame.
 * @param {Anatomy} anatomy
 */
export function validateAnatomyShape(anatomy) {
  const family = typeof anatomy?.family === 'string' ? anatomy.family : '?';
  const fail = (field, message) => { throw new AnatomyError(family, field, message); };
  if (!SLUG.test(family)) fail('family', 'must be a catalog slug');
  if (anatomy.drawnWith !== undefined) {
    if (typeof anatomy.drawnWith !== 'string' || !SLUG.test(anatomy.drawnWith) || anatomy.drawnWith === family) fail('drawnWith', 'must name another catalog family');
    if (typeof anatomy.note !== 'string' || !anatomy.note.trim()) fail('note', 'must say how the library draws the family with that family\'s set');
    if (!Array.isArray(anatomy.components) || anatomy.components.length > 0) fail('components', 'must be empty for a family drawn with another family\'s set');
    return;
  }
  if (anatomy.note !== undefined) fail('note', 'belongs to a record with drawnWith');
  if (!Array.isArray(anatomy.components) || anatomy.components.length === 0) fail('components', 'must list at least one component');
  const names = new Set();
  for (const component of anatomy.components) {
    if (typeof component?.name !== 'string' || !/^\.?[^./,=#][^/,=#]*$/u.test(component.name)) {
      fail('components', `${component?.name} must be a component name (a leading . makes it private; no / , = or #)`);
    }
    if (names.has(component.name)) fail('components', `duplicate component ${component.name}`);
    if (component.private !== undefined && (component.private !== true || component.name.startsWith('.'))) {
      fail('components', `${component.name}.private must be true, and only on a name without a leading .`);
    }
    names.add(component.name);
    validateComponent(component, (field, message) => fail(`${component.name}.${field}`, message));
  }
}

function validateComponent(component, fail) {
  if (!(typeof component.component === 'function' || EXPORT_PATH.test(component.component ?? ''))) fail('component', 'must name the React export the fixture renders (`Input.Root` for a compound part), or be a function of the variant');
  if (component.portal !== undefined && typeof component.portal !== 'boolean') fail('portal', 'must be a boolean');
  if (!Array.isArray(component.axes)) fail('axes', 'must list catalog props or record axes');
  const designerNames = new Map();
  const claim = (name, field) => {
    const problem = nameProblem(name);
    if (problem) fail(field, problem);
    if (designerNames.has(name)) fail(field, `${name} is also ${designerNames.get(name)}; variant and component property names must be unique`);
    designerNames.set(name, field);
  };
  component.axes.forEach((axis, index) => {
    const at = `axes[${index}]`;
    if (typeof axis === 'string') return claim(axis[0]?.toUpperCase() + axis.slice(1), at);
    if (!isObject(axis)) return fail(at, 'must be a catalog prop name, { prop, name?, values?, default? } or { name, values }');
    if (axis.prop !== undefined) {
      if (typeof axis.prop !== 'string' || !axis.prop) fail(`${at}.prop`, 'must be a catalog prop name');
      if (axis.values !== undefined && (!Array.isArray(axis.values) || axis.values.length === 0 || axis.values.some((value) => typeof value !== 'string') || new Set(axis.values).size !== axis.values.length)) {
        fail(`${at}.values`, 'must list distinct string values');
      }
      if (axis.default !== undefined && (typeof axis.default !== 'string' || (axis.values !== undefined && !axis.values.includes(axis.default)))) fail(`${at}.default`, 'must be a string, and one of values when both are given');
      return claim(axis.name ?? axis.prop[0].toUpperCase() + axis.prop.slice(1), at);
    }
    // One value is allowed: the library makes some components sets of one variant (Default=Default).
    if (!isObject(axis.values) || Object.keys(axis.values).length < 1 || Object.values(axis.values).some((props) => !isObject(props))) {
      fail(`${at}.values`, 'a record axis must map at least one value to fixture props');
    }
    if (axis.order !== undefined && (!Array.isArray(axis.order) || axis.order.length !== Object.keys(axis.values).length || new Set(axis.order).size !== axis.order.length || axis.order.some((value) => !Object.hasOwn(axis.values, value)))) {
      fail(`${at}.order`, 'must list each record axis value once');
    }
    if (axis.default !== undefined && !Object.hasOwn(axis.values, axis.default)) fail(`${at}.default`, 'must be one of the record axis values');
    return claim(axis.name, at);
  });
  validateStates(component, fail);
  if (component.states) claim('State', 'states');
  if (!isObject(component.fixture)) fail('fixture', 'must be an object of fixture props');
  if (component.after !== undefined && !(isObject(component.after) && typeof component.after.$h === 'string')) fail('after', 'must be a fixture element ({ $h, ...props })');
  if (component.exclude !== undefined && typeof component.exclude !== 'function') fail('exclude', 'must be a function of the variant');
  if (component.preview !== undefined && (!Array.isArray(component.preview) || component.preview.some((key) => typeof key !== 'string'))) fail('preview', 'must list variant keys');
  if (!Array.isArray(component.notes)) fail('notes', 'must list the anatomy judgement notes');
  validateParts(component, fail);
  const parts = new Map(component.parts.map((part) => [part.id, part]));
  for (const [segment, effects] of Object.entries(component.partEffects ?? {})) {
    if (!Array.isArray(effects) || effects.some((effect) => !parts.has(effect?.part) || !Array.isArray(effect.attributes) || effect.attributes.some((attribute) => !/^data-[a-z0-9-]+$/u.test(attribute)))) {
      fail(`partEffects.${segment}`, 'must list { part, attributes } with declared parts and data-* attributes');
    }
  }
  if (component.properties !== undefined && !Array.isArray(component.properties)) fail('properties', 'must list component properties');
  const referenced = new Set();
  (component.properties ?? []).forEach((property, index) => {
    const at = `properties[${index}]`;
    if (!Object.hasOwn(PROPERTY_TYPES, property?.type)) fail(`${at}.type`, `must be one of ${Object.keys(PROPERTY_TYPES).join(', ')}`);
    claim(property.name, `${at}.name`);
    if (Array.isArray(property.part) && (property.type !== 'BOOLEAN' || property.part.length < 2)) fail(`${at}.part`, 'only a BOOLEAN names several parts, at least two');
    for (const id of propertyParts(property)) {
      const target = parts.get(id);
      if (!target) fail(`${at}.part`, `${id} is not a part`);
      if (target === component.parts[0]) fail(`${at}.part`, `${id} is the root, which the applier does not build properties on; reference a child part`);
      const reference = `${id}.${PROPERTY_TYPES[property.type]}`;
      if (referenced.has(reference)) fail(`${at}.part`, `${id} already references a ${property.type} property`);
      referenced.add(reference);
    }
    const part = parts.get(propertyParts(property)[0]);
    if (['INSTANCE_SWAP', 'SLOT'].includes(property.type)) {
      const targets = [property.default, property.default?.instanceOf, ...(Array.isArray(property.preferred) ? property.preferred : [])];
      for (const of of targets) if (ofProblem(of)) fail(at, `${of} ${FOUNDATIONS_PROBLEM}`);
    }
    if (property.preferred !== undefined && (!['INSTANCE_SWAP', 'SLOT'].includes(property.type) || !Array.isArray(property.preferred) || !property.preferred.every(isInstanceOf))) {
      fail(`${at}.preferred`, 'only instance swaps and slots take preferred values, each <family>/<component> or lucide/<icon>');
    }
    if (property.type === 'TEXT') {
      if (part.node !== 'TEXT') fail(`${at}.part`, 'a TEXT property references a TEXT part');
      if (property.default !== undefined && typeof property.default !== 'string') fail(`${at}.default`, 'must be a string');
    } else if (property.type === 'BOOLEAN') {
      if (typeof property.default !== 'boolean') fail(`${at}.default`, 'a BOOLEAN property needs a boolean default');
    } else if (property.type === 'INSTANCE_SWAP') {
      if (part.node !== 'INSTANCE') fail(`${at}.part`, 'an INSTANCE_SWAP property references an INSTANCE part');
      if (!isInstanceOf(property.default)) fail(`${at}.default`, 'must be <family>/<component> or lucide/<icon>');
    } else {
      if (part.node !== 'FRAME') fail(`${at}.part`, 'a SLOT property references a FRAME part');
      const content = property.default;
      if (content !== undefined && (!isObject(content) || !isInstanceOf(content.instanceOf) || !Number.isInteger(content.count) || content.count < 1 || (content.values !== undefined && typeof content.values !== 'function'))) {
        fail(`${at}.default`, 'slot content is { instanceOf, count, values?(index) }');
      }
    }
  });
}

function validateStates(component, fail) {
  if (component.states === undefined) {
    for (const field of ['rest', 'statePosition', 'semantics', 'targets', 'scenarios', 'partEffects', 'stateTarget']) {
      if (component[field] !== undefined) fail(field, 'needs states');
    }
    return;
  }
  if (!Array.isArray(component.states) || component.states.length === 0) fail('states', 'must list at least the rest state');
  if (typeof component.rest !== 'string' || !SLUG.test(component.rest)) fail('rest', 'must name the rest state');
  if (!component.states.includes(component.rest)) fail('states', `must list the rest state ${component.rest}`);
  if (component.statePosition !== undefined && !(Number.isInteger(component.statePosition) && component.statePosition >= 0 && component.statePosition <= component.axes.length)) {
    fail('statePosition', `must be an index among the variant properties, 0 to ${component.axes.length}`);
  }
  if (!isSelector(component.stateTarget)) fail('stateTarget', 'must be a selector or a function of the variant');
  for (const field of ['semantics', 'scenarios']) {
    if (component[field] !== undefined && (!isObject(component[field]) || Object.values(component[field]).some((props) => !isObject(props)))) fail(field, 'must map segments to fixture props');
  }
  if (component.targets !== undefined && (!isObject(component.targets) || !Object.values(component.targets).every(isSelector))) fail('targets', 'must map segments to selectors');
  if (component.partEffects !== undefined && !isObject(component.partEffects)) fail('partEffects', 'must map segments to part effects');
  const { words, clashes } = vocabulary(component);
  if (clashes.length) fail('states', `${clashes.join(', ')} is defined twice among interactions, semantics, targets, scenarios and the rest state`);
  for (const segment of Object.keys(component.partEffects ?? {})) {
    if (!words.has(segment)) fail(`partEffects.${segment}`, 'is not a state segment');
  }
  const seen = new Set();
  component.states.forEach((spec, index) => {
    const at = `states[${index}]`;
    if (!(typeof spec === 'string' || (Array.isArray(spec) && spec.length > 1 && spec.every((segment) => typeof segment === 'string')))) {
      fail(at, 'must be a segment or a list of at least two segments');
    }
    const { segments, name } = stateSegments(spec);
    if (seen.has(name)) fail(at, `duplicate state ${name}`);
    seen.add(name);
    if (spec === component.rest) return;
    const kinds = segments.map((segment) => words.get(segment));
    if (kinds.some((kind) => kind === undefined)) {
      fail(at, `${segments.filter((segment) => !words.has(segment)).join(', ')} is not an interaction (${Object.keys(STATE_EFFECTS).join(', ')}) or a semantic, target or scenario of this component`);
    }
    if (new Set(segments).size !== segments.length) fail(at, 'repeats a segment');
    const targets = kinds.filter((kind) => kind === 'target').length;
    if (targets > 1 || (targets === 1 && !kinds.includes('interaction'))) fail(at, 'a target segment needs an interaction and comes once');
    if (kinds.some((kind, position) => position > 0 && SEGMENT_ORDER[kind] < SEGMENT_ORDER[kinds[position - 1]])) {
      fail(at, `${name} must list semantics and scenarios first, then the target, then interactions`);
    }
  });
}

function validateParts(component, fail) {
  if (!Array.isArray(component.parts) || component.parts.length === 0) fail('parts', 'must list at least the root part');
  const seen = new Set();
  component.parts.forEach((part, index) => {
    const at = `parts[${index}]`;
    if (typeof part.id !== 'string' || !SLUG.test(part.id)) fail(at, 'id must be a slug');
    if (seen.has(part.id)) fail(`${at}.id`, `duplicate part ${part.id}`);
    if (part.name !== undefined && (typeof part.name !== 'string' || !part.name.trim())) fail(`${part.id}.name`, 'must be a layer name');
    if (!NODE_KINDS.includes(part.node)) fail(`${part.id}.node`, `must be one of ${NODE_KINDS.join(', ')}`);
    if (!isSelector(part.selector)) fail(`${part.id}.selector`, 'must be a selector or a function of the variant');
    if (part.pseudo !== undefined && !['before', 'after', 'placeholder'].includes(part.pseudo)) fail(`${part.id}.pseudo`, 'must be before, after or placeholder');
    if (!Array.isArray(part.bind) || part.bind.some((group) => !BIND_GROUPS.includes(group))) {
      fail(`${part.id}.bind`, `must list bind groups from ${BIND_GROUPS.join(', ')}`);
    }
    if (part.node === 'TEXT' && !part.bind.includes('text')) fail(`${part.id}.bind`, 'a TEXT part must bind text');
    // The spec draws a transform as a frame's size and rotation; TEXT and INSTANCE layers would drop it.
    if (part.node !== 'FRAME' && part.bind.includes('transform')) fail(`${part.id}.bind`, 'only a FRAME part can bind transform');
    if (part.node === 'INSTANCE') {
      if (ofProblem(part.of)) fail(`${part.id}.of`, `${part.of} ${FOUNDATIONS_PROBLEM}`);
      if (!(typeof part.of === 'function' || isInstanceOf(part.of))) fail(`${part.id}.of`, 'an INSTANCE part names <family>/<component> or lucide/<icon>, or a function of the variant');
      if (part.values !== undefined && !(typeof part.values === 'function' || isObject(part.values))) fail(`${part.id}.values`, 'must map variant properties to values, or be a function of the variant');
      if (part.expose !== undefined && typeof part.expose !== 'boolean') fail(`${part.id}.expose`, 'must be a boolean');
    } else {
      for (const field of ['of', 'values', 'expose']) if (part[field] !== undefined) fail(`${part.id}.${field}`, 'belongs to INSTANCE parts');
    }
    if (part.modes !== undefined && (!Array.isArray(part.modes) || part.modes.some((mode) => typeof mode?.collection !== 'string' || !mode.collection || !['string', 'function'].includes(typeof mode.mode)))) {
      fail(`${part.id}.modes`, 'must list { collection, mode } with a mode name or a function of the variant');
    }
    if (part.when !== undefined && typeof part.when !== 'function') fail(`${part.id}.when`, 'must be a function of the variant');
    if (part.measureFrom !== undefined && typeof part.measureFrom !== 'function') fail(`${part.id}.measureFrom`, 'must be a function of the variant');
    if (part.ownText !== undefined && (part.ownText !== true || part.node !== 'TEXT' || part.pseudo)) fail(`${part.id}.ownText`, 'must be true on a TEXT part without a pseudo-element');
    const direction = part.layout?.direction;
    if (direction !== undefined && typeof direction !== 'function' && !DIRECTIONS.includes(direction)) fail(`${part.id}.layout.direction`, `must be ${DIRECTIONS.join(' or ')}, or a function of the variant`);
    const previewWidth = part.layout?.previewWidth;
    if (previewWidth !== undefined && !(Number.isFinite(previewWidth) && previewWidth > 0)) fail(`${part.id}.layout.previewWidth`, 'must be a positive number of pixels');
    if (part.layout?.marginAsPadding !== undefined && (part.layout.marginAsPadding !== true || !part.bind.includes('margin') || !part.layout.direction)) fail(`${part.id}.layout.marginAsPadding`, 'must be true on an auto-layout frame that binds margin');
    if (part.layout?.placement === 'centre' && !(part.bind.includes('inset') && part.bind.includes('size'))) fail(`${part.id}.layout.placement`, 'centre needs the part to bind inset and size');
    const from = part.layout?.paddingFrom;
    if (from && !component.parts.some((candidate) => candidate.parent === part.id && candidate.id === from.part && candidate.bind.includes('inset'))) {
      fail(`${part.id}.layout.paddingFrom`, `${from.part} must be a child that binds inset`);
    }
    if (index === 0) {
      if (part.parent !== undefined || part.node !== 'FRAME') fail(`${part.id}`, 'the first part must be the root FRAME without a parent');
    } else {
      if (!seen.has(part.parent)) fail(`${part.id}.parent`, `${part.parent} must be declared before its children`);
      const parent = component.parts.find(({ id }) => id === part.parent);
      if (parent.node !== 'FRAME') fail(`${part.id}.parent`, `${part.parent} is not a FRAME`);
    }
    seen.add(part.id);
  });
}

// Text of the generated declaration for `name`: from its `export` line to the next.
function declaration(source, name) {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => new RegExp(`^export (?:interface|type) ${name}\\b`, 'u').test(line));
  if (start < 0) return undefined;
  const end = lines.findIndex((line, index) => index > start && line.startsWith('export '));
  return lines.slice(start, end < 0 ? undefined : end).join('\n');
}

// Finite string-literal values of `prop` in the generated `typeName`, following
// intersections and type aliases declared in the same file.
function propValues(source, typeName, prop, seen = new Set()) {
  if (seen.has(typeName)) return undefined;
  seen.add(typeName);
  const text = declaration(source, typeName);
  if (!text) return undefined;
  const match = new RegExp(`(?:^|[\\s{;])'?${prop}'?\\?:\\s*([^;]+);`, 'u').exec(text);
  if (match) return unionValues(source, match[1].trim(), seen);
  for (const [, reference] of text.slice(text.indexOf(typeName) + typeName.length).matchAll(/\b([A-Z][A-Za-z0-9]+)\b/gu)) {
    const values = propValues(source, reference, prop, seen);
    if (values) return values;
  }
  return undefined;
}

function unionValues(source, type, seen) {
  const values = [];
  for (const member of type.split('|').map((part) => part.trim()).filter(Boolean)) {
    const literal = /^'([^']+)'$/u.exec(member);
    if (literal) {
      values.push(literal[1]);
      continue;
    }
    const alias = declaration(source, member);
    const body = alias && /=\s*([^;]+);/u.exec(alias)?.[1];
    if (!body || seen.has(member)) return undefined;
    seen.add(member);
    const nested = unionValues(source, body.trim(), seen);
    if (!nested) return undefined;
    values.push(...nested);
  }
  return values;
}

/**
 * Resolve a component's axes in declared order. A catalog axis is a
 * web.react prop of the family's catalog record: its listed `values`, or the
 * default first and then the remaining finite values in declaration order. A
 * record axis keeps its own values. Each axis has a `key` (prop, or lower-case
 * name), a Figma `name`, its `values` and the `default` variant's value; a
 * record axis also maps values to `props`.
 * @param {string} family
 * @param {Component} component
 * @param {{ catalogRecord: any, reactTypes: string }} sources
 */
export function resolveAxes(family, component, { catalogRecord, reactTypes }) {
  const fail = (field, message) => { throw new AnatomyError(family, `${component.name}.${field}`, message); };
  if (catalogRecord?.id !== `muxui:component:${family}`) throw new AnatomyError(family, 'family', `catalog record id must be muxui:component:${family}`);
  const api = catalogRecord.bindings?.['web.react']?.api;
  if (!api) throw new AnatomyError(family, 'family', 'catalog record has no web.react binding');
  const axes = component.axes.map((spec) => {
    if (typeof spec !== 'string' && spec.prop === undefined) {
      const values = spec.order ?? Object.keys(spec.values);
      return { key: axisKey(spec.name), name: spec.name, values, default: spec.default ?? values[0], props: spec.values };
    }
    const { prop, name, values: listed, default: named } = typeof spec === 'string' ? { prop: spec } : spec;
    if (!api.props.includes(prop)) fail(`axes.${prop}`, `is not a web.react prop in the catalog record (${api.props.join(', ')})`);
    const derived = api.propDetails?.[prop];
    // `Input.Root` is typed as InputRootProps; a component chosen per variant must take its values from a derived API.
    const typeName = typeof component.component === 'string' ? `${component.component.replaceAll('.', '')}Props` : 'the per-variant component\'s props';
    const values = derived ? derived.enum : typeof component.component === 'string' ? propValues(reactTypes, typeName, prop) : undefined;
    if (!values?.length || values.some((value) => typeof value !== 'string')) {
      fail(`axes.${prop}`, `${typeName}.${prop} has no finite string values in ${derived ? 'its derived API' : 'the React types'}`);
    }
    const figmaName = name ?? prop[0].toUpperCase() + prop.slice(1);
    const catalogDefault = api.defaults?.[prop];
    if (listed) {
      const unknown = listed.filter((value) => !values.includes(value));
      if (unknown.length) fail(`axes.${prop}.values`, `${unknown.join(', ')} is not a React value (${values.join(', ')})`);
      // The default variant is React's: a library default that differs shows as a pinnable defaultVariant difference.
      if (catalogDefault !== undefined && !listed.includes(catalogDefault)) fail(`axes.${prop}.values`, `must include the catalog default ${catalogDefault}`);
      if (catalogDefault !== undefined && named !== undefined && named !== catalogDefault) fail(`axes.${prop}.default`, `${named} differs from the catalog default ${catalogDefault}; pin the library's defaultVariant as an exception instead`);
      return { key: prop, prop, name: figmaName, values: listed, default: catalogDefault ?? named ?? listed[0] };
    }
    if (catalogDefault !== undefined && named !== undefined) fail(`axes.${prop}.default`, 'restates a default the catalog record states');
    const fallback = catalogDefault ?? named;
    if (typeof fallback !== 'string') fail(`axes.${prop}`, 'has no string default in the catalog record or the anatomy');
    if (!values.includes(fallback)) fail(`axes.${prop}`, `${catalogDefault === undefined ? 'anatomy' : 'catalog'} default ${fallback} is not a React value (${values.join(', ')})`);
    return { key: prop, prop, name: figmaName, values: [fallback, ...values.filter((value) => value !== fallback)], default: fallback };
  });
  const keys = axes.map(({ key }) => key);
  const repeated = keys.find((key, index) => keys.indexOf(key) !== index);
  if (repeated) fail('axes', `two axes share the key ${repeated}`);
  return axes;
}

/**
 * The effect of a state on the fixture and the page: semantic and scenario
 * props, then the interactions' pseudo-classes and attributes on the state
 * target (or on a named target), plus attributes the record adds to parts.
 */
function stateEffect(component, segments) {
  const { words } = vocabulary(component);
  const effect = { props: {}, target: undefined, pseudo: [], attributes: [], parts: [] };
  const add = (list, items) => { for (const item of items) if (!list.includes(item)) list.push(item); };
  for (const segment of segments) {
    const kind = words.get(segment);
    if (kind === 'semantic') Object.assign(effect.props, component.semantics[segment]);
    if (kind === 'scenario') Object.assign(effect.props, component.scenarios[segment]);
    if (kind === 'target') effect.target = component.targets[segment];
    if (kind === 'interaction') {
      add(effect.pseudo, STATE_EFFECTS[segment].pseudo);
      add(effect.attributes, STATE_EFFECTS[segment].attributes);
    }
    for (const { part, attributes } of component.partEffects?.[segment] ?? []) {
      const existing = effect.parts.find((entry) => entry.part === part);
      if (existing) add(existing.attributes, attributes);
      else effect.parts.push({ part, attributes: [...attributes] });
    }
  }
  return effect;
}

/** Where the State property goes among a component's `axes` (listed in axis order): `statePosition`, else last. */
export const statePosition = (component, axes) => component.statePosition ?? axes.length;

/** The key of a component's set: the family slug for the set named like the catalog record, else `<family>/<name>`. */
function setKey(family, component, catalogRecord) {
  return component.name === catalogRecord.name ? family : `${family}/${component.name}`;
}

/**
 * Validate an anatomy record against its catalog record and React types, then
 * expand each component's variants in axis order, then state. Returns one
 * resolved set per component: `key` identifies it in the spec and in
 * measurements, `anatomy` is the component record, and `defaultVariant` is
 * the variant Figma shows for an instance.
 * @param {Anatomy} anatomy
 * @param {{ catalogRecord: any, reactTypes: string }} sources
 */
export function resolveAnatomy(anatomy, sources) {
  validateAnatomyShape(anatomy);
  const catalogStates = sources.catalogRecord?.states ?? [];
  return anatomy.components.map((component) => {
    const fail = (field, message) => { throw new AnatomyError(anatomy.family, `${component.name}.${field}`, message); };
    for (const semantic of Object.keys(component.semantics ?? {})) {
      if (!catalogStates.includes(semantic)) fail(`semantics.${semantic}`, `is not in the catalog record's states (${catalogStates.join(', ')})`);
    }
    const axes = resolveAxes(anatomy.family, component, sources);
    const states = (component.states ?? []).map(stateSegments);
    let combinations = [{}];
    for (const axis of axes) {
      combinations = combinations.flatMap((combination) => axis.values.map((value) => ({ ...combination, [axis.key]: value })));
    }
    const variants = [];
    for (const combination of combinations) {
      for (const state of states.length ? states : [undefined]) {
        const variant = { axes: combination, ...(state ? { state: state.name } : {}) };
        if (component.exclude?.(variant)) continue;
        const effect = stateEffect(component, state && state.name !== component.rest ? state.segments : []);
        const props = { ...component.fixture };
        for (const axis of axes) Object.assign(props, axis.props ? axis.props[combination[axis.key]] : { [axis.prop]: combination[axis.key] });
        Object.assign(props, effect.props);
        const segments = axes.map((axis) => [axis.key, axis.name, combination[axis.key]]);
        if (state) segments.splice(statePosition(component, segments), 0, ['state', 'State', state.name]);
        variants.push(Object.assign(variant, {
          key: segments.map(([key, , value]) => `${key}=${value}`).join(','),
          name: segments.map(([, name, value]) => `${name}=${value}`).join(', '),
          props,
          component: selectorFor(component.component, variant),
          ...(states.length ? { stateTarget: selectorFor(effect.target ?? component.stateTarget, variant) } : {}),
          effect: { pseudo: effect.pseudo, attributes: effect.attributes, parts: effect.parts },
        }));
      }
    }
    if (variants.length === 0) fail('exclude', 'excludes every variant');
    // Figma's default variant: every axis at its default, in the rest state.
    const defaultVariant = variants.find((variant) => axes.every((axis) => variant.axes[axis.key] === axis.default) && variant.state === (states.length ? component.rest : undefined));
    if (!defaultVariant) fail('exclude', 'excludes the default variant (every axis at its default, in the rest state)');
    for (const key of component.preview ?? []) {
      if (!variants.some((variant) => variant.key === key)) fail('preview', `${key} is not a variant key`);
    }
    for (const variant of variants) {
      if (states.length && (typeof variant.stateTarget !== 'string' || !variant.stateTarget)) fail('stateTarget', `returned no selector for ${variant.key}`);
      if (!EXPORT_PATH.test(variant.component ?? '')) fail('component', `returned no React export path for ${variant.key}`);
      for (const part of component.parts) {
        const present = partPresent(part, variant);
        if (typeof present !== 'boolean') fail(`${part.id}.when`, 'must return a boolean');
        if (!present) continue;
        const selector = selectorFor(part.selector, variant);
        if (typeof selector !== 'string' || !selector) fail(`${part.id}.selector`, `returned no selector for ${variant.key}`);
        if (part.node === 'INSTANCE') {
          const of = instanceOf(part, variant);
          if (ofProblem(of)) fail(`${part.id}.of`, `${of} for ${variant.key} ${FOUNDATIONS_PROBLEM}`);
          if (!isInstanceOf(of)) fail(`${part.id}.of`, `returned no <family>/<component> for ${variant.key}`);
          const values = instanceValues(part, variant);
          if (!isObject(values) || Object.values(values).some((value) => typeof value !== 'string')) fail(`${part.id}.values`, `returned no variant values for ${variant.key}`);
        }
        for (const { collection, mode } of part.modes ?? []) {
          const name = typeof mode === 'function' ? mode(variant) : mode;
          if (name !== undefined && (typeof name !== 'string' || !name)) fail(`${part.id}.modes`, `returned no ${collection} mode name for ${variant.key}`);
        }
        // A function that returns nothing would draw a frame without auto layout.
        if (typeof part.layout?.direction === 'function' && !DIRECTIONS.includes(part.layout.direction(variant))) fail(`${part.id}.layout.direction`, `returned no ${DIRECTIONS.join(' or ')} for ${variant.key}`);
        const sources = part.measureFrom?.(variant) ?? {};
        for (const [longhand, from] of Object.entries(sources)) {
          if (!partLonghands(part).includes(longhand)) fail(`${part.id}.measureFrom`, `${longhand} is not a bound longhand`);
          if (typeof from !== 'string' || !from) fail(`${part.id}.measureFrom`, `returned no selector for ${longhand} in ${variant.key}`);
        }
      }
    }
    (component.properties ?? []).forEach((property, index) => {
      const values = property.type === 'SLOT' && property.default?.values;
      for (let item = 0; values && item < property.default.count; item += 1) {
        const set = values(item);
        if (!isObject(set) || Object.values(set).some((value) => typeof value !== 'string')) fail(`properties[${index}].default.values`, `returned no variant values for item ${item}`);
      }
    });
    return {
      key: setKey(anatomy.family, component, sources.catalogRecord),
      family: anatomy.family,
      name: component.name,
      private: component.name.startsWith('.') || component.private === true,
      anatomy: component,
      axes,
      states: states.map(({ name }) => name),
      variants,
      defaultVariant,
    };
  });
}

/**
 * The `<family>/<component>` instance targets of resolved sets (parts and
 * instance-swap or slot properties) that name no resolved set. Lucide icons
 * are not records and are left out.
 * @param {ReturnType<typeof resolveAnatomy>} sets
 */
export function unknownInstanceTargets(sets) {
  const known = new Set(sets.map(({ family, name }) => `${family}/${name}`));
  const named = new Set();
  for (const { anatomy, variants } of sets) {
    for (const part of anatomy.parts) {
      if (part.node !== 'INSTANCE') continue;
      for (const variant of variants) if (partPresent(part, variant)) named.add(instanceOf(part, variant));
    }
    for (const property of anatomy.properties ?? []) {
      for (const of of [property.type === 'INSTANCE_SWAP' ? property.default : property.default?.instanceOf, ...(property.preferred ?? [])]) if (of) named.add(of);
    }
  }
  return [...named].filter((of) => !of.startsWith('lucide/') && !known.has(of)).sort();
}

/** Selector for a part or the state target in one variant. */
export function selectorFor(selector, variant) {
  return typeof selector === 'function' ? selector(variant) : selector;
}

/** Whether a part is drawn in a variant. */
export function partPresent(part, variant) {
  return part.when ? part.when(variant) : true;
}

/** What an INSTANCE part instances in a variant: `<family>/<component>` or `lucide/<icon>`. */
export function instanceOf(part, variant) {
  return typeof part.of === 'function' ? part.of(variant) : part.of;
}

/** Variant property values an INSTANCE part sets in a variant. */
export function instanceValues(part, variant) {
  return typeof part.values === 'function' ? part.values(variant) : part.values ?? {};
}

/** The glyph a Lucide INSTANCE part draws in a variant (`lucide-check`), or undefined for any other part. */
export function glyphName(part, variant) {
  if (part.node !== 'INSTANCE') return undefined;
  const of = instanceOf(part, variant);
  return of.startsWith('lucide/') ? `lucide-${of.slice('lucide/'.length)}` : undefined;
}

/** Explicit variable modes a part sets in a variant; a mode function that returns undefined sets none. */
export function partModes(part, variant) {
  return (part.modes ?? []).map(({ collection, mode }) => ({ collection, mode: typeof mode === 'function' ? mode(variant) : mode })).filter(({ mode }) => mode !== undefined);
}

/** The parts a component property references: one, or several for a BOOLEAN. */
export function propertyParts(property) {
  return Array.isArray(property.part) ? property.part : [property.part];
}

// The installed @muxui/react dependency, resolved as a consumer's type checker would.
const reactPackage = resolve(import.meta.dirname, '../node_modules/@muxui/react');

/**
 * The names of the sibling modules a declaration file imports or re-exports from in its top-level
 * import and export declarations (`./fields.js` is `fields`). The file is parsed, so a specifier that
 * only appears in a comment or a string is not one.
 */
export function importedModules(declarations) {
  const specifiers = parseAst(declarations, { lang: 'dts' }).body
    .filter(({ type }) => type === 'ImportDeclaration' || type === 'ExportNamedDeclaration' || type === 'ExportAllDeclaration')
    .map(({ source }) => source?.value);
  return [...new Set(specifiers.flatMap((specifier) => /^\.\/([\w-]+)\.js$/u.exec(specifier ?? '')?.slice(1) ?? []))];
}

/**
 * Load a family's catalog record, with its derived web.react API merged in as
 * the catalog compiles it, and the published prop types of the React package entry and of the modules it imports.
 */
export async function loadAnatomySources(anatomy) {
  const authored = parseJsonStrict(await readFile(resolve(repositoryRoot, `catalog/components/${anatomy.family}/artifact.json`), 'utf8'));
  const derived = await readFile(resolve(repositoryRoot, `packages/react/api/${anatomy.family}.json`), 'utf8')
    .then(parseJsonStrict, (error) => { if (error.code === 'ENOENT') return undefined; throw error; });
  const catalogRecord = derived === undefined ? authored : mergeDerivedApis(authored, { 'web.react': derived });
  const manifest = parseJsonStrict(await readFile(resolve(reactPackage, 'package.json'), 'utf8'));
  const typesPath = resolve(reactPackage, manifest.exports['.'].types);
  const entryTypes = await readFile(typesPath, 'utf8').catch(() => {
    throw new Error('MUXUI_FIGMA_COMPONENTS_REACT_UNGENERATED: run `pnpm generate --package @muxui/react` first');
  });
  // The entry names the declarations of the TypeScript modules it imports, so a shared alias such as
  // ControlSize is declared in one of them and not in the entry.
  const moduleTypes = await Promise.all(importedModules(entryTypes).map((name) => readFile(resolve(dirname(typesPath), `${name}.d.ts`), 'utf8')));
  return { catalogRecord, reactTypes: [entryTypes, ...moduleTypes].join('\n') };
}
