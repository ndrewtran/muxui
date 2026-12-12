import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveAnatomy } from '../src/anatomy.mjs';
import { canonicalJson } from '@muxui/schema';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { internSubtrees, planComponentBatches, writeBatchScripts } from '../src/batches.mjs';
import { loadTokenSource } from '../src/measure.mjs';
import { compileComponentSpec } from '../src/spec.mjs';
import { applyAll, createFakeFigma, SANDBOX_FILE_KEY, tokenExport } from './fake-figma.mjs';
import { catalogRecord, reactTypes, syntheticAnatomy, syntheticMeasurement } from './support.mjs';

const { source } = await loadTokenSource();
const [resolved] = resolveAnatomy(syntheticAnatomy(), { catalogRecord, reactTypes });
const spec = compileComponentSpec({ resolvedSets: [resolved], measurements: [syntheticMeasurement(resolved)], source, exported: tokenExport(source) });

const planFor = (compiled, options = {}) => planComponentBatches(compiled, { exported: tokenExport(source), fileKey: SANDBOX_FILE_KEY, ...options });
const AsyncFunction = (async () => {}).constructor;
const byTag = (root, id) => root.findAll((node) => node.getSharedPluginData('muxui', 'id') === id)[0];

test('applier creates, then no-ops, updates a changed binding, and reports a removed variant without deleting', async () => {
  const { figma, state, pages, untouched, variableId } = createFakeFigma(source);
  const plan = planFor(spec);
  const first = await applyAll(figma, plan);
  // The new set's first placement on the canvas is its only layout update.
  assert.deepEqual([first.errors, first.orphans, first.updatedIds], [[], [], ['layout:component-set:button']]);
  assert.ok(first.created > spec.families[0].variants.length);

  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  assert.equal(page.name, 'Generated');
  assert.deepEqual([...state.createdOn], ['Generated']);
  assert.deepEqual([pages[0].children.length, pages[1].children], [0, [untouched]]);
  const set = byTag(page, 'component-set:button');
  assert.deepEqual([set.name, set.children.length], ['.Generated/Button', spec.families[0].variants.length]);
  const primary = byTag(page, 'component:button/variant=primary,state=rest');
  assert.equal(primary.name, 'Variant=primary, State=rest');
  assert.equal(primary.fills[0].boundVariables.color.id, variableId('semantic.selection.track'));
  assert.equal(primary.boundVariables.minHeight.id, variableId('component.button.min-height'));
  const label = byTag(page, 'component:button/variant=primary,state=rest/label');
  assert.deepEqual([label.characters, label.boundVariables.fontSize.id, label.opacity], ['Button', variableId('semantic.typography.label-m-font-size'), 1]);
  assert.equal(byTag(page, 'component:button/variant=primary,state=disabled/label').opacity, 0.45);
  const focus = byTag(page, 'component:button/variant=primary,state=focus-visible');
  assert.deepEqual(focus.effects.map(({ spread, boundVariables }) => [spread, boundVariables.color.id]), [[4, variableId('semantic.focus.ring')], [2, variableId('semantic.focus.inner')]]);
  assert.equal(focus.clipsContent, true);
  const ring = byTag(page, 'component:button/variant=ghost,state=focus-visible/root-ring-2');
  assert.deepEqual([ring.layoutPositioning, ring.x, ring.width - ring.parent.width, ring.strokes[0].boundVariables.color.id], ['ABSOLUTE', -4, 8, variableId('semantic.focus.ring')]);
  const glyph = byTag(page, 'glyph:lucide-check');
  assert.deepEqual([glyph.name, glyph.fills, glyph.children.map(({ name }) => name)], ['.Generated/Lucide/check', [], ['Vector']]);
  const icon = byTag(page, 'component:button/variant=primary,state=rest/icon');
  assert.deepEqual([icon.type, icon.children.map(({ name }) => name)], ['INSTANCE', ['Vector']]);
  assert.equal(icon.children[0].strokes[0].boundVariables.color.id, variableId('semantic.action.foreground'));

  const row = byTag(page, 'preview:button/Dark');
  assert.equal(row.parent.name, '.Generated/Preview/Button');
  assert.deepEqual(Object.values(row.explicitVariableModes), ['color:1', 'size:0']);
  assert.deepEqual(row.children.map((instance) => instance.mainComponent.name), ['Variant=primary, State=rest', 'Variant=ghost, State=focus-visible']);

  const writes = state.writes;
  const second = await applyAll(figma, plan);
  assert.deepEqual([second.created, second.updated, second.errors, second.orphans, state.writes], [0, 0, [], [], writes]);

  // Layout counts: a moved variant or set is an update; float drift within tolerance is not.
  primary.x += 10;
  byTag(page, 'component-set:button').y += 0.001;
  const moved = await applyAll(figma, plan);
  assert.deepEqual([moved.created, moved.updated, moved.updatedIds, moved.errors], [0, 1, ['layout:component-set:button'], []]);
  const settled = await applyAll(figma, plan);
  assert.deepEqual([settled.created, settled.updated], [0, 0]);

  const changed = structuredClone(spec);
  changed.families[0].variants[0].node.fills = [{ token: 'semantic.surface.strong' }];
  const third = await applyAll(figma, planFor(changed));
  assert.deepEqual([third.created, third.updated, third.errors], [0, 1, []]);
  assert.equal(primary.fills[0].boundVariables.color.id, variableId('semantic.surface.strong'));

  const removed = structuredClone(changed);
  removed.families[0].variants = removed.families[0].variants.filter(({ key }) => key !== 'variant=ghost,state=disabled');
  const fourth = await applyAll(figma, planFor(removed));
  assert.deepEqual([fourth.created, fourth.updated, fourth.orphans], [0, 0, ['component:button/variant=ghost,state=disabled']]);
  assert.equal(state.removes, 0);
  assert.equal(set.children.length, spec.families[0].variants.length);
});

test('batches are deterministic, fit the byte budget, lead with glyphs, and end with the orphan check and preview', () => {
  assert.equal(canonicalJson(planFor(structuredClone(spec))), canonicalJson(planFor(spec)));
  for (const budgetBytes of [40_000, 30_000]) {
    const plan = planFor(spec, { budgetBytes });
    const seen = [];
    for (const { bytes, script } of plan) {
      assert.ok(bytes <= budgetBytes && new TextEncoder().encode(script).length === bytes);
      const payload = JSON.parse(/^const payload = (.*);$/mu.exec(script)[1]);
      seen.push(...payload.sets.flatMap((set) => set.variants.map((variant) => (variant.$ === undefined ? variant.id : payload.defs[variant.$].id))));
    }
    assert.deepEqual([plan[0].job, plan[0].glyphs, plan[0].variants], ['glyphs', 1, {}]);
    assert.deepEqual(plan.slice(-2).map(({ job }) => job), ['layout', 'preview']);
    assert.deepEqual(seen, spec.families[0].variants.map(({ id }) => id));
  }
  assert.throws(() => planFor(spec, { budgetBytes: 15_000 }), /MUXUI_FIGMA_COMPONENTS_BATCH_ITEM_TOO_LARGE/u);
  const { defs, value } = internSubtrees({ a: [{ long: 'repeated-subtree-value' }, { long: 'repeated-subtree-value' }] });
  assert.deepEqual([defs, value], [[{ long: 'repeated-subtree-value' }], { a: [{ $: 0 }, { $: 0 }] }]);
});

test('every script refuses any file but the sandbox it was built for, and no key builds no scripts', async () => {
  const refused = [
    [{ fileKey: 'SomeOtherFile0002' }, /MUXUI_FIGMA_WRONG_FILE/u],
    [{ fileKey: undefined }, /MUXUI_FIGMA_WRONG_FILE/u],
    // The right key without the marker, or with another value, is refused too.
    [{ sandbox: false }, /MUXUI_FIGMA_NOT_SANDBOX/u],
    [{ marker: '0' }, /MUXUI_FIGMA_NOT_SANDBOX/u],
  ];
  for (const [options, expected] of refused) {
    const { figma, state, pages } = createFakeFigma(source, options);
    if (options.marker) figma.root.setSharedPluginData('muxui', 'sandbox', options.marker);
    for (const { script } of planFor(spec)) {
      await assert.rejects(() => new AsyncFunction('figma', script)(figma), expected);
    }
    assert.deepEqual([state.writes, state.lockWrites, pages.length], [0, 0, 2]);
  }
  for (const fileKey of [undefined, '', 'has spaces and quotes "']) {
    assert.throws(() => planFor(spec, { fileKey }), /MUXUI_FIGMA_COMPONENTS_SANDBOX_KEY/u);
  }
  // The guards are the first statements, before the payload or any Figma call.
  assert.ok(planFor(spec).every(({ script }) => script.split('\n')[1].startsWith(`if (figma.fileKey !== "${SANDBOX_FILE_KEY}") throw`)));
  assert.ok(planFor(spec).every(({ script }) => script.split('\n')[2].startsWith(`if (figma.root.getSharedPluginData('muxui', 'sandbox') !== '1') throw`)));
});

test('scripts are written to a temporary folder or a named one outside the repository, never inside it', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'muxui-figma-test-'));
  try {
    const plan = planFor(spec).slice(0, 2);
    const repository = join(scratch, 'repository');
    const temporary = await writeBatchScripts(plan, { repository });
    try {
      assert.ok(temporary.startsWith(join(tmpdir(), 'muxui-figma-batches-')));
      assert.deepEqual(await readdir(temporary), ['muxui-figma-batch-1.js', 'muxui-figma-batch-2.js']);
      assert.equal(await readFile(join(temporary, 'muxui-figma-batch-2.js'), 'utf8'), plan[1].script);
    } finally {
      await rm(temporary, { recursive: true });
    }
    const named = join(scratch, 'scripts');
    assert.equal(await writeBatchScripts(plan, { repository, out: named }), named);
    assert.deepEqual(await readdir(named), ['muxui-figma-batch-1.js', 'muxui-figma-batch-2.js']);

    // Inside the repository, directly or through a link, nothing is made.
    await mkdir(repository);
    await symlink(repository, join(scratch, 'link'));
    for (const out of [repository, join(repository, 'new', 'folder'), join(scratch, 'link', 'new')]) {
      await assert.rejects(() => writeBatchScripts(plan, { repository, out }), /MUXUI_FIGMA_COMPONENTS_SCRIPT_FOLDER/u);
    }
    assert.deepEqual(await readdir(repository), []);
    // The default repository is this one.
    await assert.rejects(() => writeBatchScripts(plan, { out: join(import.meta.dirname, 'never') }), /MUXUI_FIGMA_COMPONENTS_SCRIPT_FOLDER/u);
  } finally {
    await rm(scratch, { recursive: true });
  }
});

const LOCK = ['muxui', 'lock'];
const MINUTE = 60_000;

test('a run holds a lock on the Generated page: a second run refuses while it is recent, and every run releases its own', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = pages[2];
  assert.equal(page.getSharedPluginData(...LOCK), '');
  assert.ok(state.lockWrites > 0);

  // Run A waits inside the bindings module, holding the lock; run B refuses and writes nothing.
  let resume;
  const styles = figma.getLocalTextStylesAsync;
  figma.getLocalTextStylesAsync = () => new Promise((resolve) => { resume = () => resolve(styles()); });
  const first = new AsyncFunction('figma', plan[1].script)(figma);
  await new Promise((resolve) => setImmediate(resolve));
  const held = page.getSharedPluginData(...LOCK);
  assert.ok(Date.now() - Number(held) < MINUTE);
  figma.getLocalTextStylesAsync = styles;
  const writes = state.writes;
  const lockWrites = state.lockWrites;
  const second = await new AsyncFunction('figma', plan[1].script)(figma);
  assert.match(second.errors[0].message, /^MUXUI_FIGMA_RUN_LOCKED: /u);
  assert.deepEqual([second.created, second.updated, state.writes, state.lockWrites, page.getSharedPluginData(...LOCK)], [0, 0, writes, lockWrites, held]);
  resume();
  assert.deepEqual([(await first).errors, page.getSharedPluginData(...LOCK)], [[], '']);

  // A lock older than ten minutes is stale: the run goes ahead and clears it.
  page.setSharedPluginData(...LOCK, String(Date.now() - 11 * MINUTE));
  assert.deepEqual([(await applyAll(figma, plan)).errors, page.getSharedPluginData(...LOCK)], [[], '']);

  // A run that throws still releases its lock.
  const variables = figma.variables.getLocalVariablesAsync;
  figma.variables.getLocalVariablesAsync = async () => { throw new Error('injected failure'); };
  await assert.rejects(() => new AsyncFunction('figma', plan[1].script)(figma), /injected failure/u);
  figma.variables.getLocalVariablesAsync = variables;
  assert.equal(page.getSharedPluginData(...LOCK), '');
});

test('the applier leaves untagged children in place and never writes another page', async () => {
  const { figma, state, pages, untouched } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const variant = byTag(pages[2], 'component:button/variant=primary,state=rest');
  const extra = figma.createFrame();
  variant.appendChild(extra);
  const rerun = await applyAll(figma, plan);
  assert.deepEqual([rerun.created, rerun.updated, rerun.errors, state.removes], [0, 0, [], 0]);
  assert.ok(variant.children.includes(extra));
  assert.deepEqual([state.nodeWrites.get(pages[1].id) ?? 0, state.nodeWrites.get(untouched.id) ?? 0, pages[1].children], [0, 0, [untouched]]);
});

// Writes `run` makes to each of `nodes`, so a test can require zero.
async function writesDuring(state, nodes, run) {
  const before = nodes.map(({ id }) => state.nodeWrites.get(id) ?? 0);
  const result = await run();
  return { result, writes: nodes.map(({ id }, index) => (state.nodeWrites.get(id) ?? 0) - before[index]) };
}

const STAMP = ['muxui', 'node'];
const stampOf = (node) => node.getSharedPluginData(...STAMP);
const tagged = (root) => root.findAll((node) => node.type !== 'INSTANCE' && node.getSharedPluginData('muxui', 'id') !== '' && !(node.parent && node.parent.type === 'INSTANCE'));
// Every tagged node the applier collects: instances too, but never an instance's sublayers.
const collected = (root) => root.findAll((node) => {
  if (node.getSharedPluginData('muxui', 'id') === '') return false;
  for (let parent = node.parent; parent; parent = parent.parent) if (parent.type === 'INSTANCE') return false;
  return true;
});

test('a designer instance of a variant is not owned and stays untouched, even in a preview row', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = pages[2];
  const set = byTag(page, 'component-set:button');
  const primary = byTag(page, 'component:button/variant=primary,state=rest');
  const designerFrame = figma.createFrame();
  page.appendChild(designerFrame);
  const instance = primary.createInstance();
  designerFrame.appendChild(instance);
  const withInstance = await writesDuring(state, [instance, designerFrame], () => applyAll(figma, plan));
  assert.deepEqual([withInstance.result.created, withInstance.result.updated, withInstance.result.errors, withInstance.result.copies, withInstance.writes], [0, 0, [], [], [0, 0]]);
  assert.deepEqual([instance.parent.id, primary.parent.id], [designerFrame.id, set.id]);

  // In a preview row it reports the variant's tag, but it is neither owned nor an orphan.
  const row = byTag(page, 'preview:button/Light');
  row.appendChild(instance);
  const inRow = await writesDuring(state, [instance], () => applyAll(figma, plan));
  assert.deepEqual([inRow.result.created, inRow.result.updated, inRow.result.errors, inRow.result.orphans, inRow.writes], [0, 0, [], [], [0]]);
});

test('a copy carries the stamp under a new ID: reported, never adopted, and the original keeps updating', async () => {
  const { figma, state, pages, variableId } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = pages[2];
  const set = byTag(page, 'component-set:button');
  const id = 'component:button/variant=primary,state=rest';
  const primary = byTag(page, id);
  assert.equal(stampOf(primary), primary.id);

  const copy = primary.clone();
  assert.deepEqual([copy.getSharedPluginData('muxui', 'id'), stampOf(copy), copy.id !== primary.id], [id, primary.id, true]);
  const copyNodes = [copy, ...copy.findAll(() => true)];
  const duplicated = await writesDuring(state, copyNodes, () => applyAll(figma, plan));
  assert.deepEqual([duplicated.result.created, duplicated.result.updated, duplicated.result.errors, duplicated.writes.every((count) => count === 0)], [0, 0, [], true]);
  // Every batch indexes ownership itself, so each one reports the copy.
  assert.deepEqual([...new Set(duplicated.result.copies.map(({ id: tag, node, stamp }) => `${tag} ${node} ${stamp}`))], [`${id} ${copy.id} ${primary.id}`]);

  // The original still updates while the copy exists.
  const changed = structuredClone(spec);
  changed.families[0].variants[0].node.fills = [{ token: 'semantic.surface.strong' }];
  const updated = await writesDuring(state, copyNodes, () => applyAll(figma, planFor(changed)));
  assert.deepEqual([updated.result.created, updated.result.updated, updated.result.errors, updated.writes.every((count) => count === 0)], [0, 1, [], true]);
  assert.equal(primary.fills[0].boundVariables.color.id, variableId('semantic.surface.strong'));
  assert.notEqual(copy.fills[0].boundVariables.color.id, variableId('semantic.surface.strong'));

  // With the original gone, the copy is still not adopted: a fresh variant is created.
  primary.remove();
  const replaced = await writesDuring(state, copyNodes, () => applyAll(figma, plan));
  assert.deepEqual([replaced.result.errors, replaced.writes.every((count) => count === 0), copy.parent.id], [[], true, page.id]);
  assert.ok(replaced.result.created > 1);
  const fresh = set.children.find((child) => child.getSharedPluginData('muxui', 'id') === id);
  assert.deepEqual([fresh.id !== copy.id, stampOf(fresh)], [true, fresh.id]);
  const settled = await applyAll(figma, plan);
  assert.deepEqual([settled.created, settled.updated, settled.errors, settled.copies.length > 0], [0, 0, [], true]);
});

test('a duplicated part and a mismatched stamp are reported and never written', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const primary = byTag(pages[2], 'component:button/variant=primary,state=rest');
  const label = primary.children.find(({ type }) => type === 'TEXT');
  const labelCopy = label.clone();
  primary.appendChild(labelCopy);
  const part = await writesDuring(state, [label, labelCopy], () => applyAll(figma, plan));
  assert.deepEqual([part.result.created, part.result.updated, part.result.errors, part.writes], [0, 0, [], [0, 0]]);
  assert.deepEqual([...new Set(part.result.copies.map(({ node }) => node))], [labelCopy.id]);
  labelCopy.remove();

  // A stamp naming another node marks a copy, whatever its origin.
  label.setSharedPluginData(...STAMP, 'I:999');
  const mismatched = await writesDuring(state, [label], () => applyAll(figma, plan));
  assert.deepEqual([mismatched.result.errors, mismatched.writes, label.parent.id], [[], [0], primary.id]);
  assert.deepEqual([...new Set(mismatched.result.copies.map(({ id, node, stamp }) => `${id} ${node} ${stamp}`))], [`component:button/variant=primary,state=rest/label ${label.id} I:999`]);
});

test('unstamped legacy nodes are adopted once and stamped; two unstamped nodes with one tag are left alone', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = pages[2];
  const owned = [page, ...collected(page)];
  for (const node of owned) node.data.delete('muxui/node');
  // Glyph-part and preview instances are legacy too. Once the run adopts their
  // main component they read its stamp, which must still count as unstamped.
  assert.ok(owned.filter((node) => node.type === 'INSTANCE').length > 0);
  assert.ok(owned.every((node) => stampOf(node) === ''));

  const writes = state.writes;
  const migrated = await applyAll(figma, plan);
  assert.deepEqual([migrated.created, migrated.updated, migrated.errors, migrated.orphans, migrated.copies, state.removes], [0, 0, [], [], [], 0]);
  // Only stamps were written: one per legacy node, once.
  assert.deepEqual([migrated.stamped, state.writes - writes], [owned.length, owned.length]);
  assert.ok(owned.every((node) => stampOf(node) === node.id));
  const after = state.writes;
  const rerun = await applyAll(figma, plan);
  assert.deepEqual([rerun.created, rerun.updated, rerun.stamped, rerun.errors, state.writes], [0, 0, 0, [], after]);

  // An unstamped node beside its stamped original is a copy: reported, never written.
  const primary = byTag(page, 'component:button/variant=primary,state=rest');
  const stray = primary.clone();
  stray.data.delete('muxui/node');
  const beside = await writesDuring(state, [primary, stray], () => applyAll(figma, plan));
  assert.deepEqual([beside.result.created, beside.result.updated, beside.result.stamped, beside.result.errors, beside.writes], [0, 0, 0, [], [0, 0]]);
  assert.deepEqual([...new Set(beside.result.copies.map(({ node, stamp }) => `${node} ${stamp}`))], [`${stray.id} `]);
  stray.remove();

  // A pre-stamp duplicate: both unstamped copies are reported and neither is written.
  primary.data.delete('muxui/node');
  const copy = primary.clone();
  const legacy = await writesDuring(state, [primary, copy], () => applyAll(figma, plan));
  assert.deepEqual([legacy.result.created, legacy.result.updated, legacy.result.stamped, legacy.writes], [0, 0, 0, [0, 0]]);
  assert.match(legacy.result.errors[0].message, new RegExp(`2 nodes carry this tag \\(${primary.id}, ${copy.id}\\)`, 'u'));
});

test('a duplicated Generated page is reported and ignored; two unstamped tagged pages stop the batch', async () => {
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(spec);
  await applyAll(figma, plan);
  const page = pages[2];
  // Figma's Duplicate page copies plugin data onto the new page.
  const copy = page.clone();
  assert.deepEqual([pages.length, copy.getSharedPluginData('muxui', 'id'), stampOf(copy)], [4, 'page:generated', page.id]);
  const duplicated = await writesDuring(state, [copy, ...copy.findAll(() => true)], () => applyAll(figma, plan));
  assert.deepEqual([duplicated.result.created, duplicated.result.updated, duplicated.result.errors, duplicated.writes.every((count) => count === 0)], [0, 0, [], true]);
  assert.deepEqual([...new Set(duplicated.result.copies.map(({ id, node }) => `${id} ${node}`))], [`page:generated ${copy.id}`]);

  // Before stamps the two pages are indistinguishable, so nothing is written.
  page.data.delete('muxui/node');
  copy.data.delete('muxui/node');
  const writes = state.writes;
  const guarded = await applyAll(figma, plan);
  assert.deepEqual([guarded.created, guarded.updated, state.writes], [0, 0, writes]);
  assert.match(guarded.errors[0].message, new RegExp(`2 pages carry this tag \\(${page.id}, ${copy.id}\\)`, 'u'));
});

test('an untagged Generated page is never adopted, and a changed glyph replaces only its own Vector', async () => {
  const fake = createFakeFigma(source);
  const { figma, pages, state } = fake;
  const designerPage = figma.createPage();
  designerPage.name = 'Generated';
  const plan = planFor(spec);
  const first = await applyAll(figma, plan.slice(0, 1));
  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  assert.equal(page.name, 'Generated (Mux UI)');
  assert.deepEqual(first.notices, ['created page Generated (Mux UI) because an untagged page named Generated exists']);
  assert.deepEqual([designerPage.getSharedPluginData('muxui', 'id'), designerPage.children], ['', []]);
  // The tagged page is reused without a notice.
  assert.deepEqual((await applyAll(figma, plan.slice(0, 1))).notices, []);

  const glyph = byTag(page, 'glyph:lucide-check');
  const extra = figma.createFrame();
  glyph.appendChild(extra);
  const changed = structuredClone(spec);
  changed.glyphs[0].svg = changed.glyphs[0].svg.replace('</svg>', '<path d="M1 1h2"></path></svg>');
  const replaced = glyph.children.find((child) => child.name === 'Vector');
  const removesBefore = state.removed.length;
  const rerun = await applyAll(figma, planFor(changed).slice(0, 1));
  assert.deepEqual([rerun.updated, rerun.errors], [1, []]);
  // Only the replaced Vector and the emptied SVG import frame are removed; the designer's frame stays.
  assert.deepEqual(state.removed.slice(removesBefore).map(({ id, type, tag }) => [id, type, tag]), [[replaced.id, 'VECTOR', 'glyph:lucide-check/vector'], [state.removed.at(-1).id, 'FRAME', '']]);
  assert.ok(glyph.children.includes(extra));
  assert.deepEqual([extra.getSharedPluginData('muxui', 'id'), extra.constraints], ['', undefined]);
  // Two paths flatten into one Vector again.
  assert.deepEqual(glyph.children.filter((child) => child !== extra).map((child) => [child.name, child.getSharedPluginData('muxui', 'id'), child.constraints.horizontal]), [
    ['Vector', 'glyph:lucide-check/vector', 'SCALE'],
  ]);
});

test('a text style is found by its Figma name', async () => {
  const { figma, pages } = createFakeFigma(source);
  const styled = structuredClone(spec);
  styled.families[0].variants[0].node.children.find(({ part }) => part === 'label').text.style = 'text-style:label-m';
  const plan = planFor(styled);
  assert.deepEqual((await applyAll(figma, plan)).errors, []);
  const label = byTag(pages[2], `${styled.families[0].variants[0].id}/label`);
  const style = (await figma.getLocalTextStylesAsync()).find(({ id }) => id === label.textStyleId);
  assert.equal(style.name, 'Label/M');
  const rerun = await applyAll(figma, plan);
  assert.deepEqual([rerun.created, rerun.updated, rerun.errors], [0, 0, []]);
});

test('a rotation is written, reruns unchanged, and goes back to 0 when the spec drops it', async () => {
  const { figma, pages } = createFakeFigma(source);
  const turned = structuredClone(spec);
  const icon = turned.families[0].variants[0].node.children.find(({ part }) => part === 'icon');
  icon.rotation = -90;
  await applyAll(figma, planFor(turned));
  const node = byTag(pages[2], `${turned.families[0].variants[0].id}/icon`);
  assert.equal(node.rotation, -90);
  const rerun = await applyAll(figma, planFor(turned));
  assert.deepEqual([rerun.created, rerun.updated, rerun.errors], [0, 0, []]);
  delete icon.rotation;
  const reset = await applyAll(figma, planFor(turned));
  assert.deepEqual([reset.updated, reset.errors, node.rotation], [1, [], 0]);
});

test('per-corner radii set each corner and rerun unchanged', async () => {
  const { figma, pages, variableId } = createFakeFigma(source);
  const cornered = structuredClone(spec);
  cornered.families[0].variants[0].node.radii = { topLeft: { token: 'semantic.control.radius' }, topRight: { value: 8 }, bottomRight: { value: 0 }, bottomLeft: { value: 2 } };
  const plan = planFor(cornered);
  await applyAll(figma, plan);
  const root = byTag(pages[2], cornered.families[0].variants[0].id);
  assert.deepEqual([root.boundVariables.topLeftRadius.id, root.topRightRadius, root.bottomRightRadius, root.bottomLeftRadius], [variableId('semantic.control.radius'), 8, 0, 2]);
  const rerun = await applyAll(figma, plan);
  assert.deepEqual([rerun.created, rerun.updated, rerun.errors], [0, 0, []]);
});

test('an auto-layout frame placed to fill its parent reruns unchanged', async () => {
  const { figma, pages, state } = createFakeFigma(source);
  const filled = structuredClone(spec);
  const root = filled.families[0].variants[0].node;
  // A Tabs-like selection surface: absolute, stretched over the root, laying out its own content.
  root.children.push({ part: 'surface', type: 'FRAME', name: 'surface', layout: { mode: 'HORIZONTAL', primary: 'MIN', counter: 'MIN', positioning: 'ABSOLUTE', placement: 'fill' }, fills: [] });
  const plan = planFor(filled);
  await applyAll(figma, plan);
  const surface = byTag(pages[2], `${filled.families[0].variants[0].id}/surface`);
  assert.deepEqual([surface.layoutPositioning, surface.width, surface.height, surface.layoutSizingHorizontal, surface.layoutSizingVertical], ['ABSOLUTE', surface.parent.width, surface.parent.height, 'FIXED', 'FIXED']);
  const writes = state.writes;
  const rerun = await applyAll(figma, plan);
  assert.deepEqual([rerun.created, rerun.updated, rerun.errors, state.writes], [0, 0, [], writes]);
});

test('a centred layer sits with its centre on its point, pinned to the edge it sits on, and moves back there on a rerun', async () => {
  const { figma, pages, state } = createFakeFigma(source);
  const centred = structuredClone(spec);
  const [first, second] = centred.families[0].variants;
  const thumb = (at) => ({ part: 'thumb', type: 'FRAME', name: 'thumb', width: { value: 20 }, height: { value: 20 }, layout: { mode: 'NONE', positioning: 'ABSOLUTE', placement: 'centre', at }, fills: [] });
  const plan = (at, other) => {
    first.node.children = [...first.node.children.filter(({ part }) => part !== 'thumb'), thumb(at)];
    second.node.children = [...second.node.children.filter(({ part }) => part !== 'thumb'), thumb(other)];
    return planFor(centred);
  };
  const placed = (variant) => {
    const node = byTag(pages[2], `${variant.id}/thumb`);
    return { node, parent: node.parent, values: [node.layoutPositioning, node.x, node.y, node.width, node.height, node.constraints.horizontal, node.constraints.vertical] };
  };
  // In a 100 px square parent: a horizontal thumb at value 100 (the end) and at value 0 (the start), on the middle line.
  const horizontal = plan({ x: 100, y: 50 }, { x: 0, y: 50 });
  await applyAll(figma, horizontal);
  assert.deepEqual([placed(first).parent.width, placed(first).parent.height], [100, 100]);
  assert.deepEqual(placed(first).values, ['ABSOLUTE', 90, 40, 20, 20, 'MAX', 'CENTER']);
  assert.deepEqual(placed(second).values, ['ABSOLUTE', -10, 40, 20, 20, 'MIN', 'CENTER']);
  const writes = state.writes;
  assert.deepEqual([(await applyAll(figma, horizontal)).updated, state.writes], [0, writes]);
  placed(first).node.x = 0;
  // The parent places its absolute children, so the move counts as its update.
  assert.deepEqual([(await applyAll(figma, horizontal)).updatedIds, placed(first).node.x], [[first.id], 90]);
  // Vertical thumbs on the middle line: at value 60, 40% from the top, and at value 0, on the bottom edge.
  await applyAll(figma, plan({ x: 50, y: 40 }, { x: 50, y: 100 }));
  assert.deepEqual(placed(first).values.slice(1), [40, 30, 20, 20, 'CENTER', 'CENTER']);
  assert.deepEqual(placed(second).values.slice(1), [40, 90, 20, 20, 'CENTER', 'MAX']);
  // Resized, a thumb follows the edge or centre it is pinned to and keeps its size.
  const bottom = placed(second);
  bottom.parent.resize(bottom.parent.width + 100, bottom.parent.height + 100);
  assert.deepEqual([bottom.node.x, bottom.node.y, bottom.node.width, bottom.node.height], [90, 190, 20, 20]);
});

test('a glyph instance draws its own stroke where React sets one, scaled like the component\'s', async () => {
  // 24 px icons over 12 px glyphs, so a stroke scaled the wrong way, or not at all, is caught.
  const size = { kind: 'literal', value: '1.5rem', computed: '24px', rule: '.muxui-button' };
  const measured = syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'icon' && (longhand === 'width' || longhand === 'height') ? size : undefined));
  for (const variant of measured.variants) if (variant.key.startsWith('variant=ghost')) variant.parts.icon.glyphStroke = 4;
  const stroked = compileComponentSpec({ resolvedSets: [resolved], measurements: [measured], source, exported: tokenExport(source) });
  const { figma, state, pages } = createFakeFigma(source);
  const plan = planFor(stroked);
  assert.deepEqual((await applyAll(figma, plan)).errors, []);
  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  // The fake imports every SVG at 12 px with a 1 px stroke; the icons are twice that.
  const icon = (key) => byTag(page, `component:button/${key}/icon`);
  assert.deepEqual([icon('variant=primary,state=rest').width, icon('variant=primary,state=rest').mainComponent.width], [24, 12]);
  const weight = (key) => icon(key).children[0].strokeWeight;
  assert.deepEqual([weight('variant=primary,state=rest'), weight('variant=ghost,state=rest')], [2, 8]);
  const writes = state.writes;
  const again = await applyAll(figma, plan);
  assert.deepEqual([again.created, again.updated, state.writes], [0, 0, writes]);
});

test('a variant over the budget is built by several scripts into the same tree, and a rerun writes nothing', async () => {
  const whole = planFor(spec);
  // The smallest budget the plan accepts: below the largest variant's whole script, so it is split.
  let [low, high] = [1, Math.max(...whole.map(({ bytes }) => bytes))];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    try {
      planFor(spec, { budgetBytes: middle });
      high = middle;
    } catch {
      low = middle + 1;
    }
  }
  const split = planFor(spec, { budgetBytes: low });
  assert.ok(split.every(({ bytes }) => bytes <= low));
  assert.ok(split.some(({ script }) => script.includes('"stub":true')));
  const tree = (node) => ({
    tag: node.getSharedPluginData('muxui', 'id'), type: node.type, name: node.name,
    ...Object.fromEntries(['x', 'y', 'width', 'height', 'fills', 'strokes', 'effects', 'opacity', 'layoutMode', 'layoutPositioning', 'characters', 'boundVariables'].map((field) => [field, node[field]])),
    children: node.children.filter((child) => child.getSharedPluginData('muxui', 'id')).map(tree),
  });
  const build = async (plan) => {
    const { figma, state, pages } = createFakeFigma(source);
    const first = await applyAll(figma, plan);
    assert.deepEqual([first.errors, first.orphans], [[], []]);
    const writes = state.writes;
    const again = await applyAll(figma, plan);
    assert.deepEqual([again.created, again.updated, again.errors, state.writes], [0, 0, [], writes]);
    const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
    return page.children.filter(({ type }) => type !== 'FRAME').map(tree);
  };
  assert.deepEqual(JSON.parse(JSON.stringify(await build(split)).replace(/"(?:VARIABLE|[A-Z_]+):\d+"/gu, '"id"')), JSON.parse(JSON.stringify(await build(whole)).replace(/"(?:VARIABLE|[A-Z_]+):\d+"/gu, '"id"')));
});

test('a tint fill draws an overlay of its colour with its opacity bound to the opacity variable', async () => {
  const opacity = 'color:component/taggroup/opacity/soft/default';
  const tint = { kind: 'tint', token: 'reference.color.cyan-50', opacity, percent: 12, rule: '.muxui-button' };
  const tinted = compileComponentSpec({ resolvedSets: [resolved], measurements: [syntheticMeasurement(resolved, (variant, part, longhand) => (part === 'root' && longhand === 'background-color' ? tint : undefined))], source, exported: tokenExport(source) });
  const { figma, pages, variableId } = createFakeFigma(source);
  assert.deepEqual((await applyAll(figma, planFor(tinted))).errors, []);
  const page = pages.find((candidate) => candidate.getSharedPluginData('muxui', 'id') === 'page:generated');
  const overlay = byTag(page, 'component:button/variant=primary,state=rest/root-overlay');
  assert.deepEqual([overlay.fills[0].boundVariables.color.id, overlay.boundVariables.opacity.id], [variableId('reference.color.cyan-50'), variableId(opacity)]);
});
