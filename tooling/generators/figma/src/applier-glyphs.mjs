/*
 * Applier glyphs: one component per Lucide icon the spec draws, named
 * `.Generated/Lucide/<icon>` and built from its SVG. Like the library's Lucide
 * icons it holds one vector named `Vector`, so a component that styles the
 * Vector of its icon instance styles every path of an icon swapped in. A
 * changed SVG replaces that vector, the only node the applier ever deletes.
 * A module body; see applier-core.mjs.
 */
export async function applierGlyphs(figma, payload) {
  for (var g = 0; g < payload.glyphs.length; g += 1) {
    var glyphSpec = payload.glyphs[g];
    if (conflicts.has(glyphSpec.id)) continue;
    try {
      var component = nodes.get(glyphSpec.id);
      var createdGlyph = !component;
      var glyphChanged = false;
      if (createdGlyph || component.getSharedPluginData(NS, 'svg') !== glyphSpec.svg) {
        var imported = figma.createNodeFromSvg(glyphSpec.svg);
        page.appendChild(imported);
        var paths = imported.findAll(function (child) { return child.type === 'VECTOR'; });
        if (!paths.length) {
          imported.remove();
          throw new Error('the SVG has no paths');
        }
        // A fresh import has no overrides to lose, so flattening it is safe.
        var vector = paths.length > 1 ? figma.flatten(paths, imported) : paths[0];
        vector.name = 'Vector';
        vector.constraints = { horizontal: 'SCALE', vertical: 'SCALE' };
        if (createdGlyph) {
          component = figma.createComponentFromNode(imported);
          tag(component, glyphSpec.id);
          nodes.set(glyphSpec.id, component);
        } else {
          var stale = nodes.get(glyphSpec.id + '/vector');
          if (stale && isOwned(stale)) stale.remove();
          // The vector scales with its constraints, so the component takes the new SVG's size first.
          if (!near(component.width, imported.width) || !near(component.height, imported.height)) component.resize(imported.width, imported.height);
          component.appendChild(vector);
          imported.remove();
          glyphChanged = true;
        }
        tag(vector, glyphSpec.id + '/vector');
        nodes.set(glyphSpec.id + '/vector', vector);
        component.setSharedPluginData(NS, 'svg', glyphSpec.svg);
      }
      // The SVG import frame keeps a hidden white fill; glyphs paint strokes only.
      glyphChanged = setPaints(component, 'fills', []) || glyphChanged;
      glyphChanged = setValue(component, 'name', glyphSpec.name) || glyphChanged;
      count(createdGlyph, glyphChanged, glyphSpec.id);
    } catch (caught) {
      error(glyphSpec.id, caught);
    }
  }
}
