/*
 * Applier nodes: builds each set's components and their part trees. Missing
 * nodes are created, changed nodes are updated in place, and unchanged nodes
 * are left alone; nothing is deleted. A new set's components are created
 * empty and combined first, so every layer is built inside the set that owns
 * its component properties. A module body that runs after the properties
 * module when the batch has properties; see applier-core.mjs.
 */
export async function applierNodes(figma, payload) {
  var GENERATED = '.Generated/';
  var sets = expand(payload.sets);

  async function loadFont(font) {
    if (font && typeof font === 'object' && font.family) await figma.loadFontAsync(font);
  }
  async function applyText(node, spec) {
    var changed = false;
    await loadFont(node.fontName);
    if (spec.style) {
      var style = lookup(textStyles, spec.style, 'text style');
      await loadFont(style.fontName);
      if (node.textStyleId !== style.id) {
        await node.setTextStyleIdAsync(style.id);
        changed = true;
      }
    } else {
      await loadFont(spec.fontName);
      if (node.textStyleId) {
        await node.setTextStyleIdAsync('');
        changed = true;
      }
      changed = setValue(node, 'fontName', spec.fontName) || changed;
      var fields = ['fontSize', 'fontWeight'];
      for (var f = 0; f < fields.length; f += 1) {
        var fieldSpec = spec[fields[f]];
        var bound = node.boundVariables && node.boundVariables[fields[f]];
        if (fieldSpec && fieldSpec.token) {
          var target = variableFor(fieldSpec.token);
          if (!bound || (Array.isArray(bound) ? bound[0].id : bound.id) !== target.id) {
            node.setBoundVariable(fields[f], target);
            changed = true;
          }
        } else if (fieldSpec && fields[f] === 'fontSize') {
          changed = setValue(node, 'fontSize', fieldSpec.value) || changed;
        }
      }
      changed = setValue(node, 'lineHeight', spec.lineHeight) || changed;
    }
    changed = setValue(node, 'characters', spec.characters) || changed;
    changed = setValue(node, 'textAutoResize', 'WIDTH_AND_HEIGHT') || changed;
    changed = setPaints(node, 'fills', spec.fills) || changed;
    return changed;
  }

  // Frame-like fields: auto layout, paints, strokes, radius, sizes, effects, opacity.
  async function applyFrame(node, spec) {
    var changed = false;
    var layout = spec.layout;
    changed = setValue(node, 'layoutMode', layout.mode) || changed;
    if (layout.mode !== 'NONE') {
      changed = setValue(node, 'primaryAxisAlignItems', layout.primary) || changed;
      changed = setValue(node, 'counterAxisAlignItems', layout.counter) || changed;
      // Borders sit inside the box as in CSS border-box layout.
      changed = setValue(node, 'strokesIncludedInLayout', true) || changed;
      var padding = spec.padding || {};
      changed = setNumber(node, 'paddingTop', padding.top) || changed;
      changed = setNumber(node, 'paddingRight', padding.right) || changed;
      changed = setNumber(node, 'paddingBottom', padding.bottom) || changed;
      changed = setNumber(node, 'paddingLeft', padding.left) || changed;
      changed = setNumber(node, 'itemSpacing', spec.gap) || changed;
      changed = setNumber(node, 'minWidth', spec.minWidth) || changed;
      changed = setNumber(node, 'minHeight', spec.minHeight) || changed;
    }
    // Figma renders shadow spread only on filled frames that clip content.
    var hasEffects = Boolean(spec.effects && (spec.effects.style || spec.effects.length));
    changed = setValue(node, 'clipsContent', hasEffects) || changed;
    changed = setPaints(node, 'fills', spec.fills || []) || changed;
    changed = setPaints(node, 'strokes', spec.strokes || []) || changed;
    if (spec.strokes && spec.strokes.length) {
      var weights = spec.strokeWeights;
      changed = setValue(node, 'strokeAlign', spec.strokeAlign) || changed;
      changed = setValue(node, 'strokeTopWeight', weights.top) || changed;
      changed = setValue(node, 'strokeRightWeight', weights.right) || changed;
      changed = setValue(node, 'strokeBottomWeight', weights.bottom) || changed;
      changed = setValue(node, 'strokeLeftWeight', weights.left) || changed;
    }
    var corners = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
    for (var c = 0; c < corners.length; c += 1) changed = setNumber(node, corners[c] + 'Radius', spec.radii ? spec.radii[corners[c]] : spec.radius) || changed;
    changed = await setEffects(node, spec.effects) || changed;
    // Fixed sizes: a bound variable or a literal; otherwise the frame hugs.
    // Sizes come first because resize() resets both axes to FIXED.
    var axes = [['width', 'layoutSizingHorizontal', 'fillWidth'], ['height', 'layoutSizingVertical', 'fillHeight']];
    for (var a = 0; a < axes.length; a += 1) {
      var size = spec[axes[a][0]];
      if (size && size.token) {
        changed = setNumber(node, axes[a][0], size) || changed;
      } else if (size && !near(node[axes[a][0]], size.value)) {
        if (axes[a][0] === 'width') node.resize(size.value, node.height);
        else node.resize(node.width, size.value);
        changed = true;
      }
    }
    var inFlow = node.parent && node.parent.layoutMode && node.parent.layoutMode !== 'NONE' && layout.positioning !== 'ABSOLUTE';
    // A placed layer has a fixed size: place() resizes a fill, outset or bar layer, and a centred one keeps its own.
    var placed = layout.positioning === 'ABSOLUTE' && Boolean(layout.placement);
    for (var s = 0; s < axes.length; s += 1) {
      var sizing = spec[axes[s][0]] || placed ? 'FIXED' : (layout[axes[s][2]] && inFlow ? 'FILL' : (layout.mode !== 'NONE' ? 'HUG' : 'FIXED'));
      if ((layout.mode !== 'NONE' || inFlow) && node[axes[s][1]] !== sizing) {
        node[axes[s][1]] = sizing;
        changed = true;
      }
    }
    return changed;
  }

  // An instance part shows its target component: a glyph or another set's
  // component. A literal size resizes it.
  async function applyInstance(node, spec, target) {
    var changed = false;
    var main = await node.getMainComponentAsync();
    if (!main || main.id !== target.id) {
      node.swapComponent(target);
      main = target;
      changed = true;
    }
    // A size is a bound variable or a literal; without one the instance keeps its component's.
    var literal = [node.width, node.height];
    var axes = ['width', 'height'];
    for (var a = 0; a < axes.length; a += 1) {
      var size = spec[axes[a]];
      if (size && size.token) changed = setNumber(node, axes[a], size) || changed;
      else literal[a] = size ? size.value : main[axes[a]];
    }
    if (!near(node.width, literal[0]) || !near(node.height, literal[1])) {
      node.resize(literal[0], literal[1]);
      changed = true;
    }
    if (spec.type === 'INSTANCE') return setValue(node, 'isExposedInstance', Boolean(spec.expose)) || changed;
    // A glyph's stroke is styled on its single Vector: the component's, or
    // the instance's own `strokeWidth`, in the component's viewBox units, scaled
    // with the instance, since SVG strokes scale with the viewBox and Figma's do not.
    var vector = node.children.filter(function (child) { return child.name === 'Vector'; })[0];
    var source = main.children.filter(function (child) { return child.name === 'Vector'; })[0];
    if (!vector || !source) throw new Error('glyph ' + spec.glyph + ' has no Vector layer; rerun the glyph batch');
    changed = setPaints(vector, 'strokes', spec.strokes) || changed;
    var stroke = spec.strokeWidth === undefined ? source.strokeWeight : spec.strokeWidth;
    return setValue(vector, 'strokeWeight', Math.round(stroke * (node.width / main.width) * 1000) / 1000) || changed;
  }

  function isSlot(spec) { return Boolean(spec.componentPropertyReferences && spec.componentPropertyReferences.slotContentId); }
  function nodeType(spec) {
    if (spec.type === 'GLYPH' || spec.type === 'INSTANCE') return 'INSTANCE';
    return isSlot(spec) ? 'SLOT' : spec.type;
  }
  function targetOf(spec) {
    var id = spec.type === 'GLYPH' ? 'glyph:' + spec.glyph : spec.target;
    if (conflicts.has(id)) throw new Error(id + ' has duplicate tagged copies');
    var found = nodes.get(id);
    if (!found) throw new Error(id + ' is missing; apply the batch that builds it first');
    return found;
  }
  function createFor(spec, variant) {
    if (spec.type === 'TEXT') return figma.createText();
    if (spec.type === 'GLYPH' || spec.type === 'INSTANCE') return targetOf(spec).createInstance();
    if (!isSlot(spec)) return figma.createFrame();
    return variant.createSlot();
  }

  // Absolute children: overlays fill their parent, rings sit outset around it
  // by `outset`, bars sit along its bottom edge, and centred layers have their
  // centre on the point `at`, pinned per axis to the edge it sits on (a slider
  // thumb at 0 or 100) or else to the centre, so they keep their size when
  // the component is resized.
  function place(node, spec, parent) {
    var changed = false;
    changed = setValue(node, 'layoutPositioning', 'ABSOLUTE') || changed;
    if (spec.layout.placement === 'fill' || spec.layout.placement === 'outset') {
      var out = spec.layout.outset || 0;
      changed = setValue(node, 'constraints', { horizontal: 'STRETCH', vertical: 'STRETCH' }) || changed;
      if (!near(node.x, -out) || !near(node.y, -out)) { node.x = -out; node.y = -out; changed = true; }
      if (!near(node.width, parent.width + 2 * out) || !near(node.height, parent.height + 2 * out)) { node.resize(parent.width + 2 * out, parent.height + 2 * out); changed = true; }
    } else if (spec.layout.placement === 'centre') {
      var cx = spec.layout.at.x - node.width / 2;
      var cy = spec.layout.at.y - node.height / 2;
      var pin = function (at, extent) { return near(at, 0) ? 'MIN' : near(at, extent) ? 'MAX' : 'CENTER'; };
      changed = setValue(node, 'constraints', { horizontal: pin(spec.layout.at.x, parent.width), vertical: pin(spec.layout.at.y, parent.height) }) || changed;
      if (!near(node.x, cx) || !near(node.y, cy)) { node.x = cx; node.y = cy; changed = true; }
    } else if (spec.layout.placement === 'bottom-bar') {
      changed = setValue(node, 'constraints', { horizontal: 'STRETCH', vertical: 'MAX' }) || changed;
      var inset = parent.paddingLeft || 0;
      var width = Math.max(1, parent.width - inset - (parent.paddingRight || 0));
      if (!near(node.width, width)) { node.resize(width, node.height); changed = true; }
      if (!near(node.x, inset) || !near(node.y, parent.height - node.height)) {
        node.x = inset;
        node.y = parent.height - node.height;
        changed = true;
      }
    }
    return changed;
  }

  // Apply a part spec to `node`, reconciling its tagged children by part ID.
  // The component itself is the root part and keeps its own name.
  async function applyNode(node, spec, variantId, variant, owner) {
    var isRoot = node.id === variant.id;
    var changed = false;
    if (!isRoot) changed = setValue(node, 'name', spec.name) || changed;
    // Any part may carry opacity: a bound FLOAT variable or a literal.
    changed = setNumber(node, 'opacity', spec.opacity) || changed;
    // Figma turns a node about its top-left corner, counter-clockwise in degrees.
    changed = setValue(node, 'rotation', spec.rotation || 0) || changed;
    if (spec.modes) changed = setModes(node, spec.modes) || changed;
    if (spec.componentPropertyReferences && !isRoot) changed = applyRefs(node, spec.componentPropertyReferences, owner) || changed;
    if (spec.type === 'TEXT') return await applyText(node, spec.text) || changed;
    if (spec.type === 'GLYPH' || spec.type === 'INSTANCE') return await applyInstance(node, spec, targetOf(spec)) || changed;
    changed = await applyFrame(node, spec) || changed;
    var specs = spec.children || [];
    var expectedIds = specs.map(function (child) { return variantId + '/' + child.part; });
    var placed = [];
    for (var index = 0; index < specs.length; index += 1) {
      var childSpec = specs[index];
      var childId = expectedIds[index];
      if (conflicts.has(childId)) continue;
      var child = nodes.get(childId);
      var created = false;
      // A stub is built by another script of the variant; it keeps its place, and an absolute one is placed again.
      if (childSpec.stub) {
        if (child && childSpec.layout && child.parent.id === node.id) placed.push([child, childSpec]);
        continue;
      }
      try {
        if (child && child.type !== nodeType(childSpec)) {
          error(childId, 'existing ' + child.type + ' should be a ' + nodeType(childSpec) + '; left unchanged. Delete it by hand and rerun.');
          continue;
        }
        if (!child) {
          child = createFor(childSpec, variant);
          node.appendChild(child);
          tag(child, childId);
          nodes.set(childId, child);
          created = true;
        } else if (child.parent.id !== node.id) {
          node.appendChild(child);
          changed = true;
        }
        if (nodeType(childSpec) === 'SLOT' && child.type !== 'SLOT') throw new Error('the slot layer became a ' + child.type + ' when moved into ' + node.name);
        // Take absolute parts out of flow first so they never stretch the hugging parent.
        var positioned = childSpec.layout && childSpec.layout.positioning === 'ABSOLUTE' ? setValue(child, 'layoutPositioning', 'ABSOLUTE') : false;
        var childChanged = await applyNode(child, childSpec, variantId, variant, owner) || positioned;
        if (childSpec.layout && childSpec.layout.positioning === 'ABSOLUTE') placed.push([child, childSpec]);
        count(created, childChanged, childId);
      } catch (caught) {
        error(childId, caught);
      }
    }
    // Keep tagged children in spec order by appending them again, which moves
    // untagged children in front of them.
    var order = node.children.filter(function (child) { return expectedIds.indexOf(tagOf(child)) >= 0 && isOwned(child); }).map(tagOf);
    if (order.join('|') !== expectedIds.filter(function (id) { return nodes.has(id); }).join('|')) {
      for (var o = 0; o < expectedIds.length; o += 1) {
        if (nodes.has(expectedIds[o])) node.appendChild(nodes.get(expectedIds[o]));
      }
      changed = true;
    }
    for (var c = 0; c < node.children.length; c += 1) {
      var childTag = tagOf(node.children[c]);
      if (childTag && childTag.indexOf(variantId + '/') === 0 && expectedIds.indexOf(childTag) < 0) orphan(childTag);
    }
    for (var pl = 0; pl < placed.length; pl += 1) changed = place(placed[pl][0], placed[pl][1], node) || changed;
    return changed;
  }

  for (var f = 0; f < sets.length; f += 1) {
    var setSpec = sets[f];
    var standalone = Boolean(setSpec.standalone);
    var set = standalone ? null : nodes.get(setSpec.id);
    var setConflict = !standalone && conflicts.has(setSpec.id);
    // Find or create each component, empty and named, so a new set can be combined first.
    var ready = [];
    for (var i = 0; i < setSpec.variants.length; i += 1) {
      var variantSpec = setSpec.variants[i];
      if (conflicts.has(variantSpec.id)) continue;
      var variant = nodes.get(variantSpec.id);
      var made = !variant;
      if (made) {
        variant = figma.createComponent();
        page.appendChild(variant);
        variant.name = standalone ? GENERATED + setSpec.name : variantSpec.name;
        tag(variant, variantSpec.id);
        nodes.set(variantSpec.id, variant);
      }
      // A variant split across pieces arrives more than once; only its first piece created it.
      ready.push([variant, variantSpec, made]);
    }
    if (!standalone && !setConflict) {
      try {
        if (!set) {
          // A new set, or one removed while its components remain: combine
          // every component of this batch that no set holds.
          // A variant split over pieces is ready once per piece; it is combined once.
          var loose = ready.filter(function (entry, at) {
            return entry[0].parent.type !== 'COMPONENT_SET' && ready.findIndex(function (other) { return other[0].id === entry[0].id; }) === at;
          }).map(function (entry) { return entry[0]; });
          if (!loose.length) throw new Error('component set has no components to combine');
          set = figma.combineAsVariants(loose, page);
          tag(set, setSpec.id);
          nodes.set(setSpec.id, set);
          set.name = GENERATED + setSpec.name;
          count(true, false, setSpec.id);
        } else {
          var moved = false;
          for (var n = 0; n < ready.length; n += 1) {
            if (ready[n][0].parent.id !== set.id) {
              set.appendChild(ready[n][0]);
              moved = moved || !ready[n][2];
            }
          }
          count(false, setValue(set, 'name', GENERATED + setSpec.name) || moved, setSpec.id);
        }
      } catch (caught) {
        error(setSpec.id, caught);
      }
    }
    var owner = standalone ? (ready[0] ? ready[0][0] : null) : set;
    if (setSpec.componentProperties && owner) ensureProperties(owner, setSpec.componentProperties, setSpec.id);
    for (var r = 0; r < ready.length; r += 1) {
      var entry = ready[r];
      try {
        var variantChanged = setValue(entry[0], 'name', standalone ? GENERATED + setSpec.name : entry[1].name);
        if (entry[0].getSharedPluginData(NS, 'grid') !== entry[1].grid.join(',')) {
          entry[0].setSharedPluginData(NS, 'grid', entry[1].grid.join(','));
          variantChanged = true;
        }
        variantChanged = await applyNode(entry[0], entry[1].node, entry[1].id, entry[0], owner) || variantChanged;
        count(entry[2], variantChanged, entry[1].id);
      } catch (caught) {
        error(entry[1].id, caught);
      }
    }
  }
}
