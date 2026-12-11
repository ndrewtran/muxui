/*
 * Applier bindings: variables, text styles and effect styles found by their
 * Figma names among the file's local ones, paints, numbers, effects and
 * explicit variable modes. The batch planner turns token IDs into names
 * (`Colour/surface/canvas`: the collection, then the variable's name), so a
 * script needs no token export at run time. A module body; see applier-core.mjs.
 */
export async function applierBind(figma) {
  // Names held by two nodes map to null, so a lookup can say which name is ambiguous.
  function byName(items, nameOf) {
    var map = new Map();
    items.forEach(function (item) {
      var name = nameOf(item);
      map.set(name, map.has(name) ? null : item);
    });
    return map;
  }
  var collectionList = await figma.variables.getLocalVariableCollectionsAsync();
  var collections = byName(collectionList, function (collection) { return collection.name; });
  var collectionNames = new Map(collectionList.map(function (collection) { return [collection.id, collection.name]; }));
  var variables = byName(await figma.variables.getLocalVariablesAsync(), function (variable) { return collectionNames.get(variable.variableCollectionId) + '/' + variable.name; });
  var textStyles = byName(await figma.getLocalTextStylesAsync(), function (style) { return style.name; });
  var effectStyles = byName(await figma.getLocalEffectStylesAsync(), function (style) { return style.name; });

  function lookup(map, name, what) {
    var found = map.get(name);
    if (found === null) throw new Error('two local ' + what + 's are named ' + name);
    if (!found) throw new Error(what + ' ' + name + ' is not in this file; add the Mux UI library variables and styles to it as local ones');
    return found;
  }
  function variableFor(name) { return lookup(variables, name, 'variable'); }

  // A collection and the ID of its mode, both by name.
  function modeFor(collectionName, modeName) {
    var collection = lookup(collections, collectionName, 'variable collection');
    var mode = collection.modes.filter(function (candidate) { return candidate.name === modeName; })[0];
    if (!mode) throw new Error('mode ' + modeName + ' is not in the ' + collectionName + ' collection');
    return [collection, mode.modeId];
  }
  // Pin each { collection, mode } on `node` unless it already is.
  function setModes(node, modes) {
    var changed = false;
    for (var m = 0; m < modes.length; m += 1) {
      var pinned = modeFor(modes[m].collection, modes[m].mode);
      if (node.explicitVariableModes[pinned[0].id] !== pinned[1]) {
        node.setExplicitVariableModeForCollection(pinned[0], pinned[1]);
        changed = true;
      }
    }
    return changed;
  }

  function paintMatches(current, spec) {
    if (!current || current.type !== 'SOLID') return false;
    var bound = current.boundVariables && current.boundVariables.color;
    var opacity = current.opacity === undefined ? 1 : current.opacity;
    if (spec.token) return Boolean(bound) && bound.id === variableFor(spec.token).id && near(opacity, spec.opacity === undefined ? 1 : spec.opacity);
    return !bound && near(current.color.r, spec.color.r) && near(current.color.g, spec.color.g) && near(current.color.b, spec.color.b) && near(opacity, spec.color.a);
  }
  function makePaint(spec) {
    if (spec.token) {
      return figma.variables.setBoundVariableForPaint({ type: 'SOLID', color: { r: 0, g: 0, b: 0 }, opacity: spec.opacity === undefined ? 1 : spec.opacity }, 'color', variableFor(spec.token));
    }
    return { type: 'SOLID', color: { r: spec.color.r, g: spec.color.g, b: spec.color.b }, opacity: spec.color.a };
  }
  // Set `field` (fills or strokes) to the spec paints when they differ.
  function setPaints(node, field, specs) {
    var current = node[field];
    var matches = Array.isArray(current) && current.length === specs.length;
    for (var index = 0; matches && index < specs.length; index += 1) matches = paintMatches(current[index], specs[index]);
    if (matches) return false;
    node[field] = specs.map(makePaint);
    return true;
  }

  var NUMBER_DEFAULTS = {
    paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, itemSpacing: 0,
    minWidth: null, minHeight: null, opacity: 1,
    topLeftRadius: 0, topRightRadius: 0, bottomLeftRadius: 0, bottomRightRadius: 0,
  };
  // Bind `field` to a FLOAT variable, set a literal, or restore its default.
  function setNumber(node, field, spec) {
    var bound = node.boundVariables && node.boundVariables[field];
    if (spec && spec.token) {
      var target = variableFor(spec.token);
      if (bound && bound.id === target.id) return false;
      node.setBoundVariable(field, target);
      return true;
    }
    var value = spec ? spec.value : NUMBER_DEFAULTS[field];
    var changed = false;
    if (bound) {
      node.setBoundVariable(field, null);
      changed = true;
    }
    if (!same(node[field], value)) {
      node[field] = value;
      changed = true;
    }
    return changed;
  }

  function makeEffect(spec) {
    var effect = {
      type: spec.type, color: { r: 0, g: 0, b: 0, a: 1 }, offset: { x: spec.x, y: spec.y }, radius: spec.blur, spread: spec.spread,
      visible: true, blendMode: 'NORMAL',
    };
    if (spec.type === 'DROP_SHADOW') effect.showShadowBehindNode = false;
    if (spec.color.token) return figma.variables.setBoundVariableForEffect(effect, 'color', variableFor(spec.color.token));
    effect.color = spec.color.color;
    return effect;
  }
  function effectMatches(current, spec) {
    if (!current || current.type !== spec.type || !same(current.offset, { x: spec.x, y: spec.y }) || !near(current.radius, spec.blur) || !near(current.spread || 0, spec.spread)) return false;
    var bound = current.boundVariables && current.boundVariables.color;
    if (spec.color.token) return Boolean(bound) && bound.id === variableFor(spec.color.token).id;
    return !bound && same(current.color, spec.color.color);
  }
  // An effect style by name, or literal effect layers.
  async function setEffects(node, spec) {
    if (spec && spec.style) {
      var style = lookup(effectStyles, spec.style, 'effect style');
      if (node.effectStyleId === style.id) return false;
      await node.setEffectStyleIdAsync(style.id);
      return true;
    }
    var specs = spec || [];
    var changed = false;
    if (node.effectStyleId) {
      await node.setEffectStyleIdAsync('');
      changed = true;
    }
    var matches = node.effects.length === specs.length;
    for (var index = 0; matches && index < specs.length; index += 1) matches = effectMatches(node.effects[index], specs[index]);
    if (!matches) {
      node.effects = specs.map(makeEffect);
      changed = true;
    }
    return changed;
  }
}
