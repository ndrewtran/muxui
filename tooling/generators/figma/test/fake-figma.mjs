/*
 * In-memory model of the Plugin API surface the component applier uses.
 * Every write after setup is counted so a no-op rerun can prove it changed
 * nothing; `removes` counts deletions, which the applier must never make
 * except its own replaced glyph vectors, and `removed` lists each one.
 * `state.nodeWrites` counts writes per node ID, so a test can prove one node
 * was left untouched.
 *
 * The file holds the token export's collections, variables, text styles and
 * effect styles as local ones, found by name only (no plugin data). Like
 * Figma: `create*` and `clone()` land on the current page (`state.createdOn`
 * records which), a cloned page is a new page, clones copy plugin data under
 * a new node ID, instances and their sublayers read their main component's
 * plugin data until they set their own (probed in Figma, October 2026),
 * resize() fixes both auto-layout axes and moves or stretches children by
 * their constraints (a stretched child's own children following theirs), `rotation` reads back from -180 to 180 degrees (the
 * Plugin API documentation), and `figma.fileKey` is the file's key.
 * `figma.root` carries the sandbox marker (`muxui` / `sandbox` = `1`) unless
 * `options.sandbox` is false. Writes of the run lock (`muxui` / `lock`) are
 * not counted, so a rerun that changes nothing still counts zero writes;
 * `state.lockWrites` counts them instead.
 *
 * Component properties, modelled on the Plugin API documentation and the
 * library's earlier slot scripts rather than probed: they live on a set or a
 * standalone component (a variant refuses them), a reference must name a
 * property of that owner with the field's type, renaming a property gives
 * it a new key (as the API's own example shows) and references follow it, `createSlot()` appends a SLOT layer
 * with a new SLOT property of the owner, a cloned slot is a plain frame, and
 * `isExposedInstance` is writable only on an instance inside a component.
 */
import assert from 'node:assert/strict';
import { compileFigmaExport, figmaTokenMap } from '@muxui/tokens/figma';
import { glyphName, partLonghands, partPresent } from '../src/anatomy.mjs';
import { compileComponentSpec } from '../src/spec.mjs';
import { exportedTokenIds, seededMeasurement } from './support.mjs';

function turnInRange(degrees) {
  const turned = degrees % 360;
  return turned > 180 ? turned - 360 : turned <= -180 ? turned + 360 : turned;
}

/** An invented sandbox file key: the key tests build scripts for. */
export const SANDBOX_FILE_KEY = 'SandboxFileKey0001';

const REFERENCE_TYPES = { characters: 'TEXT', visible: 'BOOLEAN', mainComponent: 'INSTANCE_SWAP', slotContentId: 'SLOT' };
const exports = new WeakMap();

/** The token export for a token source, compiled once per source. */
export function tokenExport(source) {
  if (!exports.has(source)) exports.set(source, compileFigmaExport({ source }));
  return exports.get(source);
}

/** A Lucide-shaped SVG with two paths, which the glyph batch flattens into one Vector. */
export const TWO_PATH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path></svg>';

/**
 * The spec of resolved sets under seeded measurements (support.mjs), with
 * every glyph drawn as TWO_PATH_SVG: seeded glyphs have no paths.
 */
export function seededSpec(resolvedSets, source) {
  const exported = tokenExport(source);
  const ids = exportedTokenIds(exported);
  const measurements = resolvedSets.map(({ key, anatomy, variants }) => {
    const measurement = seededMeasurement({
      family: key,
      variants,
      seed: (variant) => `${key}|${variant.key}`,
      parts: anatomy.parts.map((part) => ({ part, longhands: partLonghands(part), present: (variant) => partPresent(part, variant), text: part.node === 'TEXT', glyph: (variant) => glyphName(part, variant) })),
    }, ids);
    for (const name of Object.keys(measurement.glyphs)) measurement.glyphs[name] = TWO_PATH_SVG;
    return measurement;
  });
  return compileComponentSpec({ resolvedSets, measurements, source, exported });
}

export function createFakeFigma(source, options = {}) {
  const fileKey = 'fileKey' in options ? options.fileKey : SANDBOX_FILE_KEY;
  let nextId = 1;
  const state = { writes: 0, lockWrites: 0, removes: 0, removed: [], fonts: new Set(), createdOn: new Set(), nodeWrites: new Map() };
  const newId = (prefix) => `${prefix}:${nextId++}`;
  const alias = (variable) => ({ type: 'VARIABLE_ALIAS', id: variable.id });
  // The set or standalone component whose properties a layer may reference.
  const ownerOf = (start) => {
    let current = start;
    while (current && current.type !== 'COMPONENT') current = current.parent;
    if (!current) return null;
    return current.parent?.type === 'COMPONENT_SET' ? current.parent : current;
  };
  const node = (type, fields = {}, inherit = null) => {
    const data = new Map();
    const target = {
      id: newId(type), type, name: type, parent: null, children: [], x: 0, y: 0, width: 100, height: 100,
      fills: [], strokes: [], effects: [], effectStyleId: '', opacity: 1, rotation: 0, boundVariables: {}, layoutMode: 'NONE', explicitVariableModes: {},
      ...(['COMPONENT', 'COMPONENT_SET'].includes(type) ? { key: `key-${nextId}`, definitions: {} } : {}),
      ...fields,
    };
    const proxy = new Proxy(target, {
      get(object, key) {
        if (key === 'componentPropertyDefinitions') {
          assert.ok(['COMPONENT', 'COMPONENT_SET'].includes(object.type), `${object.type} has no component properties`);
          assert.notEqual(object.parent?.type, 'COMPONENT_SET', 'a variant has no properties of its own; read its set');
          return structuredClone(object.definitions);
        }
        return object[key];
      },
      set(object, key, value) {
        if (key === 'parent') {
          object.parent = value;
          return true;
        }
        if (object.type === 'TEXT' && ['characters', 'fontName', 'fontSize', 'lineHeight'].includes(key)) {
          assert.ok(state.fonts.has(`${object.fontName.family}/${object.fontName.style}`), `font for ${String(key)} not loaded`);
        }
        if (key === 'componentPropertyReferences') {
          const owner = ownerOf(object.parent);
          assert.ok(owner, 'only a layer inside a component references properties');
          for (const [field, property] of Object.entries(value)) {
            assert.equal(owner.definitions[property]?.type, REFERENCE_TYPES[field], `${field} references ${property}, not a ${REFERENCE_TYPES[field]} property of ${owner.name}`);
          }
        }
        if (key === 'isExposedInstance') {
          assert.equal(object.type, 'INSTANCE');
          assert.ok(ownerOf(object.parent), 'only an instance inside a component can be exposed');
        }
        write();
        // Figma reads a rotation back in degrees from -180 to 180.
        object[key] = key === 'rotation' ? turnInRange(value) : structuredClone(value);
        return true;
      },
    });
    const write = () => {
      state.writes += 1;
      state.nodeWrites.set(target.id, (state.nodeWrites.get(target.id) ?? 0) + 1);
    };
    const detach = (child) => {
      if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    };
    const ownProperties = () => {
      assert.ok(['COMPONENT', 'COMPONENT_SET'].includes(target.type), `${target.type} has no component properties`);
      assert.notEqual(target.parent?.type, 'COMPONENT_SET', 'a variant cannot own a property; add it to its set');
      return target.definitions;
    };
    const findAll = (filter) => {
      const found = [];
      const visit = (current) => current.children.forEach((child) => { if (filter(child)) found.push(child); visit(child); });
      visit(target);
      return found;
    };
    const addProperty = (name, type, defaultValue, options = {}) => {
      const definitions = ownProperties();
      const key = `${name}#${nextId++}:0`;
      definitions[key] = { type, defaultValue, ...(options.preferredValues ? { preferredValues: structuredClone(options.preferredValues) } : {}) };
      return key;
    };
    Object.assign(target, {
      getSharedPluginData: (namespace, key) => data.get(`${namespace}/${key}`) ?? (inherit ? inherit.getSharedPluginData(namespace, key) : ''),
      setSharedPluginData: (namespace, key, value) => {
        if (`${namespace}/${key}` === 'muxui/lock') state.lockWrites += 1;
        else write();
        data.set(`${namespace}/${key}`, value);
      },
      appendChild(child) { write(); detach(child); child.parent = proxy; target.children.push(child); },
      remove() {
        state.removes += 1;
        state.removed.push({ id: target.id, type: target.type, tag: proxy.getSharedPluginData('muxui', 'id') });
        detach(proxy);
      },
      findAll,
      resize(width, height) {
        write();
        // Children follow their constraints, as in Figma, and a stretched child's children follow theirs. An auto-layout
        // frame's in-flow children ignore constraints; only its absolute ones follow them.
        const follow = (parent, deltas) => {
          for (const child of parent.children) {
            if (parent.layoutMode !== 'NONE' && child.layoutPositioning !== 'ABSOLUTE') continue;
            const own = { horizontal: 0, vertical: 0 };
            for (const [axis, [position, size]] of Object.entries({ horizontal: ['x', 'width'], vertical: ['y', 'height'] })) {
              if (child.constraints?.[axis] === 'STRETCH') {
                child.raw[size] += deltas[axis];
                own[axis] = deltas[axis];
              }
              if (child.constraints?.[axis] === 'MAX') child.raw[position] += deltas[axis];
              if (child.constraints?.[axis] === 'CENTER') child.raw[position] += deltas[axis] / 2;
            }
            if (own.horizontal || own.vertical) follow(child, own);
          }
        };
        follow(target, { horizontal: width - target.width, vertical: height - target.height });
        target.width = width;
        target.height = height;
        if (target.layoutMode !== 'NONE') Object.assign(target, { layoutSizingHorizontal: 'FIXED', layoutSizingVertical: 'FIXED' });
      },
      resizeWithoutConstraints(width, height) { write(); target.width = width; target.height = height; },
      setBoundVariable(field, variable) {
        write();
        if (variable) target.boundVariables = { ...target.boundVariables, [field]: alias(variable) };
        else target.boundVariables = Object.fromEntries(Object.entries(target.boundVariables).filter(([key]) => key !== field));
      },
      async setEffectStyleIdAsync(id) { write(); target.effectStyleId = id; },
      async setTextStyleIdAsync(id) { write(); target.textStyleId = id; },
      setExplicitVariableModeForCollection(collection, modeId) { write(); target.explicitVariableModes = { ...target.explicitVariableModes, [collection.id]: modeId }; },
      async getMainComponentAsync() { return target.mainComponent; },
      swapComponent(component) { write(); target.mainComponent = component; },
      addComponentProperty(name, type, defaultValue, options) {
        write();
        return addProperty(name, type, defaultValue, options);
      },
      editComponentProperty(key, change) {
        write();
        const definitions = ownProperties();
        assert.ok(definitions[key], `no property ${key}`);
        const { name, ...fields } = change;
        const renamed = name ? `${name}#${nextId++}:0` : key;
        const definition = { ...definitions[key], ...structuredClone(fields) };
        delete definitions[key];
        definitions[renamed] = definition;
        // References follow a renamed property.
        for (const layer of findAll((candidate) => candidate.componentPropertyReferences)) {
          const references = layer.raw.componentPropertyReferences;
          for (const field of Object.keys(references)) if (references[field] === key) references[field] = renamed;
        }
        return renamed;
      },
      deleteComponentProperty(key) {
        write();
        const definitions = ownProperties();
        assert.ok(definitions[key], `no property ${key}`);
        assert.deepEqual(findAll((candidate) => Object.values(candidate.componentPropertyReferences ?? {}).includes(key)), [], `${key} is still referenced`);
        delete definitions[key];
      },
      createSlot() {
        assert.equal(target.type, 'COMPONENT');
        write();
        const owner = ownerOf(proxy);
        const key = owner.addComponentProperty('Slot', 'SLOT', '');
        const slot = node('SLOT', { fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] });
        slot.raw.componentPropertyReferences = { slotContentId: key };
        proxy.appendChild(slot);
        state.createdOn.add(figma.currentPage.name);
        return slot;
      },
      clone() {
        const copy = (original, parent) => {
          const { id, parent: _parent, children, ...fields } = original.raw;
          const kept = Object.fromEntries(Object.entries(fields).filter(([key, value]) => typeof value !== 'function' && !(value && value.raw) && !(original.type === 'SLOT' && key === 'componentPropertyReferences')));
          const created = node(original.type === 'SLOT' ? 'FRAME' : original.type, structuredClone(kept), original.inheritFrom);
          if (fields.mainComponent) created.raw.mainComponent = fields.mainComponent;
          for (const [key, value] of original.data) created.data.set(key, value);
          if (parent) parent.appendChild(created);
          for (const child of children) copy(child, created);
          return created;
        };
        const duplicate = copy(proxy, null);
        if (target.type === 'PAGE') {
          pages.push(duplicate);
          return duplicate;
        }
        figma.currentPage.appendChild(duplicate);
        state.createdOn.add(figma.currentPage.name);
        return duplicate;
      },
      createInstance() {
        assert.equal(target.type, 'COMPONENT');
        const instance = node('INSTANCE', { mainComponent: proxy, width: target.width, height: target.height, isExposedInstance: false }, proxy);
        // A nested instance's copy keeps its main component, as in Figma.
        for (const child of target.children) instance.appendChild(node(child.type, { name: child.name, strokes: structuredClone(child.strokes), strokeWeight: child.strokeWeight, ...(child.type === 'INSTANCE' ? { mainComponent: child.mainComponent } : {}) }, child));
        state.createdOn.add(figma.currentPage.name);
        return instance;
      },
    });
    Object.defineProperties(target, {
      raw: { value: target },
      data: { value: data },
      inheritFrom: { value: inherit },
    });
    state.writes += 1;
    return proxy;
  };
  const page = (name) => node('PAGE', { name });
  const pages = [page('Page 1'), page('Library')];
  const untouched = node('FRAME', { name: 'Library button' });
  pages[1].appendChild(untouched);
  const onPage = (created) => { state.createdOn.add(figma.currentPage.name); return created; };
  // Conversions replace nodes the applier just made; they are not deletions of user content.
  const convert = (replaced) => {
    replaced.remove();
    state.removes -= 1;
    state.removed.pop();
  };
  const exported = tokenExport(source);
  const collections = exported.collections.map(({ key, name, modes }) => node('VARIABLE_COLLECTION', { name, modes: modes.map((mode, index) => ({ name: mode, modeId: `${key}:${index}` })) }));
  const collectionByKey = new Map(exported.collections.map(({ key }, index) => [key, collections[index]]));
  const variables = exported.variables.map(({ collection, name, type }) => node('VARIABLE', { name, resolvedType: type, variableCollectionId: collectionByKey.get(collection).id }));
  const textStyles = exported.textStyles.map(({ name, fontName }) => node('TEXT_STYLE', { name, fontName }));
  const effectStyles = exported.effectStyles.map(({ name }) => node('EFFECT_STYLE', { name }));
  const rootData = new Map(options.sandbox === false ? [] : [['muxui/sandbox', '1']]);
  const figma = {
    fileKey,
    root: {
      children: pages,
      getSharedPluginData: (namespace, key) => rootData.get(`${namespace}/${key}`) ?? '',
      setSharedPluginData: (namespace, key, value) => { rootData.set(`${namespace}/${key}`, value); },
    },
    currentPage: pages[0],
    async setCurrentPageAsync(target) { figma.currentPage = target; },
    createPage() { const created = page('Page'); pages.push(created); return created; },
    createFrame: () => onPage(node('FRAME', { fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 } }] })),
    createText: () => onPage(node('TEXT', { fontName: { family: 'Inter', style: 'Regular' }, characters: '', fontSize: 12, lineHeight: { unit: 'AUTO' }, textStyleId: '', textAutoResize: 'NONE' })),
    createComponent: () => onPage(node('COMPONENT')),
    createNodeFromSvg(svg) {
      const frame = onPage(node('FRAME', { width: 12, height: 12, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1 }, visible: false }] }));
      for (const _path of svg.match(/<path/gu) ?? []) frame.appendChild(node('VECTOR', { name: 'Vector', strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }], strokeWeight: 1 }));
      return frame;
    },
    flatten(nodes, parent) {
      const vector = node('VECTOR', { name: 'Vector', strokes: structuredClone(nodes[0].strokes), strokeWeight: nodes[0].strokeWeight });
      parent.appendChild(vector);
      nodes.forEach(convert);
      return vector;
    },
    createComponentFromNode(frame) {
      const component = node('COMPONENT', { width: frame.width, height: frame.height, fills: structuredClone(frame.fills) });
      frame.parent.appendChild(component);
      while (frame.children.length) component.appendChild(frame.children[0]);
      convert(frame);
      return component;
    },
    combineAsVariants(components, parent) {
      assert.equal(new Set(components.map(({ id }) => id)).size, components.length, 'combine each component once');
      for (const component of components) {
        assert.equal(component.type, 'COMPONENT');
        assert.deepEqual(component.raw.definitions, {}, 'combine components before they have properties');
      }
      const set = node('COMPONENT_SET');
      parent.appendChild(set);
      for (const component of components) set.appendChild(component);
      return set;
    },
    variables: {
      getLocalVariablesAsync: async () => [...variables],
      getLocalVariableCollectionsAsync: async () => [...collections],
      setBoundVariableForPaint: (paint, field, variable) => ({ ...paint, boundVariables: { [field]: alias(variable) } }),
      setBoundVariableForEffect: (effect, field, variable) => ({ ...effect, boundVariables: { [field]: alias(variable) } }),
    },
    getLocalTextStylesAsync: async () => [...textStyles],
    getLocalEffectStylesAsync: async () => [...effectStyles],
    loadFontAsync: async (font) => { state.fonts.add(`${font.family}/${font.style}`); },
  };
  state.writes = 0;
  state.nodeWrites.clear();
  const tokenMap = figmaTokenMap(exported);
  return {
    figma,
    state,
    pages,
    untouched,
    collections,
    /** The ID of the local variable a token ID maps to, found by collection and name. */
    variableId(token) {
      const { collection, name } = tokenMap[token];
      const owner = collections.find((candidate) => candidate.name === collection);
      return variables.find((variable) => variable.variableCollectionId === owner.id && variable.name === name).id;
    },
  };
}

const AsyncFunction = (async () => {}).constructor;
export async function applyAll(figma, plan) {
  const totals = { created: 0, updated: 0, unchanged: 0, stamped: 0, updatedIds: [], copies: [], errors: [], orphans: [], notices: [] };
  for (const { script } of plan) {
    const summary = await new AsyncFunction('figma', script)(figma);
    assert.ok(JSON.stringify(summary).length <= 20_000);
    for (const key of ['created', 'updated', 'unchanged', 'stamped']) totals[key] += summary[key];
    assert.equal(summary.copyCount, summary.copies.length);
    totals.copies.push(...summary.copies);
    totals.updatedIds.push(...summary.updatedIds);
    totals.errors.push(...summary.errors);
    totals.orphans.push(...summary.orphans);
    totals.notices.push(...summary.notices);
  }
  return totals;
}
