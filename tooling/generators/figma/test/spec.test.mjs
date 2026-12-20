import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalJson } from '@muxui/schema';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { resolveAnatomy } from '../src/anatomy.mjs';
import { MODES, loadTokenSource, normalizeSvg, unifyModes } from '../src/measure.mjs';
import { RENDERED_SIZE, bindingCoverageErrors, compileComponentSpec, sizeMismatches } from '../src/spec.mjs';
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

  // An unbound painted colour fails binding coverage.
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
  // The default variant sits top left, where Figma reads a set's default, whatever order the values are listed in.
  component.axes = [{ prop: 'variant', values: ['ghost', 'primary'] }, { name: 'Selected', values: { false: {}, true: { selected: true } }, default: 'true' }];
  const [reordered] = resolveAnatomy(anatomy, { catalogRecord, reactTypes });
  const [grid] = compileComponentSpec({ resolvedSets: [reordered], measurements: [syntheticMeasurement(reordered)], source, exported }).families;
  assert.deepEqual(['variant=primary,selected=true,state=rest', 'variant=ghost,selected=false,state=rest'].map((key) => grid.variants.find((candidate) => candidate.key === key).grid), [[0, 0], [1, 4]]);
});

test('a token that differs by mode binds the one variable whose modes carry each mode\'s token, or refuses', () => {
  const primaryRest = (variant) => variant.key === 'variant=primary,state=rest';
  // The label colour of the primary rest variant: `light` in both light modes, `dark` in both dark ones.
  const byScheme = (part, longhand, light, dark) => syntheticMeasurement(resolved, (variant, measuredPart, measuredLonghand, mode) => (primaryRest(variant) && measuredPart === part && measuredLonghand === longhand
    ? { kind: 'token', token: mode.startsWith('dark') ? dark : light, rule: mode.startsWith('dark') ? '@scope dark .muxui-button' : '.muxui-button' } : undefined));
  const compiled = (measurement, preferred = new Map()) => compileComponentSpec({ resolvedSets: [resolved], measurements: [measurement], source, exported, preferred });
  const primary = (spec) => spec.families[0].variants.find(primaryRest).node;
  const label = (spec) => primary(spec).children.find(({ part }) => part === 'label').text.fills;

  // Same value in every mode through different tokens that reach one Theme step: the default mode's token.
  const sameValue = compiled(byScheme('root', 'background-color', 'semantic.surface.canvas', 'semantic.color.neutral-10'));
  assert.deepEqual(primary(sameValue).fills, [{ token: 'semantic.surface.canvas' }]);
  assert.ok(sameValue.coverage.button.exceptions.some(({ part, field, status, value }) => `${part} ${field} ${status} ${value}` === 'root background-color derived semantic.surface.canvas'));
  // ListBox's dark surface: raised-opaque reads its own Theme blend slot, which a product theme sets apart from canvas's ramp step.
  assert.throws(() => compiled(byScheme('root', 'background-color', 'semantic.surface.raised-opaque', 'semantic.surface.canvas')),
    /button root background-color \(variant=primary,state=rest\): no variable has these values per mode/u);
  // A variable aliasing each mode's token (ListBox's selected item): that stand-in, by its key.
  assert.deepEqual(label(compiled(byScheme('label', 'color', 'semantic.color.neutral-5', 'semantic.content.default'))), [{ token: 'color:component/listbox/item-1-foreground' }]);
  // Only variables equal by value (Popover's text): the one that is not an alias of the other (color/neutral-20).
  assert.deepEqual(label(compiled(byScheme('label', 'color', 'semantic.content.on-strong', 'semantic.color.neutral-default-90'))), [{ token: 'semantic.border.popup' }]);

  // No variable has these values per mode (ListBox's selected, focused item in dark mode).
  assert.throws(() => compiled(byScheme('root', 'background-color', 'semantic.color.neutral-90', 'semantic.color.neutral-default-94')), (error) => /MUXUI_FIGMA_MODE_INCONSISTENT: 1 part properties/u.test(error.message)
    && error.message.includes('button root background-color (variant=primary,state=rest): no variable has these values per mode')
    && error.message.includes('  light+comfortable: semantic.color.neutral-90')
    && error.message.includes('  dark+compact: semantic.color.neutral-default-94'));
  // A variable aliasing each mode's token wins over others equal by value.
  assert.deepEqual(primary(compiled(byScheme('root', 'background-color', 'semantic.color.neutral-default-22', 'semantic.color.neutral-default-88'))).fills, [{ token: 'semantic.color.neutral-22' }]);
  // Two unrelated semantic variables have these values per mode: the one the library binds on the layer, else a refusal a pin settles.
  const tied = byScheme('root', 'background-color', 'semantic.border.default', 'semantic.action.nav-background-current');
  assert.throws(() => compiled(tied), (error) => error.message.includes('several variables have these values per mode (semantic.border.divider, semantic.color.neutral-22)'));
  const libraryBound = compiled(tied, new Map([['button', new Map([['root', new Set(['semantic.color.neutral-22'])]])]]));
  assert.deepEqual(primary(libraryBound).fills, [{ token: 'semantic.color.neutral-22' }]);
  assert.ok(libraryBound.coverage.button.exceptions.some(({ part, status, reason }) => part === 'root' && status === 'derived' && reason.includes('semantic.border.divider carry them too; the library binds this one on the same layer.')));
  // On another layer the library's binding decides nothing.
  assert.throws(() => compiled(tied, new Map([['button', new Map([['label', new Set(['semantic.color.neutral-22'])]])]])), /MUXUI_FIGMA_MODE_INCONSISTENT/u);
  // Pinned, the tie binds the first by key, which carries every mode, and says so.
  const generator = Object.fromEntries(MODES.map(({ key, colorScheme }) => [key, colorScheme === 'dark' ? 'semantic.action.nav-background-current' : 'semantic.border.default']));
  const pin = { family: 'button', set: 'Button', field: 'modeConsistency:root.background-color', variant: 'variant=primary,state=rest', library: null, generator, reason: 'Two semantic variables carry the pair.', issue: 627 };
  const pinned = compileComponentSpec({ resolvedSets: [resolved], measurements: [tied], source, exported, preferred: new Map(), exceptions: [pin] });
  assert.deepEqual(primary(pinned).fills, [{ token: 'semantic.border.divider' }]);
  assert.ok(pinned.coverage.button.exceptions.some(({ part, status, reason }) => part === 'root' && status === 'derived' && reason.includes('semantic.border.divider, semantic.color.neutral-22 each carry them all and no rule prefers one, so the library exception modeConsistency:root.background-color takes the first by key.')));
});

test('a tie takes the library\'s variable on the same layer, then the set\'s own component variable, then the only semantic token, else refuses', () => {
  const modes = MODES.map(({ key }) => key);
  // Two variables alias the label colour each mode's token names (Virtualizer's rows): component.selectnative.disabled-label and component.textfield.label.
  const label = Object.fromEntries(modes.map((mode) => [mode, { kind: 'token', token: mode.startsWith('dark') ? 'semantic.content.label' : 'semantic.content.default' }]));
  const unified = (family, preferred = new Map()) => unifyModes([{ family, modes, variants: [{ key: 'state=rest', parts: { label: { properties: { color: label } } } }] }], { source, exported, preferred });
  const bound = (...input) => unified(...input).measurements[0].variants[0].parts.label.properties.color[modes[0]];
  // Neither is Virtualizer's own, and neither is semantic: a refusal naming both.
  assert.deepEqual(unified('virtualizer').refusals.map(({ candidates }) => candidates), [['component.selectnative.disabled-label', 'component.textfield.label']]);
  assert.deepEqual([bound('text-field').token, bound('text-field').decidedBy], ['component.textfield.label', 'own']);
  const preferred = new Map([['virtualizer', new Map([['label', new Set(['component.textfield.label'])]])]]);
  assert.deepEqual([bound('virtualizer', preferred).token, bound('virtualizer', preferred).decidedBy], ['component.textfield.label', 'library']);
});

test('values compare with the opacity each alias step adds, so translucent variables of one colour do not match', () => {
  const modes = MODES.map(({ key }) => key);
  const refused = (light, dark) => unifyModes([{ family: 'synthetic', modes, variants: [{ key: 'state=rest', parts: { root: { properties: {
    'background-color': Object.fromEntries(modes.map((mode) => [mode, { kind: 'token', token: mode.startsWith('dark') ? dark : light }])),
  } } } }] }], { source, exported }).refusals.map(({ reason }) => reason);
  // surface/strong at 12% and at 16%; at 8% and at 4%: one colour, different alphas.
  assert.deepEqual(refused('semantic.action.neutral-background-hover', 'semantic.action.neutral-background-pressed'), ['no variable has these values per mode']);
  assert.deepEqual(refused('semantic.action.neutral-background', 'semantic.action.neutral-background-subtle'), ['no variable has these values per mode']);
});

test('mode unification leaves a measurement alone unless one binding can stand for every mode', () => {
  const modes = MODES.map(({ key }) => key);
  const unify = (byMode) => unifyModes([{ family: 'synthetic', modes, variants: [{ key: 'state=rest', parts: { root: { properties: byMode } } }] }], { source, exported });
  // No background image and a declared `none` draw alike.
  const image = unify({ 'background-image': Object.fromEntries(modes.map((mode) => [mode, mode.startsWith('dark') ? { kind: 'literal', value: 'none', rule: '@scope dark .muxui-x' } : { kind: 'none' }])) });
  assert.deepEqual(image.refusals, []);
  assert.deepEqual(Object.values(image.measurements[0].variants[0].parts.root.properties['background-image']).map(({ kind }) => kind), ['none', 'none', 'none', 'none']);
  // A token in one mode and a literal in another has no one variable.
  const mixed = unify({ color: Object.fromEntries(modes.map((mode) => [mode, mode.startsWith('dark') ? { kind: 'literal', value: 'red' } : { kind: 'token', token: 'semantic.content.strong' }])) });
  assert.deepEqual(mixed.refusals.map(({ property, reason }) => [property, reason]), [['color', 'only a token in every mode can become one variable']]);
  // A bound value keeps each mode's own rule.
  const bound = unify({ color: Object.fromEntries(modes.map((mode) => [mode, { kind: 'token', token: mode.startsWith('dark') ? 'semantic.content.default' : 'semantic.color.neutral-5', rule: mode }])) });
  const color = bound.measurements[0].variants[0].parts.root.properties.color;
  assert.deepEqual(Object.entries(color).map(([mode, { token, rule }]) => [mode, token, rule]), modes.map((mode) => [mode, 'color:component/listbox/item-1-foreground', mode]));
  // A single measured mode is never rewritten.
  const one = unifyModes([{ family: 'synthetic', modes: [modes[0]], variants: [] }], { source, exported });
  assert.deepEqual(one.measurements[0], { family: 'synthetic', modes: [modes[0]], variants: [] });
});

test('an effect token beside other shadow layers becomes the effect style\'s layers, copied', () => {
  // Card's selected elevated surface: `var(--elevation-overlay), inset 0 0 0 2px var(--color-60)`.
  const selected = syntheticMeasurement(resolved, (variant, part, longhand) => (variant.key === 'variant=primary,state=rest' && part === 'root' && longhand === 'box-shadow'
    ? { kind: 'shadow', rule: '.muxui-card--elevated', layers: [{ inset: false, lengths: [], color: { kind: 'token', token: 'semantic.elevation.overlay' } }, { inset: true, lengths: ['0', '0', '0', '2px'], color: { kind: 'token', token: 'semantic.color.color-60' } }] } : undefined));
  const spec = compileComponentSpec({ resolvedSets: [resolved], measurements: [selected], source, exported });
  const { effects } = spec.families[0].variants.find(({ key }) => key === 'variant=primary,state=rest').node;
  const style = exported.effectStyles.find(({ tokenId }) => tokenId === 'semantic.elevation.overlay').effects;
  // Figma order, CSS's reversed: the ring first, then the style's layers, the one CSS draws on top last.
  assert.deepEqual(effects[0], { type: 'INNER_SHADOW', x: 0, y: 0, blur: 0, spread: 2, color: { token: 'semantic.color.color-60' } });
  assert.deepEqual(effects.slice(1), [...style].reverse().map(({ type, offset, radius, spread, color }) => ({ type, x: offset.x, y: offset.y, blur: radius, spread, color: { color } })));
  assert.ok(spec.coverage.button.exceptions.some(({ part, field, status, value }) => `${part} ${field} ${status} ${value}` === 'root effects[0] lossy semantic.elevation.overlay'));
});

test('a pinned modeConsistency exception lets a refused property bind its default mode\'s token; an unpinned one still fails', () => {
  // ListBox's selected, focused item: no variable has neutral-90 in light and neutral-default-94 in dark.
  const refused = syntheticMeasurement(resolved, (variant, part, longhand, mode) => (variant.key === 'variant=primary,state=rest' && part === 'root' && longhand === 'background-color'
    ? { kind: 'token', token: mode.startsWith('dark') ? 'semantic.color.neutral-default-94' : 'semantic.color.neutral-90', rule: mode } : undefined));
  const generator = Object.fromEntries(MODES.map(({ key, colorScheme }) => [key, colorScheme === 'dark' ? 'semantic.color.neutral-default-94' : 'semantic.color.neutral-90']));
  const pin = { family: resolved.family, set: resolved.name, field: 'modeConsistency:root.background-color', library: null, generator, reason: 'No library variable has these colours per mode.', issue: 534 };
  const compiled = (exceptions) => compileComponentSpec({ resolvedSets: [resolved], measurements: [refused], source, exported, exceptions });
  const spec = compiled([pin]);
  assert.deepEqual(spec.families[0].variants.find(({ key }) => key === 'variant=primary,state=rest').node.fills, [{ token: 'semantic.color.neutral-90' }]);
  assert.ok(spec.coverage.button.exceptions.some(({ part, field, status, value, reason }) => `${part} ${field} ${status} ${value}` === 'root background-color lossy semantic.color.neutral-90' && reason.includes('modeConsistency:root.background-color')));
  assert.throws(() => compiled([]), /MUXUI_FIGMA_MODE_INCONSISTENT: 1 part properties cannot bind one variable/u);
  // A pin of other values, or of another set, does not govern it.
  assert.throws(() => compiled([{ ...pin, generator: { ...generator, 'dark+compact': 'semantic.color.neutral-90' } }]), /MUXUI_FIGMA_MODE_INCONSISTENT/u);
  assert.throws(() => compiled([{ ...pin, set: 'Other' }]), /MUXUI_FIGMA_MODE_INCONSISTENT/u);
});

test('a root without auto layout and without a bound size takes its rendered size', () => {
  // Popover's surface: the library draws it without auto layout, and React sizes it to its content.
  const anatomy = syntheticAnatomy();
  const [root, ...rest] = anatomy.components[0].parts;
  anatomy.components[0].parts = [{ ...root, bind: root.bind.filter((group) => group !== 'size'), layout: {} }, ...rest];
  const [free] = resolveAnatomy(anatomy, { catalogRecord, reactTypes });
  const measured = syntheticMeasurement(free);
  for (const variant of measured.variants) variant.parts.root.rect = { [MODES[0].key]: { width: 90.4, height: 45.8 } };
  const compiled = compileComponentSpec({ resolvedSets: [free], measurements: [measured], source, exported });
  const { node } = compiled.families[0].variants[0];
  assert.deepEqual([node.layout.mode, node.width, node.height], ['NONE', { value: 90.4 }, { value: 45.8 }]);
  assert.deepEqual(compiled.coverage.button.exceptions.filter(({ reason }) => reason === RENDERED_SIZE).map(({ part, field, value }) => `${part} ${field} ${value}`), ['root height 45.8px', 'root width 90.4px']);
});

test('a theme preset swatch may paint its sample colour literally; another part may not', () => {
  // ThemePicker's preset swatches take their colour from inline custom properties.
  const asSwatch = (id) => {
    const anatomy = syntheticAnatomy();
    anatomy.components[0].parts = anatomy.components[0].parts.map((part) => ({ ...part, id: part.id === 'root' ? id : part.id, ...(part.parent === 'root' ? { parent: id } : {}) }));
    const [set] = resolveAnatomy(anatomy, { catalogRecord, reactTypes });
    const swatch = { ...set, key: 'theme-picker' };
    const measured = { ...syntheticMeasurement(set, (variant, part, longhand) => (part === id && longhand === 'background-color' ? { kind: 'literal', value: 'rgb(0, 90, 160)', computed: 'rgb(0, 90, 160)', rule: 'inline style' } : undefined)), family: 'theme-picker' };
    return compileComponentSpec({ resolvedSets: [swatch], measurements: [measured], source, exported });
  };
  const preset = asSwatch('monochrome-7-swatch');
  assert.deepEqual(bindingCoverageErrors(preset), []);
  assert.ok(preset.coverage['theme-picker'].exceptions.some(({ part, field, status, reason }) => `${part} ${field} ${status} ${reason}` === 'monochrome-7-swatch fills literal a theme preset\'s sample colour, passed inline'));
  assert.deepEqual(bindingCoverageErrors(asSwatch('monochrome-8-swatch')).map(({ part, field }) => `${part} ${field}`), ['monochrome-8-swatch fills']);
});

test('a content-box size adds the padding a token binds, at the token\'s default-mode value', () => {
  const sized = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'width' ? { kind: 'literal', value: '100px', computed: '100px', rule: '.muxui-button' } : undefined));
  const sizedSpec = compileComponentSpec({ resolvedSets: [resolved], measurements: [sized], source, exported });
  const root = sizedSpec.families[0].variants[0].node;
  // component.button.padding-inline is 16 px on each side in the default mode, and less in Compact, so the width is lossy there.
  assert.deepEqual([root.padding.left, root.padding.right, root.width], [{ token: 'component.button.padding-inline' }, { token: 'component.button.padding-inline' }, { value: 132 }]);
  assert.ok(sizedSpec.coverage.button.exceptions.some(({ part, field, status, value, reason }) => `${part} ${field} ${status} ${value}` === 'root width lossy +32px' && reason.includes('component.button.padding-inline change with density')));
  // A bound content-box size cannot grow by the padding: the frame is that much smaller than React's box.
  const bound = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'width' ? { kind: 'token', token: 'semantic.control.size-md', rule: '.muxui-button' } : undefined));
  const boundSpec = compileComponentSpec({ resolvedSets: [resolved], measurements: [bound], source, exported });
  assert.deepEqual(boundSpec.families[0].variants[0].node.width, { token: 'semantic.control.size-md' });
  assert.ok(boundSpec.coverage.button.exceptions.some(({ part, field, status, value }) => `${part} ${field} ${status} ${value}` === 'root width lossy -32px'));
  // `box-sizing: revert` that computes to border-box adds nothing.
  const reverted = syntheticMeasurement(resolved, (variant, part, longhand) => {
    if (part === 'root' && longhand === 'box-sizing') return { kind: 'literal', value: 'revert', computed: 'border-box', rule: '.muxui-button' };
    return part === 'root' && longhand === 'width' ? { kind: 'literal', value: '100px', computed: '100px', rule: '.muxui-button' } : undefined;
  });
  assert.deepEqual(compileComponentSpec({ resolvedSets: [resolved], measurements: [reverted], source, exported }).families[0].variants[0].node.width, { value: 100 });
});

test('a literal size more than 1 px from the rendered box compiles, as a mismatch the report fails on', () => {
  const sized = (renderedWidth) => {
    const measured = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'width' ? { kind: 'literal', value: '100px', computed: '100px', rule: '.muxui-button' } : undefined));
    for (const variant of measured.variants) variant.parts.root.rect = { [MODES[0].key]: { width: renderedWidth, height: 40 } };
    return compileComponentSpec({ resolvedSets: [resolved], measurements: [measured], source, exported });
  };
  // The 100 px content box plus 16 px of padding a side compiles to 132 px.
  const off = sized(140);
  assert.equal(off.families[0].variants[0].node.width.value, 132);
  const mismatches = sizeMismatches(off);
  assert.equal(off.coverage.button.mismatch, mismatches.length);
  assert.ok(mismatches.length > 0 && mismatches.every(({ family, part, field, value, reason }) => family === 'button' && part === 'root' && field === 'width' && value === '132px' && reason.includes('React renders 140px')));
  assert.deepEqual(sizeMismatches(sized(132.6)), []);
});

test('a font size floored by max(<px>, token) is the token where the token clears the floor in every density', () => {
  const floored = (value, tokens) => {
    const measured = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'label' && longhand === 'font-size' ? { kind: 'expression', value, tokens, computed: '20px', rule: '.muxui-button' } : undefined));
    const spec = compileComponentSpec({ resolvedSets: [resolved], measurements: [measured], source, exported });
    return { text: spec.families[0].variants[0].node.children.find(({ part }) => part === 'label').text, notes: spec.coverage.button.exceptions.filter(({ part, field }) => part === 'label' && field === 'text.fontSize') };
  };
  // CommandPalette's input: text-l is 20 px in both densities, over the 16 px floor.
  const clear = floored('max(16px, var(--muxui-semantic-typography-text-l-font-size))', ['semantic.typography.text-l-font-size']);
  assert.deepEqual(clear.text.fontSize, { token: 'semantic.typography.text-l-font-size' });
  assert.deepEqual(clear.notes.map(({ status }) => status), ['derived']);
  // A floor above the token applies, so the size stays the computed literal.
  const applies = floored('max(24px, var(--muxui-semantic-typography-text-l-font-size))', ['semantic.typography.text-l-font-size']);
  assert.deepEqual([applies.text.fontSize, applies.notes.map(({ status }) => status)], [{ value: 20 }, ['literal']]);
});

test('an icon drawn at several sizes and strokes is one glyph; an instance with another stroke carries it', () => {
  const at = (size, stroke) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" class="lucide" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>`;
  assert.equal(normalizeSvg(at(12, 4)), normalizeSvg(at(16, 2)));
  assert.equal(normalizeSvg(at(12, 4)), '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><path d="M20 6 9 17l-5-5"></path></svg>');
  // Checkbox draws the check with stroke 4, Menu with Lucide's 2: one glyph component, and only Checkbox's instances carry a stroke.
  const stroked = (stroke) => {
    const copy = structuredClone(measurement);
    for (const variant of copy.variants) variant.parts.icon.glyphStroke = stroke;
    return copy;
  };
  const other = { ...resolved, key: 'menu', family: 'menu' };
  const both = compileComponentSpec({ resolvedSets: [resolved, other], measurements: [stroked(4), { ...stroked(2), family: 'menu' }], source, exported });
  assert.deepEqual(both.glyphs.map(({ id }) => id), ['glyph:lucide-check']);
  const icons = both.families.map(({ variants }) => variants[0].node.children.find(({ part }) => part === 'icon'));
  assert.deepEqual(icons.map(({ type, strokeWidth }) => [type, strokeWidth]), [['GLYPH', 4], ['GLYPH', undefined]]);
});

test('a mix of one colour\'s tints binds the colour and the opacity variable holding its alpha per mode', () => {
  const mix = (weak, heavy) => `color-mix(in srgb, var(--muxui-component-taggroup-cyan-tint-weak) ${weak}%, var(--muxui-component-taggroup-cyan-tint-heavy) ${heavy}%)`;
  // The computed alpha differs by colour scheme, so the modes disagree until the rule binds them.
  const fill = (value) => Object.fromEntries(MODES.map(({ key, colorScheme }) => [key, { kind: 'expression', value, tokens: ['component.taggroup.cyan-tint-heavy', 'component.taggroup.cyan-tint-weak'], computed: `alpha in ${colorScheme}`, rule: '.muxui-tag' }]));
  const measured = (value) => ({ family: 'tag', modes: MODES.map(({ key }) => key), variants: [{ key: 'state=idle', parts: { root: { properties: { 'background-color': fill(value) } } } }] });
  // Light 40% of 10% and 20% of 40% is 12%; dark 40% of 25% and 20% of 50% is 20%: the soft tag's opacity.
  const { measurements: [soft], refusals } = unifyModes([measured(mix(40, 20))], { source, exported });
  assert.deepEqual(refusals, []);
  assert.deepEqual(Object.values(soft.variants[0].parts.root.properties['background-color']).map(({ kind, token, opacity, percent }) => [kind, token, opacity, percent]),
    MODES.map(() => ['tint', 'reference.color.cyan-50', 'color:component/taggroup/opacity/soft/default', 12]));
  // Outside a background a tint refuses (the library draws no paint opacity over a bound colour), and the compile will not draw one.
  const text = (value) => ({ ...measured(value), variants: [{ key: 'state=idle', parts: { label: { properties: { color: fill(value) } } } }] });
  assert.match(unifyModes([text(mix(40, 20))], { source, exported }).refusals[0].reason, /binds its opacity variable only as a background overlay/u);
  const textTint = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'label' && longhand === 'color'
    ? { kind: 'tint', token: 'reference.color.cyan-50', opacity: 'color:component/taggroup/opacity/soft/default', percent: 12 } : undefined));
  assert.throws(() => compileComponentSpec({ resolvedSets: [resolved], measurements: [textTint], source, exported }), /MUXUI_FIGMA_COMPONENTS_TINT: button label text\.fills is a tint outside a background/u);
  // A tint ring (Tag's outline edge, 80% of the heavy tint: 32% light and 40% dark) refuses too.
  const ring = { kind: 'shadow', rule: '.muxui-tag', layers: [{ inset: true, lengths: ['0', '0', '0', '1px'], color: fill(mix(0, 80))['light+comfortable'] }] };
  const ringMeasurement = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'box-shadow' ? ring : undefined));
  const ringed = (exceptions) => compileComponentSpec({ resolvedSets: [resolved], measurements: [ringMeasurement], source, exported, exceptions });
  assert.throws(() => ringed([]), /a shadow colour is a tint whose alpha differs by mode/u);
  // Pinned, the ring binds the heavy tint, whose alpha follows the mode (40% light, 50% dark), and notes React's 80% of it as lost.
  const { rule, ...pinned } = ring;
  const pin = { family: 'button', set: 'Button', field: 'modeConsistency:root.box-shadow', variant: 'variant=primary,state=rest', library: null, generator: Object.fromEntries(MODES.map(({ key }) => [key, pinned])), reason: 'A bound effect colour takes one alpha.', issue: 627 };
  const spec = ringed([pin]);
  assert.deepEqual(spec.families[0].variants[0].node.effects[0].color, { token: 'component.taggroup.cyan-tint-heavy' });
  assert.ok(spec.coverage.button.exceptions.some(({ field, status, value, reason }) => field === 'effects[0].alpha' && status === 'lossy' && value === '80% of component.taggroup.cyan-tint-heavy'
    && reason.includes('where React draws 80% of it (32% in the default mode)')));
  // No opacity variable holds 25% light and 37.5% dark.
  assert.match(unifyModes([measured(mix(50, 50))], { source, exported }).refusals[0].reason, /no opacity variable holds this tint's alphas \(light\+comfortable 25%/u);
});
