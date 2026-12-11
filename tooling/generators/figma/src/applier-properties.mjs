/*
 * Applier component properties and slots. Properties live on the component
 * set (or on a standalone component) and are found by name and type, so a
 * rerun finds what an earlier run added. All of them, SLOT ones included,
 * are added before any layer is built, and layers point at them through
 * `componentPropertyReferences`. `createSlot()` is the only way to make a
 * slot layer, and it always adds a SLOT property of its own; pointing the
 * layer at the spec's property leaves that one unreferenced, and a SLOT
 * property a layer leaves is deleted once no layer references it. Slot default
 * content is ordinary instance parts inside the slot layer of the component
 * master, since code cannot fill a slot on an instance. A module body that
 * runs before the nodes module; see applier-core.mjs.
 */
export async function applierProperties() {
  var REFERENCE_TYPES = { characters: 'TEXT', visible: 'BOOLEAN', mainComponent: 'INSTANCE_SWAP', slotContentId: 'SLOT' };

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

  // Add or update the set's properties before its layers are built, since
  // references need their keys. A SLOT property has no default value.
  function ensureProperties(owner, properties, setId) {
    for (var p = 0; p < properties.length; p += 1) {
      var property = properties[p];
      var id = 'property:' + setId + '/' + property.name;
      var slot = property.type === 'SLOT';
      try {
        var key = propertyKey(owner, property.name, property.type);
        var value = property.type === 'INSTANCE_SWAP' ? ownedComponent(property.default).id : (slot ? '' : property.default);
        var preferred = property.preferred ? preferredValues(property.preferred) : null;
        if (!key) {
          owner.addComponentProperty(property.name, property.type, value, preferred ? { preferredValues: preferred } : undefined);
          count(true, false, id);
          continue;
        }
        var definition = owner.componentPropertyDefinitions[key];
        var edit = {};
        var changed = false;
        if (!slot && definition.defaultValue !== value) {
          edit.defaultValue = value;
          changed = true;
        }
        if (preferred && preferredText(definition.preferredValues) !== preferredText(preferred)) {
          edit.preferredValues = preferred;
          changed = true;
        }
        if (changed) owner.editComponentProperty(key, edit);
        count(false, changed, id);
      } catch (caught) {
        error(id, caught);
      }
    }
  }

  // Point `node`'s fields at the owner's properties by name. A SLOT property
  // the layer leaves is deleted once nothing references it: `createSlot`'s
  // own, or one an earlier run failed to replace.
  function applyRefs(node, refs, owner) {
    if (!owner) throw new Error('its component set is missing, so its properties are too');
    var fields = Object.keys(refs);
    var wanted = {};
    for (var f = 0; f < fields.length; f += 1) {
      var key = propertyKey(owner, refs[fields[f]], REFERENCE_TYPES[fields[f]]);
      if (!key) throw new Error('component property ' + refs[fields[f]] + ' (' + REFERENCE_TYPES[fields[f]] + ') is missing');
      wanted[fields[f]] = key;
    }
    var current = node.componentPropertyReferences || {};
    var differs = fields.some(function (field) { return current[field] !== wanted[field]; });
    if (!differs) return false;
    var left = current.slotContentId && current.slotContentId !== wanted.slotContentId ? current.slotContentId : null;
    var next = {};
    Object.keys(current).forEach(function (field) { next[field] = current[field]; });
    fields.forEach(function (field) { next[field] = wanted[field]; });
    node.componentPropertyReferences = next;
    var definition = left ? owner.componentPropertyDefinitions[left] : null;
    var referenced = definition && owner.findAll(function (layer) {
      var used = layer.componentPropertyReferences;
      return Boolean(used) && used.slotContentId === left;
    }).length > 0;
    if (definition && definition.type === 'SLOT' && !referenced) owner.deleteComponentProperty(left);
    return true;
  }
}
