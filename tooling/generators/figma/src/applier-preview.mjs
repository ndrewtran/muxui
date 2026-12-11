/*
 * Applier preview (the last batch): a tagged preview per set beside the laid
 * out sets, one row per mode combination. Each row pins its explicit
 * variable modes by collection and mode name and paints the canvas variable.
 * A module body; see applier-core.mjs.
 */
export async function applierPreview(figma, payload) {
  var preview = payload.preview;
  var rightEdge = 0;
  nodes.forEach(function (candidate, id) {
    if (id.indexOf('component-set:') === 0 || (id.indexOf('component:') === 0 && id.split('/').length === 2 && candidate.parent.type !== 'COMPONENT_SET')) rightEdge = Math.max(rightEdge, candidate.x + candidate.width);
  });
  function autoLayout(frame, mode, fills) {
    var changed = setValue(frame, 'layoutMode', mode);
    changed = setValue(frame, 'counterAxisAlignItems', mode === 'HORIZONTAL' ? 'CENTER' : 'MIN') || changed;
    changed = setNumber(frame, 'itemSpacing', { value: mode === 'HORIZONTAL' ? 16 : 0 }) || changed;
    var sides = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
    for (var side = 0; side < sides.length; side += 1) changed = setNumber(frame, sides[side], { value: mode === 'HORIZONTAL' ? 16 : 0 }) || changed;
    changed = setValue(frame, 'layoutSizingHorizontal', 'HUG') || changed;
    changed = setValue(frame, 'layoutSizingVertical', 'HUG') || changed;
    return setPaints(frame, 'fills', fills) || changed;
  }
  for (var pf = 0; pf < preview.families.length; pf += 1) {
    var previewSpec = preview.families[pf];
    var previewId = 'preview:' + previewSpec.family;
    if (conflicts.has(previewId)) continue;
    try {
      var outer = ownedChild(previewId, page, function () { return figma.createFrame(); });
      var outerChanged = setValue(outer[0], 'name', '.Generated/Preview/' + previewSpec.name) || outer[2];
      outerChanged = autoLayout(outer[0], 'VERTICAL', []) || outerChanged;
      var anchor = nodes.get(previewSpec.anchor);
      outerChanged = moveTo(outer[0], rightEdge + 240, anchor ? anchor.y : 0) || outerChanged;
      count(outer[1], outerChanged, previewId);
      for (var r = 0; r < preview.rows.length; r += 1) {
        var rowSpec = preview.rows[r];
        var rowId = previewId + '/' + rowSpec.name;
        if (conflicts.has(rowId)) continue;
        var row = ownedChild(rowId, outer[0], function () { return figma.createFrame(); });
        var rowChanged = setValue(row[0], 'name', rowSpec.name) || row[2];
        rowChanged = autoLayout(row[0], 'HORIZONTAL', [{ token: preview.canvas }]) || rowChanged;
        rowChanged = setModes(row[0], rowSpec.modes) || rowChanged;
        var instanceIds = [];
        for (var pv = 0; pv < previewSpec.variants.length; pv += 1) {
          var sourceId = 'component:' + previewSpec.family + '/' + previewSpec.variants[pv];
          var source = nodes.get(sourceId);
          var instanceId = rowId + '/' + previewSpec.variants[pv];
          instanceIds.push(instanceId);
          if (conflicts.has(instanceId) || conflicts.has(sourceId)) continue;
          if (!source) {
            error(instanceId, 'component is missing; apply the variant batches first');
            continue;
          }
          var made = ownedChild(instanceId, row[0], function () { return source.createInstance(); });
          var instanceChanged = made[2];
          if (!made[1] && (await made[0].getMainComponentAsync()).id !== source.id) {
            made[0].swapComponent(source);
            instanceChanged = true;
          }
          count(made[1], instanceChanged, instanceId);
        }
        var order = row[0].children.filter(isOwned).map(tagOf).filter(function (id) { return instanceIds.indexOf(id) >= 0; });
        var wanted = instanceIds.filter(function (id) { return nodes.has(id); });
        if (order.join('|') !== wanted.join('|')) {
          for (var w = 0; w < wanted.length; w += 1) row[0].appendChild(nodes.get(wanted[w]));
          rowChanged = true;
        }
        // A designer's instance reports its main component's tag; it is not an orphan.
        for (var rc = 0; rc < row[0].children.length; rc += 1) {
          var extraNode = row[0].children[rc];
          var extra = tagOf(extraNode);
          if (extra && instanceIds.indexOf(extra) < 0 && (extraNode.type !== 'INSTANCE' || isOwned(extraNode))) orphan(extra);
        }
        count(row[1], rowChanged, rowId);
      }
    } catch (caught) {
      error(previewId, caught);
    }
  }
}
