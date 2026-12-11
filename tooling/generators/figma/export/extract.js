// Read-only library structure export. Runs in the Figma desktop app through the Desktop Bridge
// plugin as an async function body with `figma` and `args`:
//   new AsyncFunction('figma', 'args', source)(figma, { base, fileKey, skip, budgetMs, only })
// and POSTs one file per page to <base>save/pages/<index>-<page>.json (see receive.mjs). It
// only reads the document: no property assignment, no create, delete, rename, move or set*
// call. `fileKey` is the library's key from MUXUI_FIGMA_LIBRARY_FILE_KEY; it refuses any other
// file. Pages past `budgetMs` are left for another run with the finished pages in `skip`.
const { base, fileKey, skip = [], budgetMs = 200000, only = null } = args;
if (!fileKey || figma.fileKey !== fileKey) throw new Error('MUXUI_FIGMA_WRONG_FILE: this export reads only the library named by MUXUI_FIGMA_LIBRARY_FILE_KEY');
const t0 = Date.now();
globalThis.__lsFetches = globalThis.__lsFetches || 0;
const post = async (name, body) => {
  globalThis.__lsFetches++;
  const r = await fetch(base + 'save/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (!r.ok) throw new Error('POST ' + name + ' ' + r.status);
};
await figma.loadAllPagesAsync();

const round = (n) => (typeof n === 'number' ? Math.round(n * 1000) / 1000 : n);
const plain = (v) => (v === figma.mixed ? 'mixed' : v);
const cols = await figma.variables.getLocalVariableCollectionsAsync();
const colById = new Map(cols.map((c) => [c.id, c]));
const modeName = (c, id) => (c && c.modes.find((m) => m.modeId === id)?.name) || id;
const varById = new Map((await figma.variables.getLocalVariablesAsync()).map((v) => [v.id, v]));
async function varRef(id) {
  let v = varById.get(id);
  if (!v) { try { v = await figma.variables.getVariableByIdAsync(id); } catch (e) {} if (v) varById.set(id, v); }
  if (!v) return { unresolved: id };
  return { variable: v.name, collection: colById.get(v.variableCollectionId)?.name ?? null, ...(v.remote ? { remote: true } : {}) };
}
const styleNames = new Map();
async function styleName(id) {
  if (!styleNames.has(id)) { let s = null; try { s = await figma.getStyleByIdAsync(id); } catch (e) {} styleNames.set(id, s ? s.name : { unresolved: id }); }
  return styleNames.get(id);
}
const pageOf = (n) => { while (n && n.type !== 'PAGE') n = n.parent; return n ? n.name : null; };
const compInfo = (c) => {
  if (!c) return null;
  if (c.remote) return { name: c.name, remote: true, key: c.key };
  if (c.type === 'COMPONENT' && c.parent && c.parent.type === 'COMPONENT_SET') return { componentSet: c.parent.name, name: c.name, page: pageOf(c), variant: c.variantProperties };
  return { name: c.name, page: pageOf(c), type: c.type };
};
// Component and set keys across the file, for preferred values (which Figma gives by key).
if (!globalThis.__lsKeys) {
  const keys = new Map();
  for (const p of figma.root.children) for (const n of p.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] })) keys.set(n.key, n);
  globalThis.__lsKeys = keys;
}
const byKey = (key) => globalThis.__lsKeys.get(key);

async function paints(node, field) {
  const list = node[field];
  if (list === figma.mixed) return 'mixed';
  if (!Array.isArray(list) || !list.length) return undefined;
  return Promise.all(list.map(async (p) => {
    const out = { type: p.type };
    if (p.visible === false) out.visible = false;
    if (p.opacity !== undefined && p.opacity !== 1) out.opacity = round(p.opacity);
    if (p.boundVariables && p.boundVariables.color) out.bound = await varRef(p.boundVariables.color.id);
    else if (p.type === 'SOLID') out.literal = '#' + [p.color.r, p.color.g, p.color.b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
    return out;
  }));
}

async function bindingsOf(node) {
  const out = {};
  for (const field of ['fills', 'strokes']) { const v = await paints(node, field); if (v !== undefined) out[field] = v; }
  const bv = node.boundVariables || {};
  for (const [field, val] of Object.entries(bv)) {
    if (field === 'fills' || field === 'strokes') continue;
    if (Array.isArray(val)) out[field] = await Promise.all(val.map((a) => (a && a.id ? varRef(a.id) : null)));
    else if (val && val.id) out[field] = await varRef(val.id);
    else if (val && typeof val === 'object') { const o = {}; for (const [k, a] of Object.entries(val)) if (a && a.id) o[k] = await varRef(a.id); out[field] = o; }
  }
  for (const [f, label] of [['fillStyleId', 'fillStyle'], ['strokeStyleId', 'strokeStyle'], ['effectStyleId', 'effectStyle'], ['gridStyleId', 'gridStyle']]) {
    if (!(f in node)) continue;
    const id = node[f];
    if (id === figma.mixed) out[label] = 'mixed'; else if (id) out[label] = await styleName(id);
  }
  if (node.type === 'TEXT') {
    const id = node.textStyleId;
    if (id === figma.mixed) {
      const segs = node.getStyledTextSegments(['textStyleId']);
      out.textStyle = await Promise.all(segs.map(async (s) => (s.textStyleId ? styleName(s.textStyleId) : null)));
    } else out.textStyle = id ? await styleName(id) : null;
  }
  return out;
}

function layoutOf(n) {
  const L = { type: n.type, direction: n.layoutMode ?? 'NONE', width: round(n.width), height: round(n.height) };
  if (n.layoutMode && n.layoutMode !== 'NONE') {
    Object.assign(L, {
      wrap: n.layoutWrap, gap: round(n.itemSpacing),
      padding: [n.paddingTop, n.paddingRight, n.paddingBottom, n.paddingLeft].map(round),
      primarySizing: n.primaryAxisSizingMode, counterSizing: n.counterAxisSizingMode,
      align: [n.primaryAxisAlignItems, n.counterAxisAlignItems],
    });
    if (n.layoutWrap === 'WRAP') L.counterGap = round(n.counterAxisSpacing);
  }
  try { L.sizing = [n.layoutSizingHorizontal, n.layoutSizingVertical]; } catch (e) {}
  for (const f of ['minWidth', 'maxWidth', 'minHeight', 'maxHeight']) if (n[f] !== null && n[f] !== undefined) L[f] = round(n[f]);
  if ('cornerRadius' in n) L.cornerRadius = n.cornerRadius === figma.mixed ? [n.topLeftRadius, n.topRightRadius, n.bottomRightRadius, n.bottomLeftRadius].map(round) : round(n.cornerRadius);
  if ('strokeWeight' in n && Array.isArray(n.strokes) && n.strokes.length) L.strokeWeight = plain(n.strokeWeight) === 'mixed' ? [n.strokeTopWeight, n.strokeRightWeight, n.strokeBottomWeight, n.strokeLeftWeight].map(round) : round(n.strokeWeight);
  if ('clipsContent' in n) L.clipsContent = n.clipsContent;
  return L;
}

async function instanceInfo(inst, path) {
  let mc = null;
  try { mc = await inst.getMainComponentAsync(); } catch (e) {}
  const properties = {};
  for (const [k, p] of Object.entries(inst.componentProperties || {})) {
    if (p.type === 'VARIANT') continue;
    if (p.type === 'BOOLEAN') properties[k] = p.value;
    else if (p.type === 'INSTANCE_SWAP') { let t = null; try { t = await figma.getNodeByIdAsync(p.value); } catch (e) {} properties[k] = { type: 'INSTANCE_SWAP', value: compInfo(t) }; }
    else properties[k] = { type: p.type };
  }
  const refs = inst.componentPropertyReferences;
  let exposedInstances = [];
  try { exposedInstances = (inst.exposedInstances || []).map((x) => x.name); } catch (e) {}
  return {
    path, name: inst.name, componentId: mc ? mc.id : null, component: compInfo(mc),
    ...(inst.variantProperties ? { variant: inst.variantProperties } : {}),
    ...(Object.keys(properties).length ? { properties } : {}),
    exposed: !!inst.isExposedInstance,
    ...(exposedInstances.length ? { exposedInstances } : {}),
    ...(refs && Object.keys(refs).length ? { boundTo: refs } : {}),
    ...(inst.visible === false ? { visible: false } : {}),
  };
}

// Walk a component's own layers (never into instances), calling visit(node, pathOfNames).
async function walk(root, visit) {
  const stack = [[root, []]];
  while (stack.length) {
    const [n, path] = stack.pop();
    const descend = await visit(n, path);
    if (descend !== false && n.type !== 'INSTANCE' && 'children' in n) for (let i = n.children.length - 1; i >= 0; i--) stack.push([n.children[i], [...path, n.children[i].name]]);
  }
}

const modesOf = (n) => Object.entries(n.explicitVariableModes || {}).map(([cid, mid]) => { const c = colById.get(cid); return { collection: c ? c.name : cid, mode: modeName(c, mid) }; });

async function entry(node, page) {
  const isSet = node.type === 'COMPONENT_SET';
  const e = { id: node.id, name: node.name, page: page.name, type: node.type, key: node.key, issues: [] };
  try { e.publishStatus = await node.getPublishStatusAsync(); } catch (err) { e.publishStatus = 'error'; e.issues.push('publishStatus: ' + err.message); }
  e.published = e.publishStatus !== 'UNPUBLISHED';
  e.private = /^[._]/.test(node.name) || !e.published;
  if (node.description) e.description = node.description;
  if (node.parent.type !== 'PAGE') { const chain = []; for (let p = node.parent; p && p.type !== 'PAGE'; p = p.parent) chain.unshift(p.type + ':' + p.name); e.container = chain; }
  let defs = {};
  try { defs = node.componentPropertyDefinitions || {}; } catch (err) { e.issues.push('componentPropertyDefinitions: ' + err.message); }
  e.variantProperties = Object.entries(defs).filter(([, d]) => d.type === 'VARIANT').map(([name, d]) => ({ name, values: d.variantOptions, default: d.defaultValue }));
  e.componentProperties = [];
  for (const [name, d] of Object.entries(defs)) {
    if (d.type === 'VARIANT') continue;
    const p = { name, type: d.type };
    if (d.type === 'INSTANCE_SWAP') { let t = null; try { t = await figma.getNodeByIdAsync(d.defaultValue); } catch (err) {} p.default = compInfo(t) || { unresolved: d.defaultValue }; p.defaultId = d.defaultValue; }
    else if (d.defaultValue !== undefined) p.default = d.defaultValue;
    if (d.preferredValues) p.preferred = d.preferredValues.map((v) => { const t = byKey(v.key); return t ? { ...compInfo(t), type: v.type } : { type: v.type, key: v.key, unresolved: true }; });
    if (d.description) p.description = d.description;
    if (d.slotSettings) p.slotSettings = d.slotSettings;
    e.componentProperties.push(p);
  }
  const stripped = [...e.variantProperties.map((p) => p.name), ...e.componentProperties.map((p) => p.name.replace(/#[^#]*$/, ''))];
  const dup = stripped.filter((n, i) => stripped.indexOf(n) !== i);
  if (dup.length) e.issues.push('duplicate property names: ' + [...new Set(dup)].join(', '));

  // Variant census and explicit-mode collections across every variant.
  const anyModes = {};
  const noteModes = (n) => { for (const m of modesOf(n)) { const a = (anyModes[m.collection] ||= { nodeTypes: [], modes: [] }); if (!a.nodeTypes.includes(n.type)) a.nodeTypes.push(n.type); if (!a.modes.includes(m.mode)) a.modes.push(m.mode); } };
  if (isSet) {
    noteModes(node);
    const variants = node.children.filter((c) => c.type === 'COMPONENT');
    e.variantCount = variants.length;
    const others = node.children.filter((c) => c.type !== 'COMPONENT');
    if (others.length) e.issues.push('non-component children in set: ' + others.map((c) => c.type + ':' + c.name).join(', '));
    const expected = e.variantProperties.reduce((a, p) => a * p.values.length, 1);
    e.expectedCombinations = expected;
    const seen = new Set(); let invalid = 0, dupes = 0;
    for (const v of variants) {
      const vp = v.variantProperties;
      if (!vp) { invalid++; continue; }
      const k = e.variantProperties.map((p) => vp[p.name]).join('|');
      if (seen.has(k)) dupes++; seen.add(k);
    }
    if (invalid) e.issues.push(invalid + ' variants without valid variant properties');
    if (dupes) e.issues.push(dupes + ' duplicate variant combinations');
    e.missingCombinations = expected - seen.size;
    for (const v of variants) await walk(v, (n) => { noteModes(n); });
  } else await walk(node, (n) => { noteModes(n); });
  if (Object.keys(anyModes).length) e.explicitModeCollections = anyModes;

  const dv = isSet ? node.defaultVariant : node;
  if (!dv) { e.issues.push('no default variant'); return e; }
  if (isSet) { e.defaultVariant = dv.name; e.defaultVariantId = dv.id; }
  e.layout = layoutOf(dv);
  e.instances = []; e.explicitModes = []; e.propertyReferences = [];
  const layers = [];
  let rootBindings = null;
  await walk(dv, async (n, path) => {
    for (const m of modesOf(n)) e.explicitModes.push({ path, ...m, node: n.type });
    const refs = n.componentPropertyReferences;
    if (refs && Object.keys(refs).length && n !== dv) e.propertyReferences.push({ path, node: n.type, references: refs });
    const b = await bindingsOf(n);
    if (n === dv) rootBindings = b;
    else {
      if (n.type === 'TEXT' && b.textStyle === null) e.issues.push('unstyled text: ' + path.join('/'));
      if (Object.keys(b).length) layers.push({ path, node: n.type, ...(n.visible === false ? { visible: false } : {}), ...b });
    }
    if (n !== dv && n.type === 'INSTANCE') { e.instances.push(await instanceInfo(n, path)); return false; }
    return true;
  });
  // Which layers each component property drives.
  for (const p of e.componentProperties) {
    const at = e.propertyReferences.filter((r) => Object.values(r.references).includes(p.name)).map((r) => ({ path: r.path, field: Object.keys(r.references).find((k) => r.references[k] === p.name) }));
    if (at.length) p.layers = at;
  }
  e.boundVariables = { ...(rootBindings || {}), layers };
  if (!e.issues.length) delete e.issues;
  return e;
}

const done = [], errors = [];
const pages = figma.root.children;
for (let i = 0; i < pages.length; i++) {
  const page = pages[i];
  if (skip.includes(page.name) || (only && !only.includes(page.name))) continue;
  if (Date.now() - t0 > budgetMs) break;
  const p0 = Date.now();
  const roots = page.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] }).filter((n) => n.type === 'COMPONENT_SET' || !n.parent || n.parent.type !== 'COMPONENT_SET');
  const entries = [];
  for (const r of roots) {
    try { entries.push(await entry(r, page)); } catch (err) { errors.push(page.name + ' ' + r.name + ': ' + err.message); entries.push({ id: r.id, name: r.name, page: page.name, type: r.type, issues: ['export failed: ' + err.message] }); }
  }
  const pageModes = modesOf(page);
  await post('pages/' + String(i).padStart(2, '0') + '-' + page.name.replace(/[^A-Za-z0-9._-]/g, '_') + '.json', JSON.stringify({ page: page.name, index: i, ...(pageModes.length ? { pageModes } : {}), ms: Date.now() - p0, entries }));
  done.push(page.name + ':' + entries.length);
}
return { done, errors: errors.slice(0, 20), errorCount: errors.length, ms: Date.now() - t0, fetches: globalThis.__lsFetches };
