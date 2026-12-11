import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAnatomy } from '../src/anatomy.mjs';
import { planComponentBatches } from '../src/batches.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { applyAll, createFakeFigma, SANDBOX_FILE_KEY, seededSpec, tokenExport } from './fake-figma.mjs';
import { anatomy, catalogRecord, reactTypes } from './fixtures/widget-group-record.mjs';

const { source } = await loadTokenSource();
const spec = seededSpec(resolveAnatomy(anatomy, { catalogRecord, reactTypes }), source);
const planFor = (compiled, options = {}) => planComponentBatches(compiled, { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY, ...options });

const byTag = (root, id) => root.findAll((node) => node.getSharedPluginData('muxui', 'id') === id)[0];
const generatedPage = (pages) => pages.find((page) => page.getSharedPluginData('muxui', 'id') === 'page:generated');
const plain = (key) => key.replace(/#[^#]*$/u, '');
// Property definitions by plain name, with preferred values as node tags.
const definitions = (owner, page) => Object.fromEntries(Object.entries(owner.componentPropertyDefinitions).map(([key, { type, defaultValue, preferredValues }]) => [plain(key), {
  type,
  ...(type === 'SLOT' ? {} : { default: defaultValue }),
  ...(preferredValues ? { preferred: preferredValues.map(({ type: kind, key: componentKey }) => [kind, page.findAll((node) => node.key === componentKey)[0].getSharedPluginData('muxui', 'id')]) } : {}),
}]));
const references = (node) => Object.fromEntries(Object.entries(node.componentPropertyReferences ?? {}).map(([field, key]) => [field, plain(key)]));

test('a record with three components builds sets, a standalone component, properties, a filled slot, instances and a mode', async () => {
  const { figma, state, pages, collections } = createFakeFigma(source);
  const plan = planFor(spec);
  // The instanced sets come first, glyphs before them.
  assert.deepEqual(plan.map(({ job, variants }) => [job, Object.keys(variants)]), [
    ['glyphs', []],
    ['variants+properties', ['widget-group%2FItem', 'widget-group%2F.Arrow', 'widget-group']],
    ['layout', []],
    ['preview', []],
  ]);
  const first = await applyAll(figma, plan);
  assert.deepEqual([first.errors, first.orphans], [[], []]);
  const page = generatedPage(pages);

  // Everything on the page, and every component and set, is under .Generated/.
  assert.deepEqual(page.children.filter(({ name }) => !name.startsWith('.Generated/')), []);
  assert.deepEqual(page.children.map(({ type, name }) => `${type} ${name}`).sort(), [
    'COMPONENT .Generated/Lucide/check',
    'COMPONENT .Generated/Lucide/chevron-left',
    'COMPONENT .Generated/Lucide/chevron-right',
    'COMPONENT .Generated/WidgetGroup',
    'COMPONENT_SET .Generated/.Arrow',
    'COMPONENT_SET .Generated/Item',
    'FRAME .Generated/Preview/Item',
    'FRAME .Generated/Preview/WidgetGroup',
  ]);
  const item = byTag(page, 'component-set:widget-group%2FItem');
  const arrow = byTag(page, 'component-set:widget-group%2F.Arrow');
  const group = byTag(page, 'component:widget-group/_');
  assert.deepEqual([item.children.map(({ name }) => name), arrow.children.map(({ name }) => name)], [
    ['Tone=plain, State=idle', 'Tone=plain, State=hovered', 'Tone=bold, State=idle', 'Tone=bold, State=hovered'],
    ['Edge=before', 'Edge=after'],
  ]);

  // Item: text, instance-swap and boolean properties on the set, with preferred glyphs.
  assert.deepEqual(definitions(item, page), {
    Label: { type: 'TEXT', default: spec.families.find(({ name }) => name === 'Item').componentProperties[0].default },
    Icon: { type: 'INSTANCE_SWAP', default: byTag(page, 'glyph:lucide-check').id, preferred: [['COMPONENT', 'glyph:lucide-check'], ['COMPONENT', 'glyph:lucide-chevron-right']] },
    'Show icon': { type: 'BOOLEAN', default: true },
  });
  const itemIcolour = collections.find(({ name }) => name === 'Icon colour');
  for (const variant of item.children) {
    const [icon, label] = ['Icon', 'Label'].map((name) => variant.children.find((child) => child.name === name));
    assert.deepEqual([icon.name, references(icon), label.name, references(label)], ['Icon', { mainComponent: 'Icon', visible: 'Show icon' }, 'Label', { characters: 'Label' }]);
    assert.deepEqual(icon.explicitVariableModes, { [itemIcolour.id]: itemIcolour.modes.find(({ name }) => name === 'Primary').modeId });
  }

  // WidgetGroup: one Items slot property, its layer a slot holding two Item instances, and the exposed private arrow.
  assert.equal(group.parent.type, 'PAGE');
  assert.deepEqual(definitions(group, page), {
    Title: { type: 'TEXT', default: spec.families.find(({ name }) => name === 'WidgetGroup').componentProperties[0].default },
    'Show more': { type: 'BOOLEAN', default: false },
    Items: { type: 'SLOT', preferred: [['COMPONENT_SET', 'component-set:widget-group%2FItem']] },
  });
  const [title, items, more] = ['Title', 'Items', 'More'].map((name) => group.children.find((child) => child.name === name));
  assert.deepEqual([title.name, references(title)], ['Title', { characters: 'Title' }]);
  assert.deepEqual([items.type, items.name, references(items)], ['SLOT', 'Items', { slotContentId: 'Items' }]);
  assert.deepEqual(items.children.map((instance) => [instance.type, instance.name, instance.mainComponent.name, instance.mainComponent.parent.id]), [
    ['INSTANCE', 'Item', 'Tone=plain, State=idle', item.id],
    ['INSTANCE', 'Item', 'Tone=bold, State=idle', item.id],
  ]);
  assert.deepEqual([more.type, more.name, more.mainComponent.name, more.mainComponent.parent.id, more.isExposedInstance, references(more)], ['INSTANCE', 'More', 'Edge=after', arrow.id, true, { visible: 'Show more' }]);

  // Glyphs are one Vector each, styled on the instance's Vector.
  const glyph = byTag(page, 'glyph:lucide-chevron-right');
  assert.deepEqual(glyph.children.map(({ type, name }) => `${type} ${name}`), ['VECTOR Vector']);
  const chevron = arrow.children[1].children.find(({ name }) => name === 'Chevron');
  assert.deepEqual([chevron.mainComponent.id, chevron.children.map(({ name }) => name)], [glyph.id, ['Vector']]);

  // A rerun writes nothing.
  const writes = state.writes;
  const second = await applyAll(figma, plan);
  assert.deepEqual([second.created, second.updated, second.errors, second.orphans, state.writes], [0, 0, [], [], writes]);

  // A changed property default is edited in place.
  const changed = structuredClone(spec);
  changed.families.find(({ name }) => name === 'WidgetGroup').componentProperties[2].default = true;
  const third = await applyAll(figma, planFor(changed));
  assert.deepEqual([third.created, third.updatedIds, third.errors], [0, ['property:component-set:widget-group/Show more'], []]);
  assert.equal(definitions(group, page)['Show more'].default, true);
  assert.equal(state.removes, 0);
});

test('split into small batches, the record builds the same structure and one slot property', async () => {
  const whole = createFakeFigma(source);
  await applyAll(whole.figma, planFor(spec));
  const split = createFakeFigma(source);
  const plan = planFor(spec, { budgetBytes: 20_000 });
  assert.ok(plan.length > 5);
  const result = await applyAll(split.figma, plan);
  assert.deepEqual([result.errors, result.orphans], [[], []]);
  const shape = (pages) => {
    const page = generatedPage(pages);
    const describe = (node) => ({ type: node.type, name: node.name, refs: references(node), ...(node.children.length && node.type !== 'INSTANCE' ? { children: node.children.map(describe) } : {}) });
    return page.children.map(describe);
  };
  assert.deepEqual(shape(split.pages), shape(whole.pages));
  const group = byTag(generatedPage(split.pages), 'component:widget-group/_');
  assert.deepEqual(Object.keys(group.componentPropertyDefinitions).map(plain).sort(), ['Items', 'Show more', 'Title']);
});

test('a set removed while its components remain is rebuilt from them', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = generatedPage(pages);
  const old = byTag(page, 'component-set:widget-group%2FItem');
  const components = [...old.children];
  for (const component of components) page.appendChild(component);
  old.remove();

  const rebuilt = await applyAll(figma, plan);
  assert.deepEqual([rebuilt.errors, rebuilt.orphans], [[], []]);
  const item = byTag(page, 'component-set:widget-group%2FItem');
  assert.deepEqual([item.name, item.children.map(({ id }) => id)], ['.Generated/Item', components.map(({ id }) => id)]);
  assert.deepEqual(page.children.filter(({ name }) => !name.startsWith('.Generated/')), []);
  assert.deepEqual(Object.keys(definitions(item, page)), ['Label', 'Icon', 'Show icon']);
  const icon = components[0].children.find(({ name }) => name === 'Icon');
  assert.deepEqual(references(icon), { mainComponent: 'Icon', visible: 'Show icon' });
  const writes = state.writes;
  const settled = await applyAll(figma, plan);
  assert.deepEqual([settled.created, settled.updated, settled.errors, state.writes], [0, 0, [], writes]);
});

// The WidgetGroup component, its Items slot layer, and its SLOT property keys by plain name.
const slotState = (pages) => {
  const group = byTag(generatedPage(pages), 'component:widget-group/_');
  const items = group.children.find(({ name }) => name === 'Items');
  const slots = Object.entries(group.componentPropertyDefinitions).filter(([, { type }]) => type === 'SLOT').map(([key]) => plain(key));
  return { group, items, slots };
};

test('a slot left on its own property by an earlier run is pointed at the spec property on a rerun', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  // What a failed rename left behind: the layer on createSlot's own property, and no Items.
  const { group, items } = slotState(pages);
  const stray = group.addComponentProperty('Slot', 'SLOT', '');
  const itemsKey = items.componentPropertyReferences.slotContentId;
  items.componentPropertyReferences = { slotContentId: stray };
  group.deleteComponentProperty(itemsKey);

  const rerun = await applyAll(figma, plan);
  assert.deepEqual(rerun.errors, []);
  assert.deepEqual([references(items), slotState(pages).slots], [{ slotContentId: 'Items' }, ['Items']]);
  const writes = state.writes;
  const settled = await applyAll(figma, plan);
  assert.deepEqual([settled.created, settled.updated, settled.errors, state.writes], [0, 0, [], writes]);
});

test('a slot property that fails to be added is added on the rerun, and createSlot\'s own property is deleted', async () => {
  const { figma, pages } = createFakeFigma(source);
  // The first SLOT property the spec asks for fails once.
  let failures = 1;
  const createComponent = figma.createComponent;
  figma.createComponent = () => {
    const component = createComponent();
    const add = component.raw.addComponentProperty;
    component.raw.addComponentProperty = (name, type, ...rest) => {
      if (type === 'SLOT' && name !== 'Slot' && failures > 0) {
        failures -= 1;
        throw new Error('injected failure');
      }
      return add(name, type, ...rest);
    };
    return component;
  };
  const plan = planFor(spec);
  const first = await applyAll(figma, plan);
  assert.deepEqual(first.errors.map(({ id }) => id), ['property:component-set:widget-group/Items', 'component:widget-group/_/items']);
  assert.deepEqual(slotState(pages).slots, ['Slot']);

  const rerun = await applyAll(figma, plan);
  assert.deepEqual(rerun.errors, []);
  const { items, slots } = slotState(pages);
  assert.deepEqual([items.type, references(items), slots], ['SLOT', { slotContentId: 'Items' }, ['Items']]);
});

test('the planner refuses unknown instance targets, modes and tokens', () => {
  const broken = (change) => {
    const copy = structuredClone(spec);
    change(copy);
    return () => planFor(copy);
  };
  const group = (copy) => copy.families.find(({ name }) => name === 'WidgetGroup');
  assert.throws(broken((copy) => { group(copy).variants[0].node.children[2].of = 'widget-group/Missing'; }), /MUXUI_FIGMA_COMPONENTS_INSTANCE_TARGET: .*widget-group\/Missing/u);
  assert.throws(broken((copy) => { group(copy).variants[0].node.children[2].values = { Edge: 'middle' }; }), /Edge=middle/u);
  assert.throws(broken((copy) => { copy.families[1].variants[0].node.children[0].modes = [{ collection: 'Icon colour', mode: 'primary' }]; }), /MUXUI_FIGMA_COMPONENTS_MODE: .*mode primary/u);
  assert.throws(broken((copy) => { copy.families[1].variants[0].node.fills = [{ token: 'semantic.no-such-token' }]; }), /MUXUI_FIGMA_COMPONENTS_TOKEN_UNMAPPED/u);
  assert.throws(broken((copy) => { group(copy).componentProperties[1].preferred = ['lucide/anchor']; }), /no part draws/u);
});
