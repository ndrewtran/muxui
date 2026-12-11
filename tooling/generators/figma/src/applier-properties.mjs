/*
 * Applier component properties and slots. Properties live on the component
 * set (or on a standalone component) and are found by name and type, so a
 * rerun finds what an earlier run added. Layers point at them through
 * `componentPropertyReferences`. `createSlot()` is the only way to make a
 * slot layer, and it always adds a SLOT property of its own: the first one in
 * a set is renamed to the spec's name and becomes the set's property, every
 * later one is re-pointed at it and its own property deleted. Slot default
 * content is ordinary instance parts inside the slot layer of the component
 * master, since code cannot fill a slot on an instance. A module body that
 * runs before the nodes module; see applier-core.mjs.
 */
export async function applierProperties() {
  var REFERENCE_TYPES = { characters: 'TEXT', visible: 'BOOLEAN', mainComponent: 'INSTANCE_SWAP', slotContentId: 'SLOT' };
  // SLOT property keys `createSlot` made in this run, and the ones adopted as a set's property.
  var autoSlots = new Set();
  var adoptedSlots = new Set();

  function plainName(key) { return key.replace(/#[^#]*$/, ''); }
  function propertyKey(owner, name, type) {
    var definitions = owner.componentPropertyDefinitions;
    var keys = Object.keys(definitions);
    for (var k = 0; k < keys.length; k += 1) {
      if (plainName(keys[k]) === name && definitions[keys[k]].type === type) return keys[k];
    }
    return null;
  }
  function ownedComponent(id) {
    var found = nodes.get(id);
    if (!found) throw new Error(id + ' is missing; apply the batch that builds it first');
    return found;
  }
  function preferredValues(ids) {
    return ids.map(function (id) {
      var target = ownedComponent(id);
      return { type: target.type, key: target.key };
    });
  }
  function preferredText(values) {
    return (values || []).map(function (value) { return value.type + ':' + value.key; }).join('|');
  }

  // Add or update the set's properties: the non-slot ones before its layers
  // are built (references need their keys), the slot ones after (a SLOT
  // property comes from the first slot layer).
  function ensureProperties(owner, properties, setId, slots) {
    for (var p = 0; p < properties.length; p += 1) {
      var property = properties[p];
      if ((property.type === 'SLOT') !== slots) continue;
      var id = 'property:' + setId + '/' + property.name;
      try {
        var key = propertyKey(owner, property.name, property.type);
        var value = property.type === 'INSTANCE_SWAP' ? ownedComponent(property.default).id : property.default;
        var preferred = property.preferred ? preferredValues(property.preferred) : null;
        if (!key) {
          // A slot property waits for a batch that builds one of its slot layers.
          if (slots) continue;
          owner.addComponentProperty(property.name, property.type, value, preferred ? { preferredValues: preferred } : undefined);
          count(true, false, id);
          continue;
        }
        var definition = owner.componentPropertyDefinitions[key];
        var edit = {};
        var changed = false;
        if (!slots && definition.defaultValue !== value) {
          edit.defaultValue = value;
          changed = true;
        }
        if (preferred && preferredText(definition.preferredValues) !== preferredText(preferred)) {
          edit.preferredValues = preferred;
          changed = true;
        }
        if (changed) owner.editComponentProperty(key, edit);
        count(adoptedSlots.has(key), changed, id);
      } catch (caught) {
        error(id, caught);
      }
    }
  }

  // Point `node`'s fields at the owner's properties by name.
  function applyRefs(node, refs, owner) {
    if (!owner) throw new Error('its component set is missing, so its properties are too');
    var fields = Object.keys(refs);
    var wanted = {};
    for (var f = 0; f < fields.length; f += 1) {
      var key = propertyKey(owner, refs[fields[f]], REFERENCE_TYPES[fields[f]]);
      var own = node.componentPropertyReferences && node.componentPropertyReferences.slotContentId;
      if (!key && fields[f] === 'slotContentId' && own && autoSlots.has(own)) {
        // The set's first slot layer: its own property becomes the set's.
        key = owner.editComponentProperty(own, { name: refs[fields[f]] });
        autoSlots.delete(own);
        adoptedSlots.add(key);
      }
      if (!key) throw new Error('component property ' + refs[fields[f]] + ' (' + REFERENCE_TYPES[fields[f]] + ') is missing');
      wanted[fields[f]] = key;
    }
    var current = node.componentPropertyReferences || {};
    var differs = fields.some(function (field) { return current[field] !== wanted[field]; });
    if (!differs) return false;
    var replaced = current.slotContentId && current.slotContentId !== wanted.slotContentId && autoSlots.has(current.slotContentId) ? current.slotContentId : null;
    var next = {};
    Object.keys(current).forEach(function (field) { next[field] = current[field]; });
    fields.forEach(function (field) { next[field] = wanted[field]; });
    node.componentPropertyReferences = next;
    if (replaced) {
      // Made by createSlot for this layer alone, so nothing else references it.
      owner.deleteComponentProperty(replaced);
      autoSlots.delete(replaced);
    }
    return true;
  }
}
