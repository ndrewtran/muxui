import assert from 'node:assert/strict';
import test from 'node:test';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { exceptionProblems } from '../src/library-exceptions/index.mjs';
import { AUDIT_PART_BUDGET, AUDIT_SAMPLE_LIMIT, auditEntries, auditModes, auditVariants, compareValues, familyParity, shardItems, valuesFromSpec } from '../src/library-values.mjs';
import { DEFAULT_MODE, MODES, libraryPreferences, loadTokenSource } from '../src/measure.mjs';
import { loadAnatomySources, resolveAnatomy } from '../src/anatomy.mjs';
import { anatomies } from '../src/anatomy/index.mjs';
import { RENDERED_SIZE, unusedModePins } from '../src/spec.mjs';

const { source } = await loadTokenSource();
const exported = compileFigmaExport({ source });
const key = 'state=idle';
const fill = [{ token: 'component.button.background' }];

/** The plan for one default variant drawn as `node`, rendered at `rect`, with the spec's coverage `exceptions`. */
function planFor(node, rect = { width: 300, height: 40 }, exceptions = []) {
  return valuesFromSpec({
    resolvedSets: [{ key: 'button', family: 'button', name: 'Button', defaultVariant: { key }, anatomy: { parts: [{ id: 'root' }] } }],
    spec: { families: [{ family: 'button', variants: [{ key, node }] }], coverage: { button: { exceptions } } },
    measurements: [{ family: 'button', variants: [{ key, parts: { root: { rect: { [DEFAULT_MODE]: rect } } } }] }],
    exported,
  });
}

const librarySet = (layout, bindings = {}) => ({ families: { button: [{ name: 'Button', layout, bindings }] } });

test('repeated layer paths are numbered among the layers with bindings, as the export lists them', () => {
  const row = (fills) => ({ type: 'FRAME', name: 'Row', layout: { mode: 'HORIZONTAL' }, fills });
  const root = (children) => ({ type: 'FRAME', name: 'root', layout: { mode: 'VERTICAL' }, fills: fill, children });
  // Only the second Row has bindings: the export lists it alone, so it is `Row`, not `Row [2]`.
  assert.deepEqual(Object.keys(planFor(root([row([]), row(fill)])).families.button[0].bindings), ['', 'Row']);
  assert.deepEqual(Object.keys(planFor(root([row(fill), row(fill)])).families.button[0].bindings), ['', 'Row', 'Row [2]']);
});

test('a root without auto layout has the spec\'s size, as the applier draws it', () => {
  const node = { type: 'FRAME', name: 'root', layout: { mode: 'NONE' }, fills: fill };
  const [set] = planFor(node).families.button;
  assert.deepEqual(set.layout, { direction: 'NONE', sizing: ['FIXED', 'FIXED'], width: undefined, height: undefined, rendered: { width: false } });
  const snapshot = librarySet({ direction: 'NONE', sizing: ['FIXED', 'FIXED'], width: 320, height: 120 }, { fills: [{ type: 'SOLID', bound: 'Colour/component/button/background' }] });
  assert.deepEqual(compareValues(planFor(node), snapshot).map(({ field, library, generator }) => [field, library, generator]), [['layout.width', 320, null], ['layout.height', 120, null]]);
  // A fixed spec size is the size.
  assert.deepEqual(compareValues(planFor({ ...node, width: { value: 320 }, height: { value: 120 } }), snapshot), []);
  // A rendered width depends on the sample text, so a hand-fixed library width is not compared with it; the height is.
  const rendered = ['width', 'height'].map((field) => ({ part: 'root', field, status: 'literal', reason: RENDERED_SIZE }));
  const [renderedSet] = planFor({ ...node, width: { value: 90 }, height: { value: 46 } }, undefined, rendered).families.button;
  assert.deepEqual(renderedSet.layout.rendered, { width: true });
  assert.deepEqual(compareValues(planFor({ ...node, width: { value: 90 }, height: { value: 46 } }, undefined, rendered), snapshot).map(({ field, library, generator }) => [field, library, generator]), [['layout.height', 120, 46]]);
});

test('a set the library lacks is left to structure parity, and its family does not fail', () => {
  const plan = planFor({ type: 'FRAME', name: 'root', layout: { mode: 'VERTICAL' }, fills: fill });
  plan.families.button[0].name = 'Buton';
  const snapshot = librarySet({ direction: 'VERTICAL', gap: 0, padding: [0, 0, 0, 0], sizing: ['HUG', 'HUG'], width: 300, height: 40 });
  assert.deepEqual(compareValues(plan, snapshot), []);
  assert.deepEqual(familyParity({ plan, failures: {}, families: ['button'], snapshot, exceptions: [] }).button, { failures: [], remaining: [], unused: [] });
});

test('the tie-break prefers the variables the library binds on the part\'s own layer, by default-variant layer path', async () => {
  const anatomy = anatomies.find(({ family }) => family === 'tag-group');
  const [tag] = resolveAnatomy(anatomy, await loadAnatomySources(anatomy));
  const layer = (path, fields) => ({ path, node: 'FRAME', ...fields });
  const snapshot = { families: { 'tag-group': [{ name: 'Tag', bindings: { paddingLeft: 'Size/layout/inset-small', layers: [
    layer(['Content', 'Label box', 'text[0]'], { node: 'TEXT', fills: [{ type: 'SOLID', bound: 'Colour/component/taggroup/tag-foreground' }] }),
    // A repeated path the snapshot numbers is not matched to a part.
    layer(['Content'], { itemSpacing: 'Size/layout/tight-gap' }),
    layer(['Content [2]'], { itemSpacing: 'Size/layout/control-gap' }),
  ] } }] } };
  const preferred = libraryPreferences([tag], { exported, snapshot }).get('tag-group/Tag');
  assert.deepEqual([...preferred].map(([part, refs]) => [part, [...refs]]), [
    ['root', ['semantic.layout.inset-small']],
    ['label-text', ['component.taggroup.tag-foreground']],
  ]);
});

test('unused exceptions are reported per family, and only for families that measured', () => {
  const plan = planFor({ type: 'FRAME', name: 'root', layout: { mode: 'VERTICAL' }, fills: fill });
  const snapshot = librarySet({ direction: 'VERTICAL', gap: 0, padding: [0, 0, 0, 0], sizing: ['HUG', 'HUG'], width: 300, height: 40 }, { fills: [{ type: 'SOLID', bound: 'Colour/component/button/background' }] });
  const stale = (family) => ({ family, set: 'Button', field: 'layout.gap', library: 4, generator: 0, reason: 'Pinned before the gap was bound.', issue: 534 });
  const result = familyParity({ plan, failures: { input: ['input: MUXUI_FIGMA_COMPONENTS_PART_MISSING'] }, families: ['button', 'input'], snapshot, exceptions: [stale('button'), stale('input')] });
  assert.deepEqual(result.button, { failures: [], remaining: [], unused: [stale('button')] });
  // A family that failed to measure keeps its error and does not report its pins as unused.
  assert.deepEqual(result.input, { failures: ['input: MUXUI_FIGMA_COMPONENTS_PART_MISSING'], remaining: [], unused: [] });
});

test('the mode audit reports what unifyModes refuses, and unbound fields, pinned by token or value without rules', () => {
  const token = (id, line) => ({ kind: 'token', token: id, rule: `.muxui-x (packages/react/generated/styles.css:${line})` });
  const byMode = (light, dark) => Object.fromEntries(MODES.map(({ key: mode, colorScheme }) => [mode, colorScheme === 'light' ? light : dark]));
  const swap = (light, dark) => byMode(token(light, 10), token(dark, 20));
  const measurement = {
    family: 'list-box',
    modes: MODES.map(({ key: mode }) => mode),
    variants: [{ key, parts: {
      // Accepted: ListBox's surfaces render the same colour in each mode; Popover's text and outline alias border/popup.
      root: { properties: {
        'background-color': swap('semantic.surface.raised-opaque', 'semantic.surface.canvas'),
        'outline-color': swap('semantic.content.on-strong', 'semantic.color.neutral-default-90'),
        'border-top-width': byMode({ kind: 'literal', value: '1px', rule: 'a (x:1)' }, { kind: 'literal', value: '1px', rule: 'b (x:2)' }),
      } },
      text: { properties: { color: swap('semantic.content.on-strong', 'semantic.color.neutral-default-90') } },
      // Refused: no variable has ListBox's selected, focused item colours.
      'item-1': { properties: { 'background-color': swap('semantic.color.neutral-90', 'semantic.color.neutral-default-94') } },
    } }],
  };
  const audited = auditModes(measurement, { source, exported });
  const { inconsistencies } = audited;
  const { root, text } = audited.measurement.variants[0].parts;
  assert.deepEqual([root.properties['background-color'], root.properties['outline-color'], text.properties.color].map((values) => [...new Set(Object.values(values).map(({ token: id }) => id))]), [['semantic.surface.raised-opaque'], ['semantic.border.popup'], ['semantic.border.popup']]);
  const spec = { coverage: { 'list-box': { exceptions: [{ part: 'label', field: 'fills', status: 'unbound', reason: 'The colour comes from outside the component instance.', value: 'a (x:1)' }, { part: 'root', field: 'fills', status: 'literal', reason: 'Transparent.' }] } } };
  const audit = auditEntries({ measurement: audited.measurement, inconsistencies, spec });
  assert.deepEqual(audit, [
    { field: 'modeConsistency:item-1.background-color', variant: key, variants: [key], generator: byMode('semantic.color.neutral-90', 'semantic.color.neutral-default-94') },
    { field: 'unbound:label.fills', generator: 'The colour comes from outside the component instance.' },
  ]);
  // Reported whether or not the library has the set, and pinned like any value field (with a set).
  const plan = { families: { 'list-box': [{ name: 'ListBox', layout: {}, bindings: {}, audit, audited: [key] }] } };
  assert.deepEqual(compareValues(plan, { families: {} }).map(({ field, variant }) => [field, variant]), [['modeConsistency:item-1.background-color', key], ['unbound:label.fills', undefined]]);
  const pin = { family: 'list-box', field: 'modeConsistency:item-1.background-color', variant: key, library: null, generator: audit[0].generator, reason: 'No library variable has these colours per mode.', issue: 534 };
  assert.deepEqual(exceptionProblems([{ ...pin, set: 'ListBox' }]), []);
  assert.deepEqual(exceptionProblems([pin, { ...pin, set: 'ListBox', variant: undefined }]), [
    'exception 0 (list-box modeConsistency:item-1.background-color): modeConsistency:item-1.background-color needs a set',
    'exception 1 (list-box modeConsistency:item-1.background-color): a modeConsistency pin names the variant it was found in',
  ]);
  // A mode pin matches on field and values whatever variant it names; the variant is its witness.
  const other = 'state=hovered';
  const setPin = { ...pin, set: 'ListBox' };
  const witnessPlan = (variants) => ({ families: { 'list-box': [{ name: 'ListBox', layout: {}, bindings: {}, audit: [{ ...audit[0], variants }], audited: [key, other] }] } });
  const parityOf = (plan, exceptions) => familyParity({ plan, failures: {}, families: ['list-box'], snapshot: { families: {} }, exceptions })['list-box'];
  assert.deepEqual(parityOf(witnessPlan([key, other]), [{ ...setPin, variant: other }]), { failures: [], remaining: [], unused: [] });
  // A measured witness without the refusal fails, even when the pin matches it in another variant; an unmeasured one is the full compile's to judge.
  assert.deepEqual(parityOf(witnessPlan([key]), [{ ...setPin, variant: other }]).unused, [{ ...setPin, variant: other }]);
  assert.deepEqual(parityOf(witnessPlan([key]), [{ ...setPin, variant: 'state=pressed' }]).unused, []);
  // A mode pin that pins nothing fails value parity when the audit measured its variant.
  const stalePin = { ...setPin, field: 'modeConsistency:item-2.background-color' };
  const elsewhere = { ...stalePin, variant: 'variant=secondary,state=rest' };
  assert.deepEqual(parityOf({ families: { 'list-box': [{ name: 'ListBox', layout: {}, bindings: {}, audited: [key] }] } }, [stalePin, elsewhere]).unused, [stalePin]);
  // The full compile fails a pin that pins nothing, and one whose named variant lacks the refusal it pins elsewhere.
  const resolvedSets = [{ key: 'list-box', family: 'list-box', name: 'ListBox' }];
  const wrongWitness = { ...setPin, variant: other };
  assert.deepEqual(unusedModePins({ resolvedSets, measurements: [measurement], source, exported, preferred: new Map(), exceptions: [setPin, stalePin] }), [stalePin]);
  assert.deepEqual(unusedModePins({ resolvedSets, measurements: [measurement], source, exported, preferred: new Map(), exceptions: [wrongWitness] }), [wrongWitness]);
});

test('the mode audit measures the default variant and a capped sample spread over states and axes', () => {
  const variants = [];
  for (const size of ['sm', 'md', 'lg']) for (const tone of ['a', 'b', 'c', 'd']) for (const state of ['idle', 'hovered', 'pressed', 'disabled']) {
    variants.push({ key: `size=${size},tone=${tone},state=${state}`, axes: { size, tone }, state, effect: { pseudo: [], attributes: [], parts: [] } });
  }
  const resolved = { anatomy: { rest: 'idle', parts: [{ id: 'root' }] }, variants, defaultVariant: variants[0] };
  // The sample beside the default: three more states of the base, two sizes and three tones at rest, and a diagonal of three states.
  assert.equal(auditVariants(resolved, 20).length, 12);
  // Capped, one from each state and changed-axes group: every state, and both axes at rest.
  assert.deepEqual(auditVariants(resolved).map(({ key }) => key), [
    'size=sm,tone=a,state=idle',
    'size=sm,tone=a,state=hovered', 'size=sm,tone=a,state=pressed', 'size=sm,tone=a,state=disabled',
    'size=sm,tone=b,state=idle', 'size=sm,tone=b,state=hovered', 'size=sm,tone=c,state=pressed', 'size=sm,tone=d,state=disabled',
    'size=md,tone=a,state=idle',
  ]);
  assert.equal(AUDIT_SAMPLE_LIMIT, 8);
  // A set of many parts samples only what its part budget holds, the most spread first: here the default and three more.
  const heavy = { ...resolved, anatomy: { ...resolved.anatomy, parts: Array.from({ length: AUDIT_PART_BUDGET / 4 }, (_, index) => ({ id: `part-${index}` })) } };
  assert.deepEqual(auditVariants(heavy).map(({ key }) => key), [
    'size=sm,tone=a,state=idle',
    'size=sm,tone=a,state=hovered', 'size=sm,tone=a,state=pressed', 'size=sm,tone=a,state=disabled',
  ]);
});

test('a group file\'s shards split its sorted families between them', () => {
  const families = ['tabs', 'card', 'list-box', 'menu', 'tree'];
  assert.deepEqual(shardItems(families, undefined), ['card', 'list-box', 'menu', 'tabs', 'tree']);
  assert.deepEqual([shardItems(families, '1/2'), shardItems(families, '2/2')], [['card', 'menu', 'tree'], ['list-box', 'tabs']]);
  assert.throws(() => shardItems(families, '3/2'), /MUXUI_TEST_SHARD must be i\/n with 1 <= i <= n, not 3\/2/u);
});
