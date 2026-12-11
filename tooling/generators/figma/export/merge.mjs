/*
 * Merges the per-page export files into one library structure export, the
 * input of `src/library-snapshot.mjs`. Adds each entry's nested modes (from
 * `_nested-modes.json`), the reasons an entry is private, and its
 * designer-facing control collections: those some component sets explicitly
 * on an instance or slot, never only on a component root. Both paths must be
 * outside the repository; the library's key comes from
 * MUXUI_FIGMA_LIBRARY_FILE_KEY and is written only to the export.
 *   node export/merge.mjs <pages folder> <export.json>
 */
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { outsideRepository } from './outside.mjs';

const [pagesArgument, outputArgument] = process.argv.slice(2);
const fileKey = process.env.MUXUI_FIGMA_LIBRARY_FILE_KEY;
if (!pagesArgument || !outputArgument || !/^[A-Za-z0-9]{8,64}$/u.test(fileKey ?? '')) {
  console.error('usage: MUXUI_FIGMA_LIBRARY_FILE_KEY=<library key> node export/merge.mjs <pages folder> <export.json>, both outside the repository');
  process.exit(2);
}
const [pages, output] = [outsideRepository(pagesArgument), outsideRepository(outputArgument)];
const readJson = (name) => JSON.parse(readFileSync(join(pages, name), 'utf8'));

const pageFiles = readdirSync(pages).filter((name) => /^\d\d-.*\.json$/u.test(name)).sort();
const pageList = [];
const entries = [];
for (const name of pageFiles) {
  const page = readJson(name);
  pageList.push({ page: page.page, index: page.index, entries: page.entries.length });
  entries.push(...page.entries);
}
const nested = Map.groupBy(readJson('_nested-modes.json'), ({ entryId }) => entryId);
for (const entry of entries) {
  const rows = nested.get(entry.id) ?? [];
  if (!rows.length) continue;
  entry.nestedExplicitModes = rows.filter(({ isDefault }) => isDefault).map(({ path, node, collection, mode, sourceMode, override }) => ({ path, node, collection, mode, sourceMode, override }));
  const overrides = {};
  for (const { collection, mode, override } of rows) {
    if (!override) continue;
    const summary = (overrides[collection] ??= { modes: [], count: 0 });
    summary.count += 1;
    if (!summary.modes.includes(mode)) summary.modes.push(mode);
  }
  if (!Object.keys(overrides).length) continue;
  entry.nestedModeOverrides = overrides;
  for (const [collection, { modes }] of Object.entries(overrides)) {
    const summary = ((entry.explicitModeCollections ??= {})[collection] ??= { nodeTypes: [], modes: [] });
    if (!summary.nodeTypes.includes('INSTANCE')) summary.nodeTypes.push('INSTANCE');
    summary.modes.push(...modes.filter((mode) => !summary.modes.includes(mode)));
  }
}
const control = new Set();
for (const entry of entries) {
  entry.privateReason = [['name', /^[._]/u.test(entry.name)], ['unpublished', entry.published === false]].filter(([, hit]) => hit).map(([reason]) => reason);
  for (const [collection, { nodeTypes }] of Object.entries(entry.explicitModeCollections ?? {})) if (nodeTypes.includes('INSTANCE') || nodeTypes.includes('SLOT')) control.add(collection);
}
for (const entry of entries) {
  const used = Object.keys(entry.explicitModeCollections ?? {}).filter((collection) => control.has(collection)).sort();
  if (used.length) entry.controlCollections = used;
}
const document = {
  format: 'muxui-figma-library-structure-v1',
  fileKey,
  exportedAt: new Date().toISOString(),
  notes: {
    scope: 'One entry per component set and per component outside a set, on every page.',
    private: 'Name starts with . or _, or getPublishStatusAsync() is UNPUBLISHED.',
    defaultVariant: 'instances, explicitModes, propertyReferences, layout and boundVariables describe the default variant only (the component itself when standalone); explicitModeCollections and the variant census cover every variant.',
    paths: 'Layer paths are arrays of layer names below the default variant root; walks never enter instances.',
    nestedModes: 'nestedExplicitModes lists modes set on layers inside instances in the default variant, compared with the source layer; nestedModeOverrides counts overrides across every variant and feeds explicitModeCollections.',
  },
  pages: pageList,
  components: entries,
};
writeFileSync(`${output}.part`, JSON.stringify(document, null, 1));
renameSync(`${output}.part`, output);
console.log(`${entries.length} entries from ${pageFiles.length} pages; control collections: ${[...control].sort().join(', ')}`);
