import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { canonicalJson } from '@muxui/schema';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { anatomies, recordFiles } from '../src/anatomy/index.mjs';
import {
  AnatomyError, glyphName, importedModules, loadAnatomySources, partLonghands, partModes, partPresent, repositoryRoot, resolveAnatomy, resolveAxes,
  unknownInstanceTargets, validateAnatomyShape,
} from '../src/anatomy.mjs';
import { structureFromSets } from '../src/library-snapshot.mjs';
import { loadTokenSource, sampleVariants } from '../src/measure.mjs';
import { compileComponentSpec } from '../src/spec.mjs';
import { catalogRecord, reactTypes, seededMeasurement, seedTokens, syntheticAnatomy, syntheticMeasurement } from './support.mjs';

// Flip to true once every catalog family has a record: the coverage test then fails on any gap.
const EVERY_FAMILY_HAS_A_RECORD = false;

const sources = { catalogRecord, reactTypes };
const isAnatomyError = (pattern) => (error) => error instanceof AnatomyError && pattern.test(error.message);
const rejects = (anatomy, pattern) => assert.throws(() => validateAnatomyShape(anatomy), isAnatomyError(pattern));
// The synthetic record with its one component changed.
const withComponent = (change) => {
  const anatomy = syntheticAnatomy();
  anatomy.components[0] = { ...anatomy.components[0], ...change(anatomy.components[0]) };
  return anatomy;
};
const resolveOne = (anatomy, record = catalogRecord) => resolveAnatomy(anatomy, { catalogRecord: record, reactTypes })[0];
// A child frame of the synthetic root that SLOT properties can reference.
const content = { id: 'content', parent: 'root', node: 'FRAME', selector: '.muxui-button__content', bind: [] };

test('anatomy validation names the family, component and field of each structural error', () => {
  validateAnatomyShape(syntheticAnatomy());
  rejects({ ...syntheticAnatomy(), family: 'Button' }, /Button\.family/u);
  rejects({ ...syntheticAnatomy(), components: [] }, /button\.components: must list at least one component/u);
  rejects({ ...syntheticAnatomy(), components: [syntheticAnatomy().components[0], syntheticAnatomy().components[0]] }, /button\.components: duplicate component Button/u);
  rejects(withComponent(() => ({ name: 'Tabs/Tab' })), /button\.components: Tabs\/Tab must be a component name/u);
  rejects(withComponent(() => ({ states: ['hovered'] })), /button\.Button\.states: must list the rest state rest/u);
  // The library may list the rest state after others (Input Tags); the default variant is still at rest, with no effect.
  const restLater = resolveOne(withComponent(() => ({ states: ['hovered', 'rest', 'disabled'], preview: [] })));
  assert.deepEqual(restLater.variants.slice(0, 3).map(({ state }) => state), ['hovered', 'rest', 'disabled']);
  assert.equal(restLater.defaultVariant.key, 'variant=primary,state=rest');
  assert.deepEqual(restLater.defaultVariant.effect, { pseudo: [], attributes: [], parts: [] });
  rejects(withComponent(({ parts }) => ({ parts: [{ ...parts[1] }, parts[0]] })), /button\.Button\.icon: the first part must be the root FRAME/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[2], parent: 'missing' }] })), /button\.Button\.label\.parent: missing must be declared before its children/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], parts[0]] })), /button\.Button\.parts\[1\]\.id: duplicate part root/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[2], bind: ['fill'] }] })), /button\.Button\.label\.bind: a TEXT part must bind text/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], of: 'check' }] })), /button\.Button\.icon\.of: an INSTANCE part names/u);
  // The family is the text before the first slash; a library component name may contain more.
  validateAnatomyShape(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], of: 'activity/Structural icon / muxui-activity__chevron' }] })));
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], of: 'Activity/Structural icon / chevron' }] })), /button\.Button\.icon\.of: an INSTANCE part names/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[2], of: 'lucide/x' }] })), /button\.Button\.label\.of: belongs to INSTANCE parts/u);
  rejects(withComponent(({ parts }) => ({ parts: [{ ...parts[0], bind: ['paint'] }] })), /button\.Button\.root\.bind: must list bind groups/u);
  rejects(withComponent(({ parts }) => ({ parts: [{ ...parts[0], modes: [{ collection: 'Icon colour' }] }] })), /button\.Button\.root\.modes/u);
  // The spec draws a transform as a frame's size and rotation, so only frames bind it.
  validateAnatomyShape(withComponent(({ parts }) => ({ parts: [{ ...parts[0], bind: [...parts[0].bind, 'transform'] }, ...parts.slice(1)] })));
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], bind: ['size', 'transform'] }, parts[2]] })), /button\.Button\.icon\.bind: only a FRAME part can bind transform/u);
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], parts[1], { ...parts[2], bind: ['text', 'transform'] }] })), /button\.Button\.label\.bind: only a FRAME part can bind transform/u);
});

test('states are a grammar of generator interactions and record semantics, targets and scenarios', () => {
  const state = (states, extra = {}) => withComponent(() => ({ states: ['rest', ...states], preview: [], ...extra }));
  // Compounds are listed as segments; their name joins them.
  const compound = resolveOne(state([['disabled', 'hovered'], ['hovered', 'focus-visible']]));
  assert.deepEqual(compound.states, ['rest', 'disabled-hovered', 'hovered-focus-visible']);
  const variant = compound.variants.find(({ key }) => key === 'variant=primary,state=disabled-hovered');
  assert.deepEqual([variant.props.disabled, variant.effect.pseudo, variant.effect.attributes], [true, ['hover'], ['data-muxui-state-hovered']]);
  assert.deepEqual(compound.variants.find(({ state: name }) => name === 'hovered-focus-visible').effect.pseudo, ['hover', 'focus', 'focus-visible']);
  // The rest state has no effect and need not be a catalog state; Tab names it `default`.
  const rest = resolveOne(withComponent(() => ({ rest: 'default', states: ['default', 'hovered'], preview: [] })));
  assert.deepEqual(rest.variants[0].effect, { pseudo: [], attributes: [], parts: [] });
  // A target moves the interaction; a part effect adds attributes to a named part.
  const targeted = resolveOne(state([['field', 'hovered'], 'pressed'], { targets: { field: '.muxui-button__label' }, partEffects: { pressed: [{ part: 'icon', attributes: ['data-muxui-motion-pressed'] }] } }));
  assert.equal(targeted.variants.find(({ state: name }) => name === 'field-hovered').stateTarget, '.muxui-button__label');
  assert.deepEqual(targeted.variants.find(({ state: name }) => name === 'pressed').effect.parts, [{ part: 'icon', attributes: ['data-muxui-motion-pressed'] }]);
  // A set without states has no State property and no state target.
  const stateless = resolveOne(withComponent(() => ({ states: undefined, rest: undefined, semantics: undefined, stateTarget: undefined, preview: [] })));
  assert.deepEqual([stateless.states, stateless.variants.map(({ key, stateTarget }) => [key, stateTarget])], [[], [['variant=primary', undefined], ['variant=ghost', undefined]]]);

  rejects(state(['hover']), /button\.Button\.states\[1\]: hover is not an interaction \(hovered, pressed, focus-visible, focused\)/u);
  rejects(state(['focus-visible-hovered']), /focus-visible-hovered is not an interaction/u);
  rejects(state([['hovered', 'hovered']]), /states\[1\]: repeats a segment/u);
  rejects(state(['hovered', 'hovered']), /states\[2\]: duplicate state hovered/u);
  rejects(state([['field', 'disabled']], { targets: { field: '.x' } }), /a target segment needs an interaction/u);
  rejects(state([], { semantics: { focused: {} } }), /focused is defined twice/u);
  rejects(state([], { partEffects: { pressed: [{ part: 'missing', attributes: ['data-x'] }] } }), /partEffects\.pressed: must list \{ part, attributes \}/u);
  rejects(withComponent(() => ({ states: undefined, rest: undefined, stateTarget: undefined })), /button\.Button\.semantics: needs states/u);
  // A compound lists semantics and scenarios, then the target, then interactions.
  validateAnatomyShape(state([['disabled', 'field', 'hovered'], ['checked', 'disabled', 'pressed']], { targets: { field: '.x' }, scenarios: { checked: {} } }));
  rejects(state([['hovered', 'disabled']]), /states\[1\]: hovered-disabled must list semantics and scenarios first, then the target, then interactions/u);
  rejects(state([['field', 'disabled', 'hovered']], { targets: { field: '.x' } }), /states\[1\]: field-disabled-hovered must list semantics/u);
  rejects(state([['hovered', 'field']], { targets: { field: '.x' } }), /states\[1\]: hovered-field must list semantics/u);
  // Semantic segments must be catalog states; `invalid` is not one of the synthetic Button's.
  assert.throws(() => resolveOne(state(['invalid'], { semantics: { invalid: { invalid: true } } })), isAnatomyError(/button\.Button\.semantics\.invalid: is not in the catalog record's states \(idle, disabled\)/u));
});

test('variant and component property names are unique, designer-facing, and reference the right part kind', () => {
  const property = (properties, change = {}) => withComponent(({ parts }) => ({ parts: [...parts, content], properties, ...change }));
  validateAnatomyShape(property([{ name: 'Label', type: 'TEXT', part: 'label' }, { name: 'Show icon', type: 'BOOLEAN', part: 'icon', default: true }, { name: 'Icon', type: 'INSTANCE_SWAP', part: 'icon', default: 'lucide/check', preferred: ['lucide/x'] }]));
  rejects(property([{ name: 'Variant', type: 'TEXT', part: 'label' }]), /properties\[0\]\.name: Variant is also axes\[0\]/u);
  rejects(property([{ name: 'State', type: 'BOOLEAN', part: 'icon', default: true }]), /State is also states/u);
  rejects(property([{ name: 'Label', type: 'TEXT', part: 'label' }, { name: 'Label', type: 'BOOLEAN', part: 'icon', default: true }]), /properties\[1\]\.name: Label is also properties\[0\]\.name/u);
  rejects(property([{ name: 'muxui-sidebar__header', type: 'SLOT', part: 'root' }]), /muxui-sidebar__header reads as a CSS class/u);
  rejects(property([{ name: 'leading-icon', type: 'BOOLEAN', part: 'icon', default: true }]), /leading-icon reads as a CSS class/u);
  rejects(property([{ name: 'presentation', type: 'SLOT', part: 'root' }]), /presentation is an ARIA role/u);
  rejects(property([{ name: 'Label#1:50', type: 'TEXT', part: 'label' }]), /must not contain #/u);
  rejects(property([{ name: 'Label', type: 'TEXT', part: 'content' }]), /a TEXT property references a TEXT part/u);
  // The applier builds properties on child layers only.
  rejects(property([{ name: 'Content', type: 'SLOT', part: 'root' }]), /properties\[0\]\.part: root is the root, which the applier does not build properties on/u);
  rejects(property([{ name: 'Show', type: 'BOOLEAN', part: 'root', default: true }]), /properties\[0\]\.part: root is the root/u);
  rejects(property([{ name: 'Icon', type: 'INSTANCE_SWAP', part: 'label', default: 'lucide/x' }]), /an INSTANCE_SWAP property references an INSTANCE part/u);
  rejects(property([{ name: 'Show', type: 'BOOLEAN', part: 'icon' }]), /a BOOLEAN property needs a boolean default/u);
  rejects(property([{ name: 'Content', type: 'SLOT', part: 'content', default: { instanceOf: 'button/Button', count: 0 } }]), /slot content is \{ instanceOf, count, values\?\(index\) \}/u);
  rejects(property([{ name: 'Content', type: 'SLOT', part: 'content' }, { name: 'More', type: 'SLOT', part: 'content' }]), /content already references a SLOT property/u);
  rejects(property([{ name: 'Label', type: 'TEXT', part: 'label', preferred: ['lucide/x'] }]), /only instance swaps and slots take preferred values/u);
  rejects(withComponent(({ axes }) => ({ axes: [...axes, { name: 'tab', values: { a: {}, b: {} } }] })), /axes\[1\]: tab is an ARIA role/u);
});

test('a fixture may render a compound part or a component per variant, and a BOOLEAN may show several layers', () => {
  // `Input.Root` reads its prop values from InputRootProps.
  const types = `${reactTypes}\nexport interface ButtonRootProps { variant?: 'primary' | 'ghost' | 'danger'; }`;
  const compound = resolveAnatomy(withComponent(() => ({ component: 'Button.Root', preview: [] })), { catalogRecord, reactTypes: types })[0];
  assert.deepEqual([compound.axes[0].values, compound.variants[0].component], [['primary', 'ghost', 'danger'], 'Button.Root']);
  rejects(withComponent(() => ({ component: 'button' })), /button\.Button\.component: must name the React export/u);
  rejects(withComponent(() => ({ portal: 'yes' })), /button\.Button\.portal: must be a boolean/u);
  // A per-variant component needs a derived API for its axes' values.
  const perVariant = withComponent(() => ({ component: (variant) => (variant.axes.variant === 'ghost' ? 'Button.Ghost' : 'Button'), preview: [] }));
  assert.throws(() => resolveOne(perVariant), isAnatomyError(/axes\.variant: the per-variant component's props\.variant has no finite string values/u));
  const derived = structuredClone(catalogRecord);
  derived.bindings['web.react'].api.propDetails = { variant: { enum: ['primary', 'ghost'] } };
  assert.deepEqual(resolveOne(perVariant, derived).variants.map(({ key, component }) => `${key} ${component}`).slice(3, 5), ['variant=primary,state=disabled Button', 'variant=ghost,state=rest Button.Ghost']);
  // A mode function may set no mode in a variant.
  const moded = resolveOne(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], modes: [{ collection: 'Colour', mode: (variant) => (variant.axes.variant === 'ghost' ? 'Dark' : undefined) }] }, parts[2]] })));
  assert.deepEqual(moded.variants.map((variant) => partModes(moded.anatomy.parts[1], variant).length), [0, 0, 0, 0, 1, 1, 1, 1]);
  // One BOOLEAN shows and hides two layers; other property types name one part.
  const shown = withComponent(({ parts }) => ({ parts: [...parts, content], properties: [{ name: 'Show icon', type: 'BOOLEAN', part: ['icon', 'content'], default: true }] }));
  validateAnatomyShape(shown);
  rejects(withComponent(({ parts }) => ({ parts: [...parts, content], properties: [{ name: 'Label', type: 'TEXT', part: ['label', 'label'] }] })), /properties\[0\]\.part: only a BOOLEAN names several parts/u);
  rejects(withComponent(({ parts }) => ({ parts: [...parts, content], properties: [{ name: 'Show', type: 'BOOLEAN', part: ['icon', 'icon'], default: true }] })), /properties\[0\]\.part: icon already references a BOOLEAN property/u);
  // A margin wrapper pads by its element's margins, so it binds margin and has auto layout.
  const margin = (layout, bind = ['margin']) => withComponent(({ parts }) => ({ parts: [...parts, { ...content, bind, layout }] }));
  validateAnatomyShape(margin({ direction: 'VERTICAL', marginAsPadding: true }));
  rejects(margin({ direction: 'VERTICAL', marginAsPadding: true }, []), /content\.layout\.marginAsPadding: must be true on an auto-layout frame that binds margin/u);
  rejects(margin({ marginAsPadding: true }), /content\.layout\.marginAsPadding/u);
  // A direction is HORIZONTAL or VERTICAL in every variant; a function returning nothing fails rather than drawing a frame without auto layout.
  rejects(margin({ direction: 'ROW' }), /content\.layout\.direction: must be HORIZONTAL or VERTICAL, or a function of the variant/u);
  const directed = (direction) => resolveOne(withComponent(({ parts }) => ({ parts: [...parts, { ...content, layout: { direction } }], preview: [] })));
  assert.equal(directed((variant) => (variant.axes.variant === 'ghost' ? 'VERTICAL' : 'HORIZONTAL')).variants.length, 8);
  assert.throws(() => directed((variant) => (variant.axes.variant === 'ghost' ? 'VERTICAL' : undefined)), isAnatomyError(/content\.layout\.direction: returned no HORIZONTAL or VERTICAL for variant=primary,state=rest/u));
});

test('axes come from the catalog record and its derived API or React types, named and narrowed by the record', () => {
  const component = syntheticAnatomy().components[0];
  const axes = (axisSpecs, record = catalogRecord, types = reactTypes) => resolveAxes('button', { ...component, axes: axisSpecs }, { catalogRecord: record, reactTypes: types });
  const axisError = (axisSpecs, pattern, record, types) => assert.throws(() => axes(axisSpecs, record, types), isAnatomyError(pattern));
  assert.deepEqual(axes(['variant']), [{ key: 'variant', prop: 'variant', name: 'Variant', values: ['primary', 'ghost'], default: 'primary' }]);
  // A Figma name and a value subset in the record's order; the catalog default stays the default and must be listed.
  assert.deepEqual(axes([{ prop: 'variant', name: 'Kind', values: ['ghost', 'primary'] }]), [{ key: 'variant', prop: 'variant', name: 'Kind', values: ['ghost', 'primary'], default: 'primary' }]);
  assert.equal(axes([{ prop: 'variant', values: ['ghost', 'primary'], default: 'primary' }])[0].default, 'primary');
  axisError([{ prop: 'variant', name: 'Kind', values: ['ghost'] }], /button\.Button\.axes\.variant\.values: must include the catalog default primary/u);
  // A library default other than React's is a defaultVariant exception, never a record default.
  axisError([{ prop: 'variant', values: ['ghost', 'primary'], default: 'ghost' }], /button\.Button\.axes\.variant\.default: ghost differs from the catalog default primary/u);
  // A record axis maps its values to fixture props and is keyed by its lower-case name; `default` names another default.
  assert.deepEqual(axes([{ name: 'Show label', values: { false: {}, true: { label: 'Label' } } }]), [{ key: 'show-label', name: 'Show label', values: ['false', 'true'], default: 'false', props: { false: {}, true: { label: 'Label' } } }]);
  assert.equal(axes([{ name: 'Show label', values: { false: {}, true: { label: 'Label' } }, default: 'true' }])[0].default, 'true');
  axisError(['size'], /button\.Button\.axes\.size: is not a web\.react prop in the catalog record/u);
  axisError([{ prop: 'variant', values: ['primary', 'danger'] }], /button\.Button\.axes\.variant\.values: danger is not a React value/u);
  axisError(['variant', { name: 'Variant', values: { a: {}, b: {} } }], /button\.Button\.axes: two axes share the key variant/u);
  axisError(['variant'], /catalog default primary is not a React value/u, catalogRecord, reactTypes.replace("'ghost'", "'other'").replace("'primary' | ", ''));
  axisError(['variant'], /button\.family: catalog record id must be muxui:component:button/u, { ...catalogRecord, id: 'muxui:component:link' });
  // A derived API (Decision 0031) supplies the finite values; the React types are not read for it.
  const derivedRecord = structuredClone(catalogRecord);
  derivedRecord.bindings['web.react'].api.propDetails = { variant: { type: { kind: 'union', members: [] }, required: false, enum: ['ghost', 'primary', 'danger'] } };
  assert.deepEqual(axes(['variant'], derivedRecord, '')[0].values, ['primary', 'ghost', 'danger']);
  derivedRecord.bindings['web.react'].api.propDetails.variant.enum = [true, false];
  axisError(['variant'], /ButtonProps\.variant has no finite string values in its derived API/u, derivedRecord);
  // Keys and names follow the declared axis order, then the state.
  const { variants } = resolveOne(withComponent(() => ({ axes: ['variant', { name: 'Selected', values: { false: {}, true: { selected: true } } }], preview: [] })));
  assert.deepEqual(variants.slice(0, 2).map(({ key, name, props }) => [key, name, props.selected]), [
    ['variant=primary,selected=false,state=rest', 'Variant=primary, Selected=false, State=rest', undefined],
    ['variant=primary,selected=false,state=hovered', 'Variant=primary, Selected=false, State=hovered', undefined],
  ]);
});

test('an axis the catalog states no default for leads with the record\'s default, and never restates a catalog default', () => {
  // Checkbox inherits its size from a CheckboxGroup, so its derived API has none.
  const inherited = structuredClone(catalogRecord);
  delete inherited.bindings['web.react'].api.defaults.variant;
  const component = syntheticAnatomy().components[0];
  const axes = (spec, record = inherited) => resolveAxes('button', { ...component, axes: [spec] }, { catalogRecord: record, reactTypes });
  const error = (spec, pattern, record) => assert.throws(() => axes(spec, record), isAnatomyError(pattern));
  assert.deepEqual(axes({ prop: 'variant', default: 'ghost' })[0].values, ['ghost', 'primary']);
  assert.equal(axes({ prop: 'variant', values: ['primary', 'ghost'], default: 'ghost' })[0].default, 'ghost');
  error('variant', /button\.Button\.axes\.variant: has no string default in the catalog record or the anatomy/u);
  error({ prop: 'variant', default: 'danger' }, /button\.Button\.axes\.variant: anatomy default danger is not a React value/u);
  error({ prop: 'variant', default: 'ghost' }, /button\.Button\.axes\.variant\.default: restates a default the catalog record states/u, catalogRecord);
  rejects(withComponent(() => ({ axes: [{ prop: 'variant', default: 'danger', values: ['ghost'] }] })), /axes\[0\]\.default: must be a string, and one of values when both are given/u);
  rejects(withComponent(() => ({ axes: [{ name: 'Selected', values: { false: {}, true: {} }, default: 'maybe' }] })), /axes\[0\]\.default: must be one of the record axis values/u);
  // The set's default variant has every axis at its default, in the rest state; an exclude may not remove it.
  const set = resolveOne(withComponent(() => ({ axes: [{ prop: 'variant', values: ['ghost', 'primary'] }], preview: [] })));
  assert.equal(set.defaultVariant.key, 'variant=primary,state=rest');
  assert.throws(() => resolveOne(withComponent(() => ({ exclude: (variant) => variant.axes.variant === 'primary', preview: [] }))), isAnatomyError(/button\.Button\.exclude: excludes the default variant/u));
});

test('instance parts name a record\'s component or a Lucide icon, and glyph names follow the icon', () => {
  const resolved = resolveOne(syntheticAnatomy());
  const icon = resolved.anatomy.parts[1];
  assert.equal(glyphName(icon, resolved.variants[0]), 'lucide-check');
  const nested = withComponent(({ parts }) => ({
    parts: [parts[0], { ...parts[1], of: (variant) => (variant.axes.variant === 'ghost' ? 'tag-group/Tag' : 'button/Button'), values: { State: 'idle' } }, content],
    properties: [{ name: 'Content', type: 'SLOT', part: 'content', default: { instanceOf: 'tabs/Tab', count: 2, values: (index) => ({ Selected: String(index === 0) }) } }],
  }));
  const set = resolveOne(nested);
  assert.equal(glyphName(set.anatomy.parts[1], set.variants[0]), undefined);
  assert.deepEqual(unknownInstanceTargets([set]), ['tabs/Tab', 'tag-group/Tag']);
  // Foundations helpers are named only in the library snapshot: the applier cannot build them, so no record may instance one.
  const helper = 'foundations/Icon / muxui-button__icon';
  const foundations = /names a Foundations helper, which the applier cannot build yet/u;
  rejects(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], of: helper }] })), /button\.Button\.icon\.of: foundations\/Icon .* names a Foundations helper/u);
  assert.throws(() => resolveOne(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], of: (variant) => (variant.axes.variant === 'ghost' ? helper : 'lucide/check') }] }))), isAnatomyError(/button\.Button\.icon\.of: foundations\/Icon .* for variant=ghost,state=rest names a Foundations helper/u));
  const property = (properties) => withComponent(({ parts }) => ({ parts: [...parts, content], properties }));
  rejects(property([{ name: 'Icon', type: 'INSTANCE_SWAP', part: 'icon', default: helper }]), foundations);
  rejects(property([{ name: 'Icon', type: 'INSTANCE_SWAP', part: 'icon', default: 'lucide/check', preferred: ['lucide/x', helper] }]), foundations);
  rejects(property([{ name: 'Content', type: 'SLOT', part: 'content', default: { instanceOf: helper, count: 1 } }]), foundations);
  assert.throws(() => resolveOne(withComponent(({ parts }) => ({ parts: [parts[0], { ...parts[1], values: () => ({ State: 1 }) }] }))), isAnatomyError(/button\.Button\.icon\.values: returned no variant values/u));
});

test('the modules a declaration file imports are read from its declarations, not from text that only looks like one', () => {
  const declarations = [
    "import type * as React from 'react';",
    "import type { ControlSize } from './fields.js';",
    "export { Button } from './button.js';",
    "export type { TabsProps } from './collections-types.js';",
    "export * from './overlays.js';",
    "import { reactCompatibility } from './compatibility.mjs';",
    // Negative controls: a specifier in a comment, a block comment, and a string is not an import.
    "/** Example: import X from './example-only.js'; */",
    "// export * from './comment-only.js';",
    "export const note = \"import X from './string-only.js'\";",
  ].join('\n');
  assert.deepEqual(importedModules(declarations), ['fields', 'button', 'collections-types', 'overlays']);
});

const resolvedSets = [];
for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));

// Every record resolved above; parity.test.mjs compares their axes and variant counts with the library.
test('every record validates against the canonical catalog and generated React types', () => {
  assert.deepEqual(unknownInstanceTargets(resolvedSets), []);
  // TagGroup previews the story's default, a tag without the remove action.
  const tagGroup = resolvedSets.find(({ key }) => key === 'tag-group');
  const remove = tagGroup.anatomy.parts.find(({ id }) => id === 'remove');
  assert.deepEqual(tagGroup.anatomy.preview.map((key) => partPresent(remove, tagGroup.variants.find((variant) => variant.key === key))), Array(5).fill(false));
});

test('the test samples measure states away from the base combination', () => {
  const sampled = (key) => sampleVariants(resolvedSets.find((set) => set.key === key)).variants.map((variant) => variant.key);
  for (const [key, expected] of [
    ['button', ['variant=danger,size=md,state=hovered', 'variant=danger-neutral,size=md,state=pressed', 'variant=inverse,size=md,state=disabled']],
    ['checkbox', ['size=md,value=indeterminate,state=hovered']],
    ['switch', ['size=md,selected=true,state=pressed']],
  ]) {
    for (const variant of expected) assert.ok(sampled(key).includes(variant), `${key} samples ${variant}`);
  }
});

test('every catalog family has an anatomy record, and every record file names a catalog family', async () => {
  const families = (await readdir(resolve(repositoryRoot, 'catalog/components'), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name);
  const recorded = (await recordFiles()).map((file) => file.replace(/\.mjs$/u, ''));
  assert.deepEqual(recorded.filter((family) => !families.includes(family)), []);
  const missing = families.filter((family) => !recorded.includes(family));
  await test(`${missing.length} of ${families.length} catalog families have no record`, { todo: !EVERY_FAMILY_HAS_A_RECORD && missing.length > 0 }, () => {
    assert.deepEqual(missing, []);
  });
});

/*
 * The port to spec format v2 kept the v1 records' output; Button, Checkbox,
 * Switch and TextField have since been reshaped toward the library, and the
 * check stands for the records not yet reshaped (delete it with them). The
 * fixture holds, per variant, a digest of the compiled spec variant (from a
 * seeded measurement) and of what measurement does (fixture props, state
 * target, forced pseudo-classes and attributes, and each present part's
 * selector, pseudo-element, longhands, measureFrom and glyph). The seed binds
 * stand-in tokens, so the digests do not follow the theme. It was recorded
 * from the v1 generator at 12ad22c0 (its spec compiler patched only to take
 * the export with stand-ins), whose harness first reproduced the digests
 * recorded before the port. V2 output is put back into v1 names before
 * hashing; the only renames are the generator's interaction `hovered`, which
 * v1 called `hover`.
 */
test('the records not yet reshaped plan exactly what v1 planned', async () => {
  const recorded = JSON.parse(await readFile(new URL('fixtures/anatomy-v1-plan.json', import.meta.url), 'utf8'));
  const unchanged = resolvedSets.filter(({ key }) => Object.hasOwn(recorded.sets, key));
  const toV1 = (value) => {
    if (typeof value === 'string') return value.replace(/(^|[,/])state=hovered(?=,|$)/gu, '$1state=hover').replace(/(^|, )State=hovered(?=,|$)/gu, '$1State=hover');
    if (Array.isArray(value)) return value.map(toV1);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toV1(item)]));
    return value;
  };
  const statesToV1 = (properties) => properties.map(({ name, values }) => ({ name, values: name === 'State' ? values.map((value) => (value === 'hovered' ? 'hover' : value)) : values }));
  const digest = (value) => createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 16);
  const { source } = await loadTokenSource();
  const { exported, ids } = seedTokens(compileFigmaExport({ source }));
  const measurements = unchanged.map(({ key, anatomy, variants }) => seededMeasurement({
    family: key,
    variants,
    seed: (variant) => toV1(variant.key),
    parts: anatomy.parts.map((part) => ({ part, longhands: partLonghands(part), present: (variant) => partPresent(part, variant), text: part.node === 'TEXT', glyph: (variant) => glyphName(part, variant) })),
  }, ids));
  const spec = compileComponentSpec({ resolvedSets: unchanged, measurements, source, exported });
  assert.deepEqual(spec.glyphs.map(({ id }) => id), recorded.glyphs);
  const plan = ({ anatomy }, variant) => ({
    fixture: variant.props,
    stateTarget: variant.stateTarget,
    pseudo: variant.effect.pseudo,
    attributes: variant.effect.attributes,
    parts: anatomy.parts.filter((part) => partPresent(part, variant)).map((part) => ({
      id: part.id, selector: typeof part.selector === 'function' ? part.selector(variant) : part.selector, pseudo: part.pseudo ?? null, longhands: partLonghands(part),
      measureFrom: part.measureFrom?.(variant) ?? {}, glyph: glyphName(part, variant) ?? null,
    })),
  });
  const actual = Object.fromEntries(unchanged.map((resolved, index) => {
    const set = spec.families[index];
    return [set.family, {
      id: set.id,
      name: set.name,
      properties: statesToV1(set.properties),
      preview: toV1(set.preview),
      coverage: digest(spec.coverage[set.family]),
      variants: Object.fromEntries(set.variants.map((compiled, position) => [toV1(compiled.key), digest({ compiled: toV1(compiled), plan: plan(resolved, resolved.variants[position]) })])),
    }];
  }));
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(recorded.sets).sort());
  for (const [family, { variants: expectedVariants, ...expectedSet }] of Object.entries(recorded.sets)) {
    const { variants, ...set } = actual[family];
    assert.deepEqual(set, expectedSet, `${family} set`);
    const differing = Object.keys(expectedVariants).filter((key) => variants[key] !== expectedVariants[key]);
    assert.deepEqual([Object.keys(variants), differing], [Object.keys(expectedVariants), []], `${family} variants`);
  }
});

test('records import no snapshot and no other group\'s shared helpers', async () => {
  const { groupOf } = await import('../src/library-exceptions/groups.mjs');
  const folder = new URL('../src/anatomy/', import.meta.url);
  const files = [
    ...(await readdir(folder)).filter((file) => file.endsWith('.mjs')),
    ...(await readdir(new URL('shared/', folder))).filter((file) => file.endsWith('.mjs')).map((file) => `shared/${file}`),
  ];
  const problems = [];
  for (const file of files) {
    // A record's group is its family's; a shared helper's is its file name, and common.mjs serves every group.
    const group = file.startsWith('shared/') ? file.slice('shared/'.length, -'.mjs'.length) : groupOf(file.slice(0, -'.mjs'.length));
    const text = await readFile(new URL(file, folder), 'utf8');
    for (const [, specifier] of text.matchAll(/(?:from|import\()\s*'([^']+)'/gu)) {
      const helper = /(?:^|\/)shared\/([a-z-]+)\.mjs$/u.exec(specifier)?.[1] ?? (file.startsWith('shared/') && /^\.\/([a-z-]+)\.mjs$/u.exec(specifier)?.[1]);
      if (/library-structure|library-snapshot|fixtures\//u.test(specifier)) problems.push(`${file} imports the library snapshot (${specifier})`);
      else if (helper && helper !== 'common' && helper !== group) problems.push(`${file} imports the ${helper} group's helpers`);
    }
  }
  assert.deepEqual(problems, []);
});

test('a record axis of one value plans a component set of one variant, as the library draws Group and Tooltip', async () => {
  rejects(withComponent(() => ({ axes: [{ name: 'Default', values: {} }] })), /axes\[0\]\.values: a record axis must map at least one value to fixture props/u);
  const set = resolveOne(withComponent(() => ({ axes: [{ name: 'Default', values: { Default: {} } }], states: undefined, rest: undefined, semantics: undefined, stateTarget: undefined, preview: ['default=Default'] })));
  assert.deepEqual(set.variants.map(({ key, name }) => [key, name]), [['default=Default', 'Default=Default']]);
  const [structure] = structureFromSets([set]).families.button;
  assert.deepEqual([structure.kind, structure.variantCount, structure.defaultVariant, structure.variantProperties], ['set', 1, 'Default=Default', [{ name: 'Default', values: ['Default'] }]]);
  const { source } = await loadTokenSource();
  const exported = compileFigmaExport({ source });
  const spec = compileComponentSpec({ resolvedSets: [set], measurements: [syntheticMeasurement(set)], source, exported });
  // batches.mjs plans a standalone component only for a set without variant properties.
  assert.equal(spec.families[0].properties.length, 1);
});

test('statePosition puts the State property among the variant properties, as MultiSelect\'s library set does', async () => {
  rejects(withComponent(() => ({ statePosition: 2 })), /button\.Button\.statePosition: must be an index among the variant properties, 0 to 1/u);
  rejects(withComponent(() => ({ statePosition: 0, states: undefined, rest: undefined, semantics: undefined, stateTarget: undefined })), /button\.Button\.statePosition: needs states/u);
  const set = resolveOne(withComponent(() => ({ statePosition: 0, preview: [] })));
  assert.deepEqual([set.variants[0].key, set.variants[0].name], ['state=rest,variant=primary', 'State=rest, Variant=primary']);
  assert.deepEqual(structureFromSets([set]).families.button[0].variantProperties.map(({ name }) => name), ['State', 'Variant']);
  const { source } = await loadTokenSource();
  const spec = compileComponentSpec({ resolvedSets: [set], measurements: [syntheticMeasurement(set)], source, exported: compileFigmaExport({ source }) });
  assert.deepEqual(spec.families[0].properties.map(({ name }) => name), ['State', 'Variant']);
});

test('a record axis lists its values in `order` when JavaScript would reorder them', () => {
  // select-native's NativeSize: an integer key comes first in an object whatever its place.
  const values = { sm: {}, md: {}, 3: { size: 3 } };
  assert.deepEqual(Object.keys(values), ['3', 'sm', 'md']);
  const set = resolveOne(withComponent(() => ({ axes: [{ name: 'Native size', values, order: ['sm', 'md', '3'] }], preview: [] })));
  assert.deepEqual([set.variants.filter(({ state }) => state === 'rest').map(({ axes }) => axes['native-size']), set.defaultVariant.axes['native-size']], [['sm', 'md', '3'], 'sm']);
  for (const order of [['sm', 'md'], ['sm', 'md', '3', 'sm'], ['sm', 'md', 'lg']]) {
    rejects(withComponent(() => ({ axes: [{ name: 'Native size', values, order }] })), /axes\[0\]\.order: must list each record axis value once/u);
  }
});

test('a component the library leaves unpublished without a leading dot is private by declaration', async () => {
  rejects(withComponent(() => ({ private: false })), /button\.components: Button\.private must be true, and only on a name without a leading \./u);
  rejects(withComponent(() => ({ name: '.Button', private: true })), /\.Button\.private must be true, and only on a name without a leading \./u);
  const set = resolveOne(withComponent(() => ({ private: true, preview: [] })));
  assert.equal(set.private, true);
  assert.equal(structureFromSets([set]).families.button[0].private, true);
  const { source } = await loadTokenSource();
  const spec = compileComponentSpec({ resolvedSets: [set], measurements: [syntheticMeasurement(set)], source, exported: compileFigmaExport({ source }) });
  assert.equal(spec.families[0].private, true);
  assert.equal(resolveOne(withComponent(() => ({ preview: [] }))).private, false);
});
