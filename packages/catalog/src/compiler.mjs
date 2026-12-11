import { readFile } from 'node:fs/promises';
import { posix, resolve } from 'node:path';
import {
  QUERY_API_VERSIONS,
  SCHEMA_VERSION,
  SchemaValidationError,
  bindingContentRevision,
  bindingSpecRevision,
  canonicalDigest,
  canonicalJson,
  compilePlatformSafetyRequirementSets,
  contentRevision,
  mergeDerivedApis,
  parseJsonStrict,
  patternCategoryGroups,
  patternGroup,
  patternRevision,
  sha256Digest,
  validateCatalogRecords,
  validateDerivedApi,
  validateFamily,
  validatePatternCategories,
} from '@muxui/schema';
import { compileTokenRequirementSet, validateSourceCrosswalk } from '@muxui/tokens';
import { auditPatternAssets, patternContentIssues } from './pattern-content.mjs';
import { patternImportIssues } from './pattern-imports.mjs';
const SOURCE_MANIFEST_SCHEMA = 'muxui-catalog-source-manifest-v1';

/**
 * A source file the compiler rejects before schema or graph checks. `reason`
 * names the rule and `path` the repository-relative file, so authoring tools
 * can link the failure without parsing the message.
 */
export class CatalogSourceError extends Error {
  constructor(reason, path, message) {
    super(`MUXUI_CATALOG_SOURCE_INVALID: ${message}`);
    this.name = 'CatalogSourceError';
    this.code = 'MUXUI_CATALOG_SOURCE_INVALID';
    this.reason = reason;
    this.path = path;
  }
}

function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sortByKeys(values, keys) {
  return [...values].sort((left, right) => {
    for (const key of keys) {
      const comparison = compareText(String(left[key]), String(right[key]));
      if (comparison !== 0) return comparison;
    }
    return 0;
  });
}

function assertRelativePath(path, field) {
  if (
    typeof path !== 'string'
    || path.length === 0
    || path.startsWith('/')
    || path.split('/').includes('..')
  ) {
    throw new Error(`MUXUI_CATALOG_SOURCE_INVALID: ${field} must be repository-relative`);
  }
}

function validateSourceManifest(manifest) {
  if (
    manifest === null
    || typeof manifest !== 'object'
    || Array.isArray(manifest)
    || manifest.schema !== SOURCE_MANIFEST_SCHEMA
    || !Array.isArray(manifest.records)
    || manifest.records.length === 0
    || Object.keys(manifest).some((key) => ![
      'schema',
      'commandRegistryPath',
      'derivedApiSources',
      'pageBudgetProfilePath',
      'patternCategoriesPath',
      'platformSafetyContractPath',
      'queryApiVersion',
      'records',
      'supportedQueryApiVersions',
    ].includes(key))
    || typeof manifest.commandRegistryPath !== 'string'
    || typeof manifest.pageBudgetProfilePath !== 'string'
    || typeof manifest.patternCategoriesPath !== 'string'
    || typeof manifest.platformSafetyContractPath !== 'string'
    || !QUERY_API_VERSIONS.includes(manifest.queryApiVersion)
    || !Array.isArray(manifest.supportedQueryApiVersions)
    || manifest.supportedQueryApiVersions.length === 0
    || manifest.supportedQueryApiVersions.some((version) => !QUERY_API_VERSIONS.includes(version))
    || new Set(manifest.supportedQueryApiVersions).size !== manifest.supportedQueryApiVersions.length
    || !manifest.supportedQueryApiVersions.includes(manifest.queryApiVersion)
  ) {
    throw new Error('MUXUI_CATALOG_SOURCE_INVALID: invalid catalog source manifest');
  }
  const paths = new Set();
  assertRelativePath(manifest.commandRegistryPath, 'commandRegistryPath');
  assertRelativePath(manifest.pageBudgetProfilePath, 'pageBudgetProfilePath');
  assertRelativePath(manifest.patternCategoriesPath, 'patternCategoriesPath');
  assertRelativePath(manifest.platformSafetyContractPath, 'platformSafetyContractPath');
  if (manifest.derivedApiSources !== undefined) {
    if (
      manifest.derivedApiSources === null
      || typeof manifest.derivedApiSources !== 'object'
      || Array.isArray(manifest.derivedApiSources)
    ) {
      throw new Error('MUXUI_CATALOG_SOURCE_INVALID: derivedApiSources must map binding ids to directories');
    }
    for (const [bindingId, directory] of Object.entries(manifest.derivedApiSources)) {
      assertRelativePath(directory, `derivedApiSources/${bindingId}`);
    }
  }
  for (const [index, entry] of manifest.records.entries()) {
    if (
      entry === null
      || typeof entry !== 'object'
      || Array.isArray(entry)
      || !['capability', 'component', 'example', 'guide', 'pattern', 'token-source'].includes(entry.family)
      || Object.keys(entry).some((key) => !['baselineOccurrencesPath', 'family', 'path'].includes(key))
    ) {
      throw new Error(`MUXUI_CATALOG_SOURCE_INVALID: invalid records/${index}`);
    }
    assertRelativePath(entry.path, `records/${index}/path`);
    if (entry.baselineOccurrencesPath !== undefined) {
      assertRelativePath(entry.baselineOccurrencesPath, `records/${index}/baselineOccurrencesPath`);
      if (entry.family !== 'token-source') {
        throw new Error(`MUXUI_CATALOG_SOURCE_INVALID: records/${index}/baselineOccurrencesPath requires token-source`);
      }
    }
    if (paths.has(entry.path)) {
      throw new Error(`MUXUI_CATALOG_SOURCE_INVALID: duplicate ${entry.path}`);
    }
    paths.add(entry.path);
  }
  return {
    schema: manifest.schema,
    commandRegistryPath: manifest.commandRegistryPath,
    ...(manifest.derivedApiSources === undefined ? {} : {
      derivedApiSources: Object.fromEntries(Object.entries(manifest.derivedApiSources)
        .sort(([left], [right]) => compareText(left, right))),
    }),
    pageBudgetProfilePath: manifest.pageBudgetProfilePath,
    patternCategoriesPath: manifest.patternCategoriesPath,
    platformSafetyContractPath: manifest.platformSafetyContractPath,
    queryApiVersion: manifest.queryApiVersion,
    records: [...manifest.records].sort((left, right) => compareText(left.path, right.path)),
    supportedQueryApiVersions: [...manifest.supportedQueryApiVersions],
  };
}

/**
 * Fails when two generation examples for the same binding share a preference,
 * because authored preference must choose one example deterministically.
 */
export function assertExamplePreferences(records) {
  const claimed = new Map();
  for (const record of records) {
    if (record.kind !== 'example' || !record.binding?.purposes.includes('generation')) continue;
    const key = `${record.binding.ref}\0${record.binding.preference}`;
    const other = claimed.get(key);
    if (other !== undefined) {
      throw new Error(
        `MUXUI_CATALOG_SOURCE_INVALID: ${other} and ${record.id} tie on generation preference ${record.binding.preference} for ${record.binding.ref}`,
      );
    }
    claimed.set(key, record.id);
  }
}

export function assertAcceptedQueryProfile({ manifest, pageBudgetProfile }) {
  validateFamily('token-section-page-budget-profile', pageBudgetProfile);
  if (
    pageBudgetProfile.queryApiVersion !== manifest.queryApiVersion
    || canonicalJson(manifest.supportedQueryApiVersions)
      !== canonicalJson(QUERY_API_VERSIONS)
  ) {
    throw new Error('MUXUI_CATALOG_SOURCE_INVALID: query profile differs from the canonical API contract');
  }
  return pageBudgetProfile;
}

function tokenize(value) {
  return String(value).toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

function collectSearchFields(record, relations) {
  const fields = [
    ['id', record.id],
    ['name', record.name],
    ['summary', record.summary],
  ];
  for (const keyword of record.keywords ?? []) fields.push(['keyword', keyword]);
  for (const value of record.intent?.useWhen ?? []) fields.push(['intent.useWhen', value]);
  for (const value of record.intent?.avoidWhen ?? []) fields.push(['intent.avoidWhen', value]);
  if (record.kind === 'pattern') {
    fields.push(['category', record.category]);
    for (const { role, component } of record.participants) {
      fields.push(['participant.role', role], ['participant.component', component]);
    }
  }
  for (const relation of relations) {
    if (relation.source === record.id || relation.target === record.id) {
      fields.push(['relation', `${relation.type} ${relation.source} ${relation.target}`]);
    }
  }
  const terms = [];
  const claimed = new Set();
  for (const [field, value] of fields) {
    for (const term of tokenize(value)) {
      const key = `${field}\0${term}\0${value}`;
      if (!claimed.has(key)) {
        claimed.add(key);
        terms.push({ field, term, value });
      }
    }
  }
  return sortByKeys(terms, ['term', 'field', 'value']);
}

function recordPlatforms(record, variantOwners) {
  if (record.kind === 'component') {
    const platforms = Object.entries(record.bindings)
      .filter(([, binding]) => binding.strategy !== 'unsupported')
      .map(([bindingId]) => bindingId);
    const nativeWeb = record.bindings['native.react-native']
      ?.runtimeProfiles?.['native.react-native-web'];
    if (nativeWeb && nativeWeb.strategy !== 'unsupported') {
      platforms.push('native.react-native-web');
    }
    return platforms.sort(compareText);
  }
  if (record.kind === 'example') {
    // A variant example has no binding; its platforms are its pattern's.
    if (record.binding === undefined) return [...variantOwners.get(record.id).platforms].sort(compareText);
    return [record.binding.ref.split('#')[1], ...(record.binding.runtimeProfiles ?? [])]
      .sort(compareText);
  }
  if (record.kind === 'guide' || record.kind === 'pattern') return [...record.platforms].sort(compareText);
  return [];
}

function bindingProfiles(bindingId, binding) {
  if (bindingId !== 'native.react-native') return [bindingId];
  return Object.values(binding.runtimeProfiles ?? {})
    .filter(({ strategy }) => strategy !== 'unsupported')
    .map(({ validationProfile }) => validationProfile)
    .sort(compareText);
}

/**
 * The derived API documents for a component: for each binding
 * the manifest's `derivedApiSources` names, the `<slug>.json` in that
 * directory, when it exists. A missing file means the binding authors its api.
 */
async function readDerivedApis(repositoryRoot, manifest, record) {
  const slug = record.id.slice('muxui:component:'.length);
  const found = [];
  for (const [bindingId, directory] of Object.entries(manifest.derivedApiSources ?? {})) {
    const path = posix.join(directory, `${slug}.json`);
    let bytes;
    try {
      bytes = await readFile(resolve(repositoryRoot, path), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    found.push({ bindingId, path, bytes, document: validateDerivedApi(parseJsonStrict(bytes)) });
  }
  return found;
}

/**
 * Compiles the catalog under `repositoryRoot`. The record inventory is the file at
 * `sourceManifestPath`, or, when the caller has already derived it, the parsed
 * `sourceManifest` (see `synchronizedSourceManifest`). `catalogVersion` overrides the
 * package manifest's version, which release preparation uses to compile the rc it packs.
 */
export async function compileCatalog({
  repositoryRoot,
  sourceManifestPath = 'packages/catalog/catalog-sources.json',
  sourceManifest,
  catalogVersion: versionOverride,
} = {}) {
  if (!repositoryRoot) {
    throw new Error('MUXUI_CATALOG_SOURCE_INVALID: repositoryRoot is required');
  }
  const packageManifest = parseJsonStrict(await readFile(
    resolve(repositoryRoot, 'packages/catalog/package.json'),
    'utf8',
  ));
  const catalogVersion = versionOverride ?? packageManifest.version;
  const manifest = validateSourceManifest(sourceManifest ?? parseJsonStrict(
    await readFile(resolve(repositoryRoot, sourceManifestPath), 'utf8'),
  ));
  const commandRegistryBytes = await readFile(
    resolve(repositoryRoot, manifest.commandRegistryPath),
    'utf8',
  );
  const commandRegistry = parseJsonStrict(commandRegistryBytes);
  const queryVersionOption = commandRegistry.selectors?.find(
    ({ requestKey }) => requestKey === 'queryApiVersion',
  );
  if (
    !queryVersionOption
    || canonicalJson(queryVersionOption.choices) !== canonicalJson(QUERY_API_VERSIONS)
  ) {
    throw new Error('MUXUI_CATALOG_SOURCE_INVALID: query-version CLI choices must project schema grammar');
  }
  const pageBudgetProfileBytes = await readFile(
    resolve(repositoryRoot, manifest.pageBudgetProfilePath),
    'utf8',
  );
  const pageBudgetProfile = parseJsonStrict(pageBudgetProfileBytes);
  assertAcceptedQueryProfile({ manifest, pageBudgetProfile });
  const patternCategoriesBytes = await readFile(
    resolve(repositoryRoot, manifest.patternCategoriesPath),
    'utf8',
  );
  const patternCategories = validatePatternCategories(parseJsonStrict(patternCategoriesBytes));
  const platformSafetyContractBytes = await readFile(
    resolve(repositoryRoot, manifest.platformSafetyContractPath),
    'utf8',
  );
  const platformSafetyContract = parseJsonStrict(platformSafetyContractBytes);
  const loaded = [];
  // A component or pattern under catalog/ lives in the directory its id's slug
  // names, and no slug belongs to both a component and a pattern. Test fixtures
  // outside catalog/ may sit anywhere.
  const slugOwners = new Map();

  for (const entry of manifest.records) {
    const recordBytes = await readFile(resolve(repositoryRoot, entry.path), 'utf8');
    const record = parseJsonStrict(recordBytes);
    validateFamily(entry.family, record);
    if ((entry.family === 'component' || entry.family === 'pattern') && entry.path.startsWith('catalog/')) {
      const slug = record.id.split(':')[2];
      if (posix.basename(posix.dirname(entry.path)) !== slug) {
        throw new CatalogSourceError('artifact-path-drift', entry.path, `${entry.path} must be in a directory named ${slug}`);
      }
      const owner = slugOwners.get(slug);
      if (owner !== undefined) {
        throw new CatalogSourceError('slug-collision', entry.path, `${slug} is claimed by both ${owner} and ${record.id}`);
      }
      slugOwners.set(slug, record.id);
    }
    let sourceBytes;
    let baselineOccurrencesBytes;
    // Guide and example records name their content file in `source`; the
    // manifest lists only the record, and the content is read from there.
    if (record.source !== undefined) {
      assertRelativePath(record.source, `${entry.path}/source`);
      sourceBytes = await readFile(resolve(repositoryRoot, record.source), 'utf8');
    }
    if (entry.baselineOccurrencesPath !== undefined) {
      baselineOccurrencesBytes = await readFile(
        resolve(repositoryRoot, entry.baselineOccurrencesPath),
        'utf8',
      );
    }
    if (record.kind === 'token') {
      const baselineOccurrences = baselineOccurrencesBytes === undefined
        ? undefined
        : parseJsonStrict(baselineOccurrencesBytes);
      validateSourceCrosswalk(record, { baselineOccurrences });
    }
    const derivedApis = record.kind === 'component'
      ? await readDerivedApis(repositoryRoot, manifest, record)
      : [];
    // The bundle carries the merged record; content revisions fold the authored one.
    const merged = record.kind === 'component'
      ? mergeDerivedApis(record, Object.fromEntries(derivedApis.map(({ bindingId, document }) => [bindingId, document])))
      : record;
    if (derivedApis.length > 0) validateFamily(entry.family, merged);
    loaded.push({
      entry,
      record: merged,
      authored: record,
      recordBytes,
      sourceBytes,
      baselineOccurrencesBytes,
      derivedApis,
    });
  }

  const records = loaded.map(({ record }) => record);
  const { edges } = validateCatalogRecords(records, { patternCategories });
  assertExamplePreferences(records);
  const relations = sortByKeys(edges, ['type', 'source', 'target']);
  const examples = records.filter(({ kind }) => kind === 'example');
  const tokens = records.filter(({ kind }) => kind === 'token');
  const exampleSources = Object.fromEntries(
    loaded
      .filter(({ record }) => record.kind === 'example')
      .map(({ record, sourceBytes }) => [record.id, sourceBytes]),
  );
  const patterns = records.filter(({ kind }) => kind === 'pattern');
  // The graph check guarantees every binding-less example is one pattern's variant.
  const variantOwners = new Map(patterns.flatMap((pattern) => (
    pattern.variants.map(({ example }) => [example, pattern])
  )));
  for (const id of variantOwners.keys()) {
    const record = examples.find((example) => example.id === id);
    // The bundle carries variant source text in canonical JSON, which folds CR newlines.
    if (exampleSources[id].includes('\r')) {
      throw new CatalogSourceError('source-newline', record.source, `${record.source} must use LF newlines`);
    }
  }
  const variantSources = (pattern) => pattern.variants.map(({ example }) => ({
    source: examples.find(({ id }) => id === example).source,
    text: exampleSources[example],
  }));
  const importIssues = patterns.flatMap((pattern) => patternImportIssues({
    pattern,
    components: records.filter(({ kind }) => kind === 'component'),
    variants: variantSources(pattern),
  }));
  // Content rules (E-BL1-10): variant sources, then the assets beside each pattern record.
  const knownPaths = new Set([
    ...manifest.records.map(({ path }) => path),
    ...examples.map(({ source }) => source),
  ]);
  const contentIssues = (await Promise.all(loaded.filter(({ record }) => record.kind === 'pattern').map(async ({ entry, record }) => {
    const directory = posix.dirname(entry.path);
    const { issues, licensed } = await auditPatternAssets({ repositoryRoot, pattern: record, directory, known: knownPaths });
    return [...patternContentIssues({ pattern: record, variants: variantSources(record), directory, licensed }), ...issues];
  }))).flat();
  if (importIssues.length + contentIssues.length > 0) {
    throw new SchemaValidationError('MUXUI_RELATION_INVALID', [...importIssues, ...contentIssues]);
  }

  const artifacts = loaded.map(({ entry, record, authored, sourceBytes, derivedApis }) => {
    const revision = contentRevision(entry.family, authored, { sourceBytes });
    const tokenRequirementSets = record.kind === 'component'
      ? Object.fromEntries(Object.entries(record.bindings)
        .filter(([, binding]) => binding.strategy !== 'unsupported')
        .flatMap(([bindingId, binding]) => {
          const source = tokens.find(({ id }) => id === binding.tokenRecipe.source);
          if (!source) throw new Error(`MUXUI_RELATION_INVALID: missing ${binding.tokenRecipe.source}`);
          return bindingProfiles(bindingId, binding).map((profile) => {
            const requirementSet = compileTokenRequirementSet({
              source,
              recipe: binding.tokenRecipe,
              bindingId,
              profile,
            });
            return [`${bindingId}:${profile}`, requirementSet];
          });
        }).sort(([left], [right]) => compareText(left, right)))
      : {};
    const platformSafetyRequirementSets = record.kind === 'component'
      ? Object.fromEntries(Object.entries(record.bindings)
        .flatMap(([bindingId, binding]) => Object.entries(compilePlatformSafetyRequirementSets({
          contract: platformSafetyContract,
          bindingId,
          binding,
          owner: record.id,
        })).map(([profile, requirementSet]) => [
          `${bindingId}:${profile}`,
          requirementSet,
        ]))
        .sort(([left], [right]) => compareText(left, right)))
      : {};
    const bindingSpecRevisions = record.kind === 'component'
      ? Object.fromEntries(
        Object.entries(record.bindings)
          .map(([bindingId]) => [bindingId, bindingSpecRevision({
            component: record,
            bindingId,
            examples: examples.filter((example) => example.binding?.ref.startsWith(`${record.id}#`)),
            exampleSources: Object.fromEntries(
              examples
                .filter((example) => example.binding?.ref.startsWith(`${record.id}#`))
                .map((example) => [example.id, exampleSources[example.id]]),
            ),
            tokenSources: tokens,
            tokenRequirementSets: Object.entries(tokenRequirementSets)
              .filter(([key]) => key.startsWith(`${bindingId}:`))
              .map(([, value]) => value),
            platformSafetyRequirementSets: Object.entries(platformSafetyRequirementSets)
              .filter(([key]) => key.startsWith(`${bindingId}:`))
              .map(([, value]) => value),
          })]),
      )
      : {};
    const bindingContentRevisions = record.kind === 'component'
      ? Object.fromEntries(
        Object.entries(authored.bindings)
          .map(([bindingId, binding]) => [bindingId, bindingContentRevision(binding)]),
      )
      : {};
    return {
      id: record.id,
      kind: record.kind,
      name: record.name,
      summary: record.summary,
      lifecycle: record.lifecycle,
      platforms: recordPlatforms(record, variantOwners),
      contentRevision: revision,
      bindingContentRevisions,
      bindingSpecRevisions,
      tokenRequirementSets,
      platformSafetyRequirementSets,
      ...(record.kind === 'token' ? {
        sourceCrosswalkDigest: record.sourceCrosswalk === undefined
          ? null
          : canonicalDigest(record.sourceCrosswalk),
      } : {}),
      ...(record.kind === 'pattern' ? {
        group: patternGroup(patternCategories, record.category),
        patternRevision: patternRevision({ pattern: record, examples, exampleSources }),
      } : {}),
      // Variant examples carry their exact source so `get` can return it.
      ...(variantOwners.has(record.id) ? { sourceText: sourceBytes } : {}),
      source: {
        record: entry.path,
        ...(record.source === undefined ? {} : {
          content: record.source,
          contentDigest: sha256Digest(sourceBytes),
        }),
        ...(derivedApis.length === 0 ? {} : {
          derivedApis: Object.fromEntries(derivedApis.map(({ bindingId, path, bytes }) => [
            bindingId,
            { path, digest: sha256Digest(bytes) },
          ])),
        }),
      },
      record,
    };
  }).sort((left, right) => compareText(left.id, right.id));

  const sourceRevision = canonicalDigest({
    manifest,
    commandRegistryDigest: sha256Digest(commandRegistryBytes),
    pageBudgetProfileDigest: sha256Digest(pageBudgetProfileBytes),
    patternCategoriesDigest: sha256Digest(patternCategoriesBytes),
    platformSafetyContractDigest: canonicalDigest(platformSafetyContract),
    inputs: loaded.map(({ entry, record, recordBytes, sourceBytes, baselineOccurrencesBytes, derivedApis }) => ({
      path: entry.path,
      digest: sha256Digest(recordBytes),
      ...(record.source === undefined ? {} : {
        sourcePath: record.source,
        sourceDigest: sha256Digest(sourceBytes),
      }),
      ...(entry.baselineOccurrencesPath === undefined ? {} : {
        baselineOccurrencesPath: entry.baselineOccurrencesPath,
        baselineOccurrencesDigest: sha256Digest(baselineOccurrencesBytes),
      }),
      ...(derivedApis.length === 0 ? {} : {
        derivedApis: derivedApis.map(({ bindingId, path, bytes }) => ({
          binding: bindingId,
          path,
          digest: sha256Digest(bytes),
        })),
      }),
    })),
  });
  const searchIndex = artifacts.map(({ id, record }) => ({
    id,
    terms: collectSearchFields(record, relations),
  }));
  const preimage = {
    formatVersion: '1.0.0',
    apiVersion: manifest.queryApiVersion,
    supportedQueryApiVersions: manifest.supportedQueryApiVersions,
    schemaVersion: SCHEMA_VERSION,
    catalogVersion,
    sourceRevision,
    commandRegistry,
    pageBudgetProfile,
    // An ordered list: canonical JSON sorts object keys, which would lose the declared group order.
    patternCategories: patternCategoryGroups(patternCategories),
    platformSafetyContract,
    platformSafetyContractDigest: canonicalDigest(platformSafetyContract),
    artifacts,
    relations,
    searchIndex,
  };
  const catalogDigest = canonicalDigest(preimage);
  const bundle = { ...preimage, catalogDigest };
  return { bundle, bytes: canonicalJson(bundle) };
}
