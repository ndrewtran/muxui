import { readFile } from 'node:fs/promises';
import { parseJsonStrict } from '@muxui/schema';
import { resolveCatalogGraph } from '../../src/local-resolver.mjs';

/**
 * Synthetic package, catalog, renderer, release-manifest, cache and workspace-graph tuples, older query API versions
 * included. The fixture grammar is test-only, not a public schema: production code reads package manifests, the pnpm
 * lockfile and the installed package graph.
 */
export async function corpus() {
  return parseJsonStrict(await readFile(new URL('../../../../tests/fixtures/g0.4/corpus.json', import.meta.url), 'utf8'));
}

export function resolve(value, graph) {
  const { expected: _expected, ...normalizedGraph } = graph;
  return resolveCatalogGraph({
    packageManager: value.packageManager,
    catalogs: value.catalogs,
    rendererDescriptors: value.rendererDescriptors,
    releaseManifests: value.releaseManifests,
    graph: normalizedGraph,
  });
}

export const directGraph = (value) => value.graphs.find(({ id }) => id === 'selected-direct-compatible');
