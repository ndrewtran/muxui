// Read-only: explicit variable modes on layers inside instances, in every variant of every
// set and standalone component outside Lucide Icons and Foundations. Each is compared with its
// source layer (the plain id after the last ';') to tell an override from an inherited mode.
// POSTs <base>save/pages/_nested-modes.json, beside extract.js's pages. Never looks up an
// instance sublayer by its own id. Run like extract.js, with the same `fileKey`.
const { base, fileKey } = args;
if (!fileKey || figma.fileKey !== fileKey) throw new Error('MUXUI_FIGMA_WRONG_FILE: this export reads only the library named by MUXUI_FIGMA_LIBRARY_FILE_KEY');
await figma.loadAllPagesAsync();
const cols = await figma.variables.getLocalVariableCollectionsAsync();
const colById = new Map(cols.map((c) => [c.id, c]));
const modesOf = (n) => Object.entries(n.explicitVariableModes || {}).map(([cid, mid]) => { const c = colById.get(cid); return { collection: c ? c.name : cid, mode: (c && c.modes.find((m) => m.modeId === mid)?.name) || mid }; });
const rows = [];
let checked = 0;
for (const page of figma.root.children) {
  if (page.name === 'Lucide Icons' || page.name === 'Foundations') continue;
  const roots = page.findAllWithCriteria({ types: ['COMPONENT_SET', 'COMPONENT'] }).filter((n) => n.type === 'COMPONENT_SET' || n.parent.type !== 'COMPONENT_SET');
  for (const root of roots) {
    const variants = root.type === 'COMPONENT_SET' ? root.children.filter((c) => c.type === 'COMPONENT') : [root];
    const dv = root.type === 'COMPONENT_SET' ? root.defaultVariant : root;
    for (const v of variants) {
      // Iterative walk with paths; inside = below at least one instance.
      const stack = [[v, [], false]];
      while (stack.length) {
        const [n, path, inside] = stack.pop();
        if (inside) {
          const m = modesOf(n);
          if (m.length) {
            checked++;
            const srcId = n.id.split(';').pop();
            let src = null; try { src = await figma.getNodeByIdAsync(srcId); } catch (e) {}
            const sm = src ? modesOf(src) : null;
            for (const x of m) {
              const s = sm && sm.find((y) => y.collection === x.collection);
              rows.push({ page: page.name, entry: root.name, entryId: root.id, variant: v.name, isDefault: v === dv, path, node: n.type, ...x, sourceMode: s ? s.mode : null, override: !s || s.mode !== x.mode });
            }
          }
        }
        if ('children' in n) for (let i = n.children.length - 1; i >= 0; i--) stack.push([n.children[i], [...path, n.children[i].name], inside || n.type === 'INSTANCE']);
      }
    }
  }
}
globalThis.__lsFetches = (globalThis.__lsFetches || 0) + 1;
const r = await fetch(base + 'save/pages/_nested-modes.json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rows) });
return { status: r.status, rows: rows.length, checked, overrides: rows.filter((x) => x.override).length, fetches: globalThis.__lsFetches };
