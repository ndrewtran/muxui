/*
 * Applier core: ownership and stamps. The applier is not run as a module:
 * `applierCode` (applier.mjs) joins the bodies of the job's modules into one
 * function, so a module's top-level `var`s and functions are visible to the
 * modules after it and its statements run in module order. Module bodies keep
 * conservative syntax for the plugin sandbox (no optional chaining, nullish
 * coalescing, spread or arrow functions) and close over nothing but `figma`,
 * `payload`, the other modules and `release` (applier.mjs).
 *
 * Every node the applier owns carries shared plugin data `muxui` / `id`: its
 * tagged `Generated` page, glyph components and their vectors, component
 * sets, components, parts and previews. A tag alone does not prove
 * ownership: Figma copies plugin data onto duplicates, and instances report
 * their main component's data. Every tagged node is also stamped with its own
 * node ID (`muxui` / `node`). A copy carries the stamp under a new ID, so it
 * is reported in `copies` and never adopted or written; the original keeps
 * updating. A node is owned only when its type matches its ID prefix, it sits
 * under its tagged owner, and its stamp is its own ID. Instances are owned
 * only as parts or preview cells whose main component carries another tag. A
 * tagged node with no stamp predates stamps: it is adopted and stamped
 * (`stamped`) only when it is the sole eligible node for its tag; when two
 * unstamped nodes share a tag, both are reported as errors and left alone.
 *
 * Nothing outside the tagged page is read or written, and untagged nodes are
 * never changed. An untagged page named `Generated` gets a separate page
 * beside it.
 */
export async function applierCore(figma, payload) {
  var NS = 'muxui';
  var KEY = 'id';
  var STAMP = 'node';
  var PAGE_ID = 'page:generated';
  var LOCK = 'lock';
  var LOCK_MS = 600000;
  var EPSILON = 0.0005;
  // Canvas positions and set sizes round-trip through Figma's float geometry.
  var LAYOUT_EPSILON = 0.01;
  var summary = { batch: payload.batch, total: payload.total, created: 0, updated: 0, unchanged: 0, updatedIds: [], stamped: 0, copyCount: 0, copies: [], orphanCount: 0, orphans: [], errorCount: 0, errors: [], notices: [] };

  // Repeated subtrees arrive once in `defs` and are referenced as { $: index }.
  function expand(value) {
    if (Array.isArray(value)) return value.map(expand);
    if (!value || typeof value !== 'object') return value;
    var keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '$') return expand(payload.defs[value.$]);
    var result = {};
    for (var k = 0; k < keys.length; k += 1) result[keys[k]] = expand(value[keys[k]]);
    return result;
  }

  // Nodes are compared by `id`: Plugin API wrappers need not be identical objects.
  function tagOf(node) { return node.getSharedPluginData(NS, KEY); }
  function tag(node, id) {
    node.setSharedPluginData(NS, KEY, id);
    node.setSharedPluginData(NS, STAMP, node.id);
  }
  // The node's own stamp, or '' when it has none. An instance that never set
  // its own reads its main component's, which is not a stamp of its own.
  function stampOf(node, main) {
    var stamp = node.getSharedPluginData(NS, STAMP);
    return main && stamp === main.id ? '' : stamp;
  }
  // Stamp a legacy node adopted under the sole-match rule.
  function adopt(node) {
    node.setSharedPluginData(NS, STAMP, node.id);
    summary.stamped += 1;
  }
  function copy(id, node) {
    summary.copyCount += 1;
    if (summary.copies.length < 50) summary.copies.push({ id: id, node: node.id, stamp: node.getSharedPluginData(NS, STAMP) });
  }
  function error(id, message) {
    summary.errorCount += 1;
    if (summary.errors.length < 50) summary.errors.push({ id: id, message: String(message && message.message ? message.message : message).slice(0, 300) });
  }
  function orphan(id) {
    summary.orphanCount += 1;
    if (summary.orphans.length < 100) summary.orphans.push(id);
  }
  // Tally one owned node; the first updated IDs are reported to explain reruns.
  function count(created, changed, id) {
    if (created) summary.created += 1;
    else if (changed) {
      summary.updated += 1;
      if (summary.updatedIds.length < 20) summary.updatedIds.push(id);
    } else summary.unchanged += 1;
  }
  function near(left, right) { return Math.abs(left - right) < EPSILON; }
  // Move `node` to (x, y) unless it is already there; true when it moved.
  function moveTo(node, x, y) {
    if (Math.abs(node.x - x) < LAYOUT_EPSILON && Math.abs(node.y - y) < LAYOUT_EPSILON) return false;
    node.x = x;
    node.y = y;
    return true;
  }
  function same(left, right) {
    if (typeof left === 'number' && typeof right === 'number') return near(left, right);
    if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return left === right;
    if (Array.isArray(left) !== Array.isArray(right)) return false;
    var keys = Object.keys(right);
    for (var index = 0; index < keys.length; index += 1) {
      if (!same(left[keys[index]], right[keys[index]])) return false;
    }
    return Array.isArray(left) ? left.length === right.length : true;
  }
  function setValue(node, field, value) {
    if (same(node[field], value)) return false;
    node[field] = value;
    return true;
  }

  // The Generated page: the one tagged page, else a new page. An untagged
  // page that already has the name is a designer's, so the new page gets a
  // distinct name instead of adopting it.
  var pages = figma.root.children;
  var taggedPages = pages.filter(function (candidate) {
    if (tagOf(candidate) !== PAGE_ID) return false;
    var stamp = stampOf(candidate);
    if (stamp && stamp !== candidate.id) {
      copy(PAGE_ID, candidate);
      return false;
    }
    return true;
  });
  if (taggedPages.length > 1) {
    error(PAGE_ID, taggedPages.length + ' pages carry this tag (' + taggedPages.map(function (candidate) { return candidate.id; }).join(', ') + '); left untouched. Untag the copies and rerun.');
    return summary;
  }
  var page = taggedPages[0] || null;
  if (page && !stampOf(page)) adopt(page);
  if (!page) {
    var taken = pages.some(function (candidate) { return candidate.name === payload.page; });
    page = figma.createPage();
    page.name = taken ? payload.page + ' (Mux UI)' : payload.page;
    tag(page, PAGE_ID);
    summary.notices.push('created page ' + page.name + (taken ? ' because an untagged page named ' + payload.page + ' exists' : ''));
  }
  // Run lock: a timestamp on the page, taken before the first await so two
  // runs cannot both pass the check. A timed-out tool call may leave its run
  // going, so a recent lock refuses; `apply` releases it only while it is
  // still this run's.
  var lockedAt = Number(page.getSharedPluginData(NS, LOCK)) || 0;
  var now = Date.now();
  if (now - lockedAt < LOCK_MS) {
    error(PAGE_ID, 'MUXUI_FIGMA_RUN_LOCKED: a run started ' + Math.round((now - lockedAt) / 1000) + ' s ago and has not finished; wait for its summary, or clear the lock as the runbook says, then rerun');
    return summary;
  }
  page.setSharedPluginData(NS, LOCK, String(now));
  release = function () {
    if (page.getSharedPluginData(NS, LOCK) === String(now)) page.setSharedPluginData(NS, LOCK, '');
  };
  if (page.loadAsync) await page.loadAsync();
  // `figma.create*` puts new nodes on the current page, which starts as the
  // first page; switch first so no node is ever created on another page.
  if (figma.setCurrentPageAsync) await figma.setCurrentPageAsync(page);

  // What a tag may be: allowed node types, the tag of the owner it must sit
  // under, its level (owners before their parts), and for instances the tag
  // prefixes their main component may carry. Set keys and variant keys arrive
  // with `/` escaped, so `/` only separates an owner from its parts.
  function kindOf(id) {
    var segments = id.split('/');
    if (id.indexOf('component-set:') === 0) return segments.length === 1 ? { types: ['COMPONENT_SET'], level: 1 } : null;
    if (id.indexOf('component:') === 0) {
      if (segments.length === 2) return { types: ['COMPONENT'], level: 1 };
      return { types: ['FRAME', 'SLOT', 'TEXT', 'INSTANCE'], owner: segments[0] + '/' + segments[1], level: 2, main: ['glyph:', 'component:'] };
    }
    if (id.indexOf('glyph:') === 0) {
      if (segments.length === 1) return { types: ['COMPONENT'], level: 1 };
      return segments.length === 2 ? { types: ['VECTOR'], owner: segments[0], level: 2 } : null;
    }
    if (id.indexOf('preview:') === 0) {
      if (segments.length === 1) return { types: ['FRAME'], level: 1 };
      if (segments.length === 2) return { types: ['FRAME'], owner: segments[0], level: 2 };
      return segments.length === 3 ? { types: ['INSTANCE'], owner: segments[0] + '/' + segments[1], level: 3, main: ['component:'] } : null;
    }
    return null;
  }
  function mainAllowed(main, prefixes) {
    var mainTag = main ? tagOf(main) : '';
    return prefixes.some(function (prefix) { return mainTag.indexOf(prefix) === 0; });
  }
  // Tagged candidates in tree order with their tagged ancestors. Instance
  // sublayers report their main component's plugin data, so the walk never
  // descends into instances.
  function collect(root, ancestors, found) {
    var kids = root.children || [];
    for (var index = 0; index < kids.length; index += 1) {
      var kid = kids[index];
      var id = tagOf(kid);
      var kind = id ? kindOf(id) : null;
      var own = ancestors;
      if (kind) {
        found.push({ node: kid, id: id, kind: kind, ancestors: ancestors });
        own = ancestors.concat([{ id: id, nodeId: kid.id }]);
      }
      if (kid.type !== 'INSTANCE') collect(kid, own, found);
    }
    return found;
  }
  var candidates = collect(page, [], []);
  var nodes = new Map();
  // Tags held by more than one eligible node: reported once and never written.
  var conflicts = new Set();
  var acceptedIds = new Set();
  for (var level = 1; level <= 3; level += 1) {
    var byTag = new Map();
    for (var ci = 0; ci < candidates.length; ci += 1) {
      var candidate = candidates[ci];
      var kind = candidate.kind;
      if (kind.level !== level || kind.types.indexOf(candidate.node.type) < 0) continue;
      if (kind.owner && !candidate.ancestors.some(function (ancestor) { return ancestor.id === kind.owner && acceptedIds.has(ancestor.nodeId); })) continue;
      var main = null;
      if (candidate.node.type === 'INSTANCE') {
        main = await candidate.node.getMainComponentAsync();
        if (!mainAllowed(main, kind.main)) continue;
      }
      var stamp = stampOf(candidate.node, main);
      if (stamp && stamp !== candidate.node.id) {
        copy(candidate.id, candidate.node);
        continue;
      }
      if (!byTag.has(candidate.id)) byTag.set(candidate.id, { stamped: [], legacy: [] });
      byTag.get(candidate.id)[stamp ? 'stamped' : 'legacy'].push(candidate.node);
    }
    byTag.forEach(function (group, id) {
      // A stamped original wins; an unstamped node beside it is a copy made before stamps.
      var owner = group.stamped.length === 1 ? group.stamped[0] : null;
      if (owner) group.legacy.forEach(function (node) { copy(id, node); });
      else if (!group.stamped.length && group.legacy.length === 1) {
        owner = group.legacy[0];
        adopt(owner);
      }
      if (owner) {
        nodes.set(id, owner);
        acceptedIds.add(owner.id);
        return;
      }
      var held = group.stamped.length ? group.stamped : group.legacy;
      conflicts.add(id);
      error(id, held.length + ' nodes carry this tag (' + held.map(function (node) { return node.id; }).join(', ') + '); all are left untouched. Delete or untag the copies and rerun.');
    });
  }
  // True when `node` is the owned node for its tag, not a copy or an instance.
  function isOwned(node) {
    var owned = nodes.get(tagOf(node));
    return Boolean(owned) && owned.id === node.id;
  }
  // Create a tagged child of `parent` unless the tag is owned already; returns [node, created, moved].
  function ownedChild(id, parent, make) {
    var found = nodes.get(id);
    if (!found) {
      found = make();
      parent.appendChild(found);
      tag(found, id);
      nodes.set(id, found);
      return [found, true, false];
    }
    if (found.parent.id !== parent.id) {
      parent.appendChild(found);
      return [found, false, true];
    }
    return [found, false, false];
  }
}
