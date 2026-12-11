import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson } from '@muxui/schema';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { resolveAnatomy } from '../src/anatomy.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { bindingCoverageErrors, compileComponentSpec } from '../src/spec.mjs';
import { catalogRecord, reactTypes, syntheticAnatomy, syntheticMeasurement } from './support.mjs';

const { source } = await loadTokenSource();
// Compiled once: the export takes about a second, and every spec here shares it.
const exported = compileFigmaExport({ source });
const [resolved] = resolveAnatomy(syntheticAnatomy(), { catalogRecord, reactTypes });
const measurement = syntheticMeasurement(resolved);
const spec = compileComponentSpec({ resolvedSets: [resolved], measurements: [measurement], source, exported });

function reorderKeys(value) {
  if (Array.isArray(value)) return value.map(reorderKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorderKeys(item)]));
}

test('the spec is deterministic and independent of measurement key order', () => {
  const again = compileComponentSpec({ resolvedSets: [resolved], measurements: [reorderKeys(measurement)], source, exported });
  assert.equal(canonicalJson(again), canonicalJson(spec));
  assert.match(spec.provenance.specDigest, /^sha256:[0-9a-f]{64}$/u);
  assert.doesNotMatch(JSON.stringify(spec), /20\d\d-\d\d-\d\dT/u);
});

test('the spec binds by token ID and reports every literal, derived, or lossy field', () => {
  const [family] = spec.families;
  assert.deepEqual(family.properties, [{ name: 'Variant', values: ['primary', 'ghost'] }, { name: 'State', values: ['rest', 'hovered', 'focus-visible', 'disabled'] }]);
  const node = (key) => family.variants.find((variant) => variant.key === key).node;
  assert.deepEqual(node('variant=primary,state=rest').fills, [{ token: 'semantic.selection.track' }]);
  assert.deepEqual(node('variant=primary,state=rest').effects, { style: 'semantic.elevation.control' });
  // Figma paint order: the CSS top layer (the 2px inner ring) comes last.
  assert.deepEqual(node('variant=primary,state=focus-visible').effects.map(({ spread, color }) => [spread, color.token]), [[4, 'semantic.focus.ring'], [2, 'semantic.focus.inner']]);
  // A fill-less ring becomes outset stroke frames, one 2px band per layer.
  const ghostFocus = node('variant=ghost,state=focus-visible');
  assert.equal(ghostFocus.effects, undefined);
  assert.deepEqual(ghostFocus.children.filter(({ name }) => name === 'focus-ring').map(({ layout, strokes, strokeWeights, radius }) => [layout.placement, layout.outset, strokes[0].token, strokeWeights.top, radius.value]), [['outset', 2, 'semantic.focus.inner', 2, 10], ['outset', 4, 'semantic.focus.ring', 2, 12]]);
  const hover = node('variant=ghost,state=hovered');
  assert.deepEqual([hover.fills, hover.children[0].fills, hover.children[0].opacity], [[], [{ token: 'semantic.surface.strong' }], { value: 0.08 }]);
  // Opacity carries on every part kind, text included.
  const disabled = node('variant=primary,state=disabled');
  assert.deepEqual([disabled.opacity, disabled.children.find(({ part }) => part === 'label').opacity], [{ value: 0.45 }, { value: 0.45 }]);
  assert.equal(node('variant=primary,state=rest').children.find(({ part }) => part === 'label').opacity, undefined);
  assert.deepEqual(bindingCoverageErrors(spec), []);
  const exceptions = spec.coverage.button.exceptions.map(({ part, field, status }) => `${part} ${field} ${status}`);
  assert.ok(exceptions.includes('root opacity literal'));
  assert.ok(exceptions.includes('root paddingTop derived'));
  assert.ok(exceptions.includes('label text.lineHeight literal'));
  // A line-height token is a pixel length: the label takes its value as a literal that names the token, since the applier binds no variable.
  const tokenLine = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'label' && longhand === 'line-height'
    ? { kind: 'token', token: 'semantic.typography.label-m-line-height', rule: '.muxui-button__label' } : undefined));
  const tokenLineSpec = compileComponentSpec({ resolvedSets: [resolved], measurements: [tokenLine], source, exported });
  const tokenLabel = tokenLineSpec.families[0].variants[0].node.children.find(({ part }) => part === 'label');
  assert.deepEqual(tokenLabel.text.lineHeight, { unit: 'PIXELS', value: 24 });
  assert.deepEqual(tokenLineSpec.coverage.button.exceptions.filter(({ part, field }) => part === 'label' && field === 'text.lineHeight').map(({ status, value }) => [status, value]), [['literal', 'semantic.typography.label-m-line-height']]);
  assert.ok(exceptions.includes('label opacity literal'));
  assert.ok(exceptions.includes('icon width literal'));

  // An unbound painted colour fails binding coverage; a mode difference fails compilation.
  const literalFill = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'background-color' && variant.axes.variant === 'primary'
    ? { kind: 'literal', value: 'red', computed: 'rgb(255, 0, 0)', rule: '.muxui-button' } : undefined));
  assert.deepEqual(bindingCoverageErrors(compileComponentSpec({ resolvedSets: [resolved], measurements: [literalFill], source, exported })).map(({ part, field }) => `${part} ${field}`), ['root fills']);
  // A part measured on its parent's element does not repeat the parent's layer opacity.
  const shared = syntheticAnatomy();
  shared.components[0].parts[2] = { ...shared.components[0].parts[2], selector: '.muxui-button' };
  const [sharedResolved] = resolveAnatomy(shared, { catalogRecord, reactTypes });
  const sharedSpec = compileComponentSpec({ resolvedSets: [sharedResolved], measurements: [syntheticMeasurement(sharedResolved)], source, exported });
  const sharedLabel = sharedSpec.families[0].variants.find(({ key }) => key === 'variant=primary,state=disabled').node.children.find(({ part }) => part === 'label');
  assert.equal(sharedLabel.opacity, undefined);
  assert.ok(sharedSpec.coverage.button.exceptions.some(({ part, field, status }) => `${part} ${field} ${status}` === 'label opacity derived'));
  const darkOverride = syntheticMeasurement(resolved, (variant, part, longhand, mode) => (part === 'label' && longhand === 'color' && mode.startsWith('dark') ? { kind: 'token', token: 'semantic.content.strong', rule: '@scope dark .muxui-button' } : undefined));
  assert.throws(() => compileComponentSpec({ resolvedSets: [resolved], measurements: [darkOverride], source, exported }), /MUXUI_FIGMA_MODE_INCONSISTENT/u);
});

test('unresolved text, glyph, and stroke paints are unbound; only backgrounds may be empty', () => {
  const primaryRest = (variant) => variant.key === 'variant=primary,state=rest';
  const compiled = (override) => compileComponentSpec({ resolvedSets: [resolved], measurements: [syntheticMeasurement(resolved, (variant, part, longhand) => (primaryRest(variant) ? override[`${part} ${longhand}`] : undefined))], source, exported });
  const border = (color) => Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap((side) => [
    [`root border-${side}-style`, { kind: 'literal', value: 'solid' }],
    [`root border-${side}-width`, { kind: 'literal', value: '1px' }],
    [`root border-${side}-color`, color],
  ]));
  const unbound = compiled({
    'label color': { kind: 'none' },
    'icon color': { kind: 'outside', rule: 'body (harness.css:1)' },
    'root background-color': { kind: 'none' },
    ...border({ kind: 'none' }),
  });
  assert.deepEqual(bindingCoverageErrors(unbound).map(({ part, field, value }) => [part, field, value ?? null]), [
    ['icon', 'glyph.strokes', 'body (harness.css:1)'],
    ['label', 'text.fills', null],
    ['root', 'strokes', null],
  ]);
  const node = unbound.families[0].variants.find(({ key }) => key === 'variant=primary,state=rest').node;
  assert.deepEqual(node.fills, []);

  // A plain token overlay paints at full opacity; a mixed stroke keeps its percent on the bound paint.
  const painted = compiled({
    'root background-image': { kind: 'overlay', paint: { kind: 'token', token: 'semantic.surface.strong' }, rule: '.muxui-button' },
    ...border({ kind: 'mix', token: 'semantic.focus.ring', percent: 40 }),
  });
  assert.deepEqual(bindingCoverageErrors(painted), []);
  const root = painted.families[0].variants.find(({ key }) => key === 'variant=primary,state=rest').node;
  assert.deepEqual(root.children[0], { part: 'root-overlay', type: 'FRAME', name: 'overlay', layout: { mode: 'NONE', positioning: 'ABSOLUTE', placement: 'fill' }, fills: [{ token: 'semantic.surface.strong' }], opacity: { value: 1 }, radius: root.radius });
  assert.deepEqual(root.strokes, [{ token: 'semantic.focus.ring', opacity: 0.4 }]);
});

test('asymmetric corners bind per corner, and a fluid root takes the anatomy preview width', () => {
  const corners = { 'border-top-left-radius': '8px', 'border-top-right-radius': '8px', 'border-bottom-right-radius': '0', 'border-bottom-left-radius': '2px' };
  const asymmetric = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && corners[longhand] ? { kind: 'literal', value: corners[longhand], rule: '.muxui-button' } : undefined));
  const compiled = compileComponentSpec({ resolvedSets: [resolved], measurements: [asymmetric], source, exported });
  const root = compiled.families[0].variants[0].node;
  assert.deepEqual([root.radius, root.radii], [undefined, { topLeft: { value: 8 }, topRight: { value: 8 }, bottomRight: { value: 0 }, bottomLeft: { value: 2 } }]);
  assert.ok(compiled.coverage.button.exceptions.some(({ part, field }) => part === 'root' && field === 'bottomLeftRadius'));

  const fluid = (variant, part, longhand) => (part === 'root' && longhand === 'width' ? { kind: 'literal', value: '100%', computed: '206.781px', rule: '.muxui-button' } : undefined);
  assert.throws(() => compileComponentSpec({ resolvedSets: [resolved], measurements: [syntheticMeasurement(resolved, fluid)], source, exported }), /MUXUI_FIGMA_COMPONENTS_FLUID_WIDTH: button root/u);
  const declared = syntheticAnatomy();
  declared.components[0].parts[0].layout = { ...declared.components[0].parts[0].layout, previewWidth: 208 };
  const [declaredResolved] = resolveAnatomy(declared, { catalogRecord, reactTypes });
  const preview = compileComponentSpec({ resolvedSets: [declaredResolved], measurements: [syntheticMeasurement(declaredResolved, fluid)], source, exported });
  assert.deepEqual(preview.families[0].variants[0].node.width, { value: 208 });
  assert.ok(preview.coverage.button.exceptions.some(({ field, value, reason }) => field === 'width' && value === '208px' && /fills its container/u.test(reason)));
});

test('a CSS rotation, clockwise, becomes a Figma rotation, counter-clockwise, from -180 to 180 degrees', () => {
  const turning = syntheticAnatomy();
  turning.components[0].parts[0].bind = [...turning.components[0].parts[0].bind, 'transform'];
  const [turningResolved] = resolveAnatomy(turning, { catalogRecord, reactTypes });
  const literal = (value) => ({ kind: 'literal', value, computed: value, rule: '.muxui-button' });
  // rotate(90deg) as a matrix on the rest variant; that plus rotate: 180deg (270 clockwise) on the hovered one.
  const transforms = { 'variant=primary,state=rest': { transform: 'matrix(0, 1, -1, 0, 0, 0)' }, 'variant=primary,state=hovered': { transform: 'matrix(0, 1, -1, 0, 0, 0)', rotate: '180deg' } };
  const measured = syntheticMeasurement(turningResolved, (variant, part, longhand) => {
    const value = part === 'root' ? transforms[variant.key]?.[longhand] : undefined;
    return value ? literal(value) : undefined;
  });
  const compiled = compileComponentSpec({ resolvedSets: [turningResolved], measurements: [measured], source, exported });
  const root = (key) => compiled.families[0].variants.find((variant) => variant.key === key).node;
  assert.deepEqual(['variant=primary,state=rest', 'variant=primary,state=hovered', 'variant=ghost,state=rest'].map((key) => root(key).rotation), [-90, 90, undefined]);
  // A declared transform without its computed value fails rather than drawing none.
  const tokenOnly = syntheticMeasurement(turningResolved, (variant, part, longhand) => (part === 'root' && longhand === 'transform' ? { kind: 'token', token: 'semantic.motion.squash', rule: '.muxui-button' } : undefined));
  assert.throws(() => compileComponentSpec({ resolvedSets: [turningResolved], measurements: [tokenOnly], source, exported }), /MUXUI_FIGMA_COMPONENTS_TRANSFORM: button variant=primary,state=rest root declares transform but the measurement has no computed value/u);
});

test('a set compiles its component properties, the layers that reference them, explicit modes, nested instances and record-axis columns', () => {
  const anatomy = syntheticAnatomy();
  const component = anatomy.components[0];
  Object.assign(component, {
    name: '.Button item',
    axes: ['variant', { name: 'Selected', values: { false: {}, true: { selected: true } } }],
    preview: [],
    properties: [
      { name: 'Label', type: 'TEXT', part: 'label' },
      { name: 'Show icon', type: 'BOOLEAN', part: 'icon', default: false },
      { name: 'Content', type: 'SLOT', part: 'content', default: { instanceOf: 'button/Button', count: 2, values: (index) => ({ Variant: index ? 'ghost' : 'primary' }) } },
    ],
  });
  component.parts.push({ id: 'content', parent: 'root', node: 'FRAME', selector: '.muxui-button__content', bind: [] });
  component.parts[1] = { ...component.parts[1], of: 'tag-group/Tag', values: (variant) => ({ State: variant.state === 'disabled' ? 'disabled' : 'idle' }), expose: true, modes: [{ collection: 'Icon colour', mode: (variant) => variant.axes.variant }] };
  const [item] = resolveAnatomy(anatomy, { catalogRecord, reactTypes });
  const [set] = compileComponentSpec({ resolvedSets: [item], measurements: [syntheticMeasurement(item)], source, exported }).families;
  assert.deepEqual([set.id, set.family, set.private], ['component-set:button/.Button item', 'button/.Button item', true]);
  assert.deepEqual(set.properties.map(({ name }) => name), ['Variant', 'Selected', 'State']);
  assert.deepEqual(set.componentProperties, [
    { name: 'Label', type: 'TEXT', default: 'Button' },
    { name: 'Show icon', type: 'BOOLEAN', default: false },
    { name: 'Content', type: 'SLOT', default: { instanceOf: 'button/Button', count: 2, values: [{ Variant: 'primary' }, { Variant: 'ghost' }] } },
  ]);
  const variant = (key) => set.variants.find((candidate) => candidate.key === key);
  const root = variant('variant=ghost,selected=true,state=hovered').node;
  const [icon, label, content] = root.children.filter(({ part }) => ['icon', 'label', 'content'].includes(part));
  assert.deepEqual([root.componentPropertyReferences, content.componentPropertyReferences], [undefined, { slotContentId: 'Content' }]);
  assert.deepEqual([icon.type, icon.of, icon.values, icon.expose, icon.modes, icon.componentPropertyReferences], ['INSTANCE', 'tag-group/Tag', { State: 'idle' }, true, [{ collection: 'Icon colour', mode: 'ghost' }], { visible: 'Show icon' }]);
  assert.deepEqual(label.componentPropertyReferences, { characters: 'Label' });
  // Rows are catalog-axis combinations; columns are record-axis values times states.
  assert.deepEqual([variant('variant=primary,selected=false,state=rest').grid, variant('variant=ghost,selected=true,state=hovered').grid], [[0, 0], [1, 5]]);
});
