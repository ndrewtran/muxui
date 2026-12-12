/*
 * Applier layout: the orphan check reports tagged sets, components and
 * glyphs the spec no longer expects, then lays out the glyph row and each
 * set's variant grid. Layout moves count as updates (one tally per glyph row
 * and per set), so an unchanged rerun proves the canvas layout is stable too.
 * A module body; see applier-core.mjs.
 */
export async function applierLayout(figma, payload) {
  var expectedSpec = payload.expected;
  var expected = new Set();
  expectedSpec.glyphs.forEach(function (name) { expected.add('glyph:' + name); });
  expectedSpec.sets.forEach(function (entry) { if (!entry[1]) expected.add('component-set:' + entry[0]); });
  // Component keys arrive as each set's axes with their values and one base-36 value index per axis per key.
  function componentIds(key) {
    var axes = expectedSpec.variants[key][0];
    var codes = expectedSpec.variants[key][1];
    if (!axes.length) return ['component:' + key + '/' + codes];
    var ids = [];
    for (var c = 0; c < codes.length; c += axes.length) {
      var segments = [];
      for (var a = 0; a < axes.length; a += 1) segments.push(axes[a][0] + '=' + axes[a][1][parseInt(codes.charAt(c + a), 36)]);
      ids.push('component:' + key + '/' + segments.join(','));
    }
    return ids;
  }
  Object.keys(expectedSpec.variants).forEach(function (key) { componentIds(key).forEach(function (id) { expected.add(id); }); });
  var owned = Array.from(nodes.keys()).filter(function (id) {
    if (id.indexOf('component-set:') === 0) return true;
    if (id.indexOf('glyph:') === 0) return id.indexOf('/') < 0;
    return id.indexOf('component:') === 0 && id.split('/').length === 2;
  }).sort();
  for (var o = 0; o < owned.length; o += 1) {
    if (!expected.has(owned[o])) orphan(owned[o]);
  }
  var GAP = 24;
  var cursor = 0;
  var glyphsMoved = false;
  for (var gl = 0; gl < expectedSpec.glyphs.length; gl += 1) {
    var glyphNode = nodes.get('glyph:' + expectedSpec.glyphs[gl]);
    if (!glyphNode) continue;
    glyphsMoved = moveTo(glyphNode, cursor, 0) || glyphsMoved;
    cursor += glyphNode.width + GAP;
  }
  count(false, glyphsMoved, 'layout:glyphs');
  var top = 120;
  for (var si = 0; si < expectedSpec.sets.length; si += 1) {
    var key = expectedSpec.sets[si][0];
    var standalone = expectedSpec.sets[si][1];
    var laidOut = nodes.get(standalone ? componentIds(key)[0] : 'component-set:' + key);
    if (!laidOut) continue;
    var setMoved = false;
    if (!standalone) {
      var widths = [];
      var heights = [];
      var cells = laidOut.children.filter(isOwned).map(function (child) {
        var grid = child.getSharedPluginData(NS, 'grid').split(',').map(Number);
        widths[grid[1]] = Math.max(widths[grid[1]] || 0, child.width);
        heights[grid[0]] = Math.max(heights[grid[0]] || 0, child.height);
        return [child, grid];
      });
      var offset = function (sizes, index) {
        var total = GAP;
        for (var k = 0; k < index; k += 1) total += (sizes[k] || 0) + GAP;
        return total;
      };
      cells.forEach(function (cell) {
        setMoved = moveTo(cell[0], offset(widths, cell[1][1]), offset(heights, cell[1][0])) || setMoved;
      });
      var setWidth = offset(widths, widths.length);
      var setHeight = offset(heights, heights.length);
      if (Math.abs(laidOut.width - setWidth) >= LAYOUT_EPSILON || Math.abs(laidOut.height - setHeight) >= LAYOUT_EPSILON) {
        laidOut.resizeWithoutConstraints(setWidth, setHeight);
        setMoved = true;
      }
    }
    setMoved = moveTo(laidOut, 0, top) || setMoved;
    count(false, setMoved, 'layout:' + (standalone ? 'component:' : 'component-set:') + key);
    top += laidOut.height + 120;
  }
}
