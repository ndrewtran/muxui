import { readFile } from 'node:fs/promises';
import { dirname, posix, resolve } from 'node:path';
import {
  SchemaValidationError,
  authoredApiIssues,
  authoringMetadata,
  bindingContentRevision,
  bindingContentRevisionPreimage,
  bindingSpecRevision,
  bindingSpecRevisionPreimage,
  canonicalDigest,
  canonicalJson,
  classifySchemaChange,
  contentRevision,
  contentRevisionPreimage,
  mergeDerivedApis,
  parseJsonStrict,
  patternRevision,
  patternRevisionPreimage,
  resolveAuthoringField,
  validateFamily,
} from '@muxui/schema';
import {
  discoverWorkspacePackages,
} from '../../../tooling/audits/repository-policy/src/workspace-packages.mjs';
import { CatalogSourceError, compileCatalog } from '@muxui/catalog/compiler';
import { scanPatternContent } from '@muxui/catalog/pattern-content';
import { CANONICAL_IMPORT_FORM, scanReactImports } from '@muxui/catalog/pattern-imports';

const SOURCE_MANIFEST_SCHEMA = 'muxui-catalog-source-manifest-v1';
const EFFECT_ORDER = Object.freeze({ editorial: 0, compatible: 1, incompatible: 2 });
const DERIVED_COMPONENT_FIELDS = new Set(['schemaVersion', 'id', 'kind']);
// `variants` come from the scaffold's variant list; a variant's `source` is its
// path, and it never carries a `binding` (the pattern owns it).
const DERIVED_PATTERN_FIELDS = new Set(['schemaVersion', 'id', 'kind', 'variants']);
const DERIVED_EXAMPLE_FIELDS = new Set(['schemaVersion', 'id', 'kind', 'source', 'binding']);

export class AuthoringPolicyError extends Error {
  constructor(ruleId, message, details = {}) {
    super(`${ruleId}: ${message}`);
    this.name = 'AuthoringPolicyError';
    this.code = 'MUXUI_SCHEMA_INVALID';
    this.ruleId = ruleId;
    this.details = details;
  }
}
function compareText(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assertRelativePath(path, field) {
  if (
    typeof path !== 'string'
    || path.length === 0
    || path.startsWith('/')
    || path.split('/').includes('..')
    || path.includes('\\')
  ) {
    throw new AuthoringPolicyError(
      'authoring.path.relative',
      `${field} must be repository-relative`,
      { field },
    );
  }
  return path;
}

function assertExactKeys(value, allowed, ruleId) {
  if (!isObject(value)) {
    throw new AuthoringPolicyError(ruleId, 'input must be an object');
  }
  const unknown = Object.keys(value).filter((key) => !allowed.has(key)).sort(compareText);
  if (unknown.length > 0) {
    throw new AuthoringPolicyError(ruleId, 'input contains unknown fields', { fields: unknown });
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const item of Object.values(value)) deepFreeze(item);
  }
  return value;
}

function assertSlug(slug, field) {
  if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) {
    throw new AuthoringPolicyError(
      'authoring.scaffold.slug',
      `${field} must use the canonical lower-kebab convention`,
      { field },
    );
  }
}

export function scaffoldComponent({ slug, recordPath, decisions, authoring = {} } = {}) {
  assertSlug(slug, 'slug');
  assertRelativePath(recordPath, 'recordPath');
  if (!recordPath.endsWith('.json')) {
    throw new AuthoringPolicyError(
      'authoring.scaffold.record-path',
      'recordPath must identify a canonical JSON source',
      { field: 'recordPath' },
    );
  }
  assertExactKeys(decisions, new Set(
    authoringMetadata('component', authoring)
      .filter(({ schema, schemaPointer }) => (
        schema === 'component.schema.json'
        && schemaPointer.startsWith('#/properties/')
        && schemaPointer.split('/').length === 3
      ))
      .map(({ field }) => field)
      .filter((field) => !DERIVED_COMPONENT_FIELDS.has(field)),
  ), 'authoring.scaffold.decisions');
  for (const field of ['name', 'summary', 'lifecycle', 'intent', 'anatomy', 'states', 'accessibility', 'bindings']) {
    if (!Object.hasOwn(decisions, field)) {
      throw new AuthoringPolicyError(
        'authoring.scaffold.decision-required',
        `the caller must supply ${field}`,
        { field },
      );
    }
  }
  const record = {
    schemaVersion: '1.0.0',
    id: `muxui:component:${slug}`,
    kind: 'component',
    ...structuredClone(decisions),
  };
  validateFamily('component', record, authoring);
  const bytes = `${canonicalJson(record)}\n`;
  return deepFreeze({
    mode: 'preview-only',
    family: 'component',
    recordPath,
    record,
    writeSet: [{ path: recordPath, bytes }],
  });
}

/** Top-level decision fields of a family schema: which are allowed and which are required. */
function decisionFields(family, authoring, derived) {
  const fields = authoringMetadata(family, authoring).filter(({ schema, schemaPointer }) => (
    schema === `${family}.schema.json`
    && schemaPointer.startsWith('#/properties/')
    && schemaPointer.split('/').length === 3
  )).filter(({ field }) => !derived.has(field));
  return {
    allowed: new Set(fields.map(({ field }) => field)),
    required: fields.filter(({ completion }) => completion.required).map(({ field }) => field),
  };
}

function assertDecisions(value, { required }) {
  for (const field of required) {
    if (!Object.hasOwn(value, field)) {
      throw new AuthoringPolicyError(
        'authoring.scaffold.decision-required',
        `the caller must supply ${field}`,
        { field },
      );
    }
  }
  return value;
}

/** Variant sources are bundled as exact bytes, then import- and content-checked as the compiler does. */
function assertVariantSource(slug, sourceText) {
  const fail = (ruleId, message, details = {}) => {
    throw new AuthoringPolicyError(ruleId, `variant ${slug} ${message}`, { variant: slug, ...details });
  };
  if (typeof sourceText !== 'string' || sourceText.trim().length === 0) {
    fail('authoring.scaffold.source-required', 'needs its source text');
  }
  if (sourceText.includes('\r')) {
    fail('authoring.scaffold.source-newline', 'source must use LF newlines');
  }
  const [violation] = scanReactImports(sourceText).violations;
  if (violation) {
    fail(
      'authoring.scaffold.source-import',
      `source line ${violation.line} ${violation.message}; canonical import form: ${CANONICAL_IMPORT_FORM}`,
      { line: violation.line, canonicalImportForm: CANONICAL_IMPORT_FORM },
    );
  }
  // The compiler's remote-reference and colour rules, with its rule IDs. Local references
  // resolve against the pattern's licensed assets, which a scaffold has none of yet, so
  // only the compile checks them.
  const [content] = scanPatternContent(sourceText);
  if (content) {
    fail(
      'authoring.scaffold.source-content',
      `source line ${content.line} ${content.message} (${content.ruleId})`,
      { line: content.line, contentRuleId: content.ruleId },
    );
  }
}

/**
 * Previews a pattern and its variant examples as canonical inputs under
 * `catalog/patterns/<slug>/`. The caller supplies every decision: the pattern
 * `decisions` (all pattern fields except `variants`) and, per variant, a
 * `slug`, its `sourceText`, and the example fields (name, summary, lifecycle,
 * complexity, prerequisites). The write set holds only records and sources;
 * `manifestEntries` previews the `catalog-sources.json` entries that
 * `pnpm generate` adds once those files are written, so the list is never
 * edited by hand. Nothing is written, and consumer files are never produced.
 *
 * The scaffold checks schema shape, import form, and the content rules that need
 * no repository files (remote references and literal colours, reported with the
 * compiler's rule IDs). It does not check that imported components are declared
 * participants, that participants exist, that the category is declared in
 * `catalog/patterns/categories.json`, that an id is free, or that a local
 * reference names a licensed asset; the catalog and the pattern directory are
 * not consulted. Those fail at compile, and `diagnoseCompileFailure` maps them
 * to source-linked diagnostics.
 */
export function scaffoldPattern({ slug, decisions, variants, authoring = {} } = {}) {
  assertSlug(slug, 'slug');
  const patternFields = decisionFields('pattern', authoring, DERIVED_PATTERN_FIELDS);
  assertExactKeys(decisions, patternFields.allowed, 'authoring.scaffold.decisions');
  assertDecisions(decisions, patternFields);
  if (!Array.isArray(variants) || variants.length === 0) {
    throw new AuthoringPolicyError(
      'authoring.scaffold.variants-required',
      'a pattern needs at least one variant',
      { field: 'variants' },
    );
  }
  const exampleFields = decisionFields('example', authoring, DERIVED_EXAMPLE_FIELDS);
  const directory = `catalog/patterns/${slug}`;
  const examples = [];
  for (const [index, variant] of variants.entries()) {
    if (isObject(variant) && Object.hasOwn(variant, 'binding')) {
      throw new AuthoringPolicyError(
        'authoring.scaffold.variant-binding',
        'a variant example is owned by its pattern and cannot declare a component binding',
        { field: `variants/${index}/binding` },
      );
    }
    assertExactKeys(
      variant,
      new Set(['slug', 'sourceText', ...exampleFields.allowed]),
      'authoring.scaffold.variants',
    );
    assertSlug(variant.slug, `variants/${index}/slug`);
    if (examples.some(({ slug: seen }) => seen === variant.slug)) {
      throw new AuthoringPolicyError(
        'authoring.scaffold.variant-duplicate',
        `variant ${variant.slug} is declared more than once`,
        { field: `variants/${index}/slug` },
      );
    }
    assertDecisions(variant, exampleFields);
    assertVariantSource(variant.slug, variant.sourceText);
    const { slug: variantSlug, sourceText, ...exampleDecisions } = variant;
    const base = `${directory}/examples/react/${variantSlug}`;
    const record = {
      schemaVersion: '1.0.0',
      id: `muxui:example:${slug}-${variantSlug}`,
      kind: 'example',
      ...structuredClone(exampleDecisions),
      source: `${base}.tsx`,
    };
    validateFamily('example', record, authoring);
    examples.push({ slug: variantSlug, recordPath: `${base}.example.json`, record, sourceText });
  }
  const recordPath = `${directory}/artifact.json`;
  const record = {
    schemaVersion: '1.0.0',
    id: `muxui:pattern:${slug}`,
    kind: 'pattern',
    ...structuredClone(decisions),
    variants: examples.map((example) => ({ example: example.record.id })),
  };
  validateFamily('pattern', record, authoring);
  const writeSet = [
    { path: recordPath, bytes: `${canonicalJson(record)}\n` },
    ...examples.flatMap((example) => [
      { path: example.recordPath, bytes: `${canonicalJson(example.record)}\n` },
      { path: example.record.source, bytes: example.sourceText },
    ]),
  ].sort((left, right) => compareText(left.path, right.path));
  return deepFreeze({
    mode: 'preview-only',
    family: 'pattern',
    recordPath,
    record,
    examples: examples.map(({ recordPath: path, record: example }) => ({
      recordPath: path,
      record: example,
    })),
    manifestEntries: [
      { family: 'pattern', path: recordPath },
      ...examples
        .map(({ recordPath: path }) => ({ family: 'example', path }))
        .sort((left, right) => compareText(left.path, right.path)),
    ],
    writeSet,
  });
}

async function readJson(repositoryRoot, path) {
  return parseJsonStrict(await readFile(resolve(repositoryRoot, path), 'utf8'));
}

function validateManifest(manifest) {
  if (
    !isObject(manifest)
    || manifest.schema !== SOURCE_MANIFEST_SCHEMA
    || typeof manifest.commandRegistryPath !== 'string'
    || typeof manifest.pageBudgetProfilePath !== 'string'
    || typeof manifest.patternCategoriesPath !== 'string'
    || typeof manifest.platformSafetyContractPath !== 'string'
    || typeof manifest.queryApiVersion !== 'string'
    || !Array.isArray(manifest.supportedQueryApiVersions)
    || !Array.isArray(manifest.records)
  ) {
    throw new AuthoringPolicyError(
      'authoring.source.manifest',
      'the declared catalog source manifest is invalid',
    );
  }
  assertRelativePath(manifest.commandRegistryPath, 'commandRegistryPath');
  assertRelativePath(manifest.pageBudgetProfilePath, 'pageBudgetProfilePath');
  assertRelativePath(manifest.patternCategoriesPath, 'patternCategoriesPath');
  assertRelativePath(manifest.platformSafetyContractPath, 'platformSafetyContractPath');
  for (const [index, entry] of manifest.records.entries()) {
    if (!isObject(entry) || typeof entry.family !== 'string') {
      throw new AuthoringPolicyError(
        'authoring.source.manifest-entry',
        'a catalog source entry is invalid',
        { index },
      );
    }
    assertRelativePath(entry.path, `records/${index}/path`);
  }
}

/**
 * `compile` (default `compileCatalog`) lets a caller share one compile of
 * sources it knows are unchanged; its result is still checked against the
 * declared bundle.
 */
export async function loadRepositoryAuthoringContext({
  repositoryRoot,
  expectedSourceRevision,
  sourceManifestPath = 'packages/catalog/catalog-sources.json',
  catalogBundlePath = 'packages/catalog/generated/catalog.json',
  repositoryPolicyPath = 'tooling/audits/repository-policy/repository-policy.json',
  typeProjectionPath = 'packages/schema/schemas/type-projection.json',
  compile = compileCatalog,
} = {}) {
  if (!repositoryRoot) {
    throw new AuthoringPolicyError(
      'authoring.context.repository-root',
      'repositoryRoot is required',
    );
  }
  for (const [field, path] of Object.entries({
    sourceManifestPath,
    catalogBundlePath,
    repositoryPolicyPath,
    typeProjectionPath,
  })) assertRelativePath(path, field);
  const [sourceManifest, catalogBundle, repositoryPolicy, typeProjection, workspacePackages] =
    await Promise.all([
      readJson(repositoryRoot, sourceManifestPath),
      readJson(repositoryRoot, catalogBundlePath),
      readJson(repositoryRoot, repositoryPolicyPath),
      readJson(repositoryRoot, typeProjectionPath),
      discoverWorkspacePackages(repositoryRoot),
    ]);
  validateManifest(sourceManifest);
  const compiled = await compile({ repositoryRoot, sourceManifestPath });
  if (
    compiled.bundle.sourceRevision !== catalogBundle.sourceRevision
    || compiled.bundle.catalogDigest !== catalogBundle.catalogDigest
    || compiled.bytes !== canonicalJson(catalogBundle)
  ) {
    throw new AuthoringPolicyError(
      'authoring.source.bundle-drift',
      'the live manifest and canonical inputs do not compile to the declared catalog bundle',
      {
        compiledSourceRevision: compiled.bundle.sourceRevision,
        declaredSourceRevision: catalogBundle.sourceRevision ?? null,
        compiledCatalogDigest: compiled.bundle.catalogDigest,
        declaredCatalogDigest: catalogBundle.catalogDigest ?? null,
      },
    );
  }
  if (
    typeof expectedSourceRevision !== 'string'
    || expectedSourceRevision !== catalogBundle.sourceRevision
  ) {
    throw new AuthoringPolicyError(
      'authoring.source.revision-stale',
      'the requested source revision does not match the declared compiled catalog',
      {
        expectedSourceRevision: expectedSourceRevision ?? null,
        actualSourceRevision: catalogBundle.sourceRevision ?? null,
      },
    );
  }
  return deepFreeze({
    sourceRevision: catalogBundle.sourceRevision,
    sourceManifestPath,
    catalogBundlePath,
    repositoryPolicyPath,
    typeProjectionPath,
    sourceManifest,
    catalogBundle,
    repositoryPolicy,
    typeProjection,
    workspacePackages,
  });
}

function sourceEntry(context, recordPath, family) {
  return context.sourceManifest.records.find((entry) => (
    entry.path === recordPath && entry.family === family
  ));
}

function sourceDiagnostic(ruleId, message, {
  record,
  recordPath,
  path = '$',
  owner = null,
  code = 'MUXUI_SCHEMA_INVALID',
  link = {},
  command = 'pnpm --filter @muxui/schema check',
  extra = {},
}) {
  return {
    code,
    ruleId,
    message,
    retryable: false,
    details: {
      artifactId: typeof record?.id === 'string' ? record.id : null,
      source: { record: recordPath, path, ...link },
      owner,
      ...extra,
    },
    nextCommand: { command, effect: 'read-only', requiresConfirmation: false },
  };
}

/** The earliest editable owner of a field; families without authoring metadata fall back to their contract. */
function fieldOwner(family, path, authoring) {
  try {
    const field = resolveAuthoringField(family, path, authoring);
    return { name: field.owner, schema: field.schema, schemaPointer: field.schemaPointer };
  } catch {
    return { name: `${family}-contract`, schema: `${family}.schema.json`, schemaPointer: '#' };
  }
}

/**
 * The schema leaves an implemented binding's `api` optional because a derived
 * block may supply it. The compiled catalog records which
 * bindings of this source took one, and the compiler's own authored-api
 * restrictions apply against that set.
 */
function derivedApiIssues(context, record, recordPath) {
  const derived = context.catalogBundle.artifacts
    .find(({ source }) => source?.record === recordPath)?.source.derivedApis ?? {};
  return authoredApiIssues(record, Object.keys(derived));
}

export function diagnoseCanonicalSource({
  context,
  family,
  record,
  recordPath,
  authoring = {},
} = {}) {
  assertRelativePath(recordPath, 'recordPath');
  if (!sourceEntry(context, recordPath, family)) {
    return deepFreeze({
      valid: false,
      diagnostics: [sourceDiagnostic(
        'authoring.source.declared-owner',
        'The source is not declared by the exact catalog source manifest.',
        { record, recordPath },
      )],
    });
  }
  try {
    validateFamily(family, record, authoring);
    if (family === 'component') {
      const issues = derivedApiIssues(context, record, recordPath);
      if (issues.length > 0) throw new SchemaValidationError('MUXUI_SCHEMA_INVALID', issues);
    }
    return deepFreeze({ valid: true, diagnostics: [] });
  } catch (error) {
    if (!(error instanceof SchemaValidationError)) throw error;
    const diagnostics = error.issues.map(({ path, message }) => sourceDiagnostic(
      'authoring.source.schema-invalid',
      `The canonical source is invalid: ${message}`,
      { record, recordPath, path, owner: fieldOwner(family, path, authoring) },
    ));
    return deepFreeze({ valid: false, diagnostics });
  }
}

/**
 * Maps a failed catalog compile to source-linked diagnostics. `records` are
 * the parsed manifest entries, `{ family, path, record }` in manifest order.
 * Graph and import issues name their record by `artifactId`. The compiler's
 * per-file schema errors name nobody, so each is attributed to the first entry
 * that fails with the same issue, which is the entry the compile stopped at.
 * A duplicated id is the exception: the validator stops at the later
 * declaration, so that record is the one named, and the diagnostic also
 * references the earlier one in `details.duplicateOf`. Import issues also link
 * the variant source file and line, and quote the canonical import form. A
 * variant source with CRLF newlines links the variant's example record and
 * source file. Any other non-schema failure is rethrown.
 */
export function diagnoseCompileFailure({ error, records = [], authoring = {} } = {}) {
  const newline = error instanceof CatalogSourceError && error.reason === 'source-newline';
  if (!newline && !(error instanceof SchemaValidationError)) throw error;
  for (const [index, { path }] of records.entries()) {
    assertRelativePath(path, `records/${index}/path`);
  }
  if (newline) {
    const entry = records.find(({ family, record }) => family === 'example' && record.source === error.path);
    return deepFreeze({
      valid: false,
      diagnostics: [sourceDiagnostic(
        'authoring.compile.source-newline',
        `${error.path} must use LF newlines: variant sources are bundled as exact bytes, so convert its CRLF line endings to LF`,
        {
          record: entry?.record ?? null,
          recordPath: entry?.path ?? null,
          path: '$/source',
          owner: entry ? fieldOwner('example', '$/source', authoring) : null,
          code: error.code,
          link: { file: error.path },
          command: 'pnpm --filter @muxui/catalog check',
        },
      )],
    });
  }
  const issuesOf = (entry) => {
    try {
      validateFamily(entry.family, entry.record, authoring);
      return [];
    } catch (failure) {
      if (!(failure instanceof SchemaValidationError)) throw failure;
      return failure.issues;
    }
  };
  const duplicate = error.code === 'MUXUI_ARTIFACT_ID_INVALID';
  const diagnostics = error.issues.map((issue) => {
    const declared = issue.artifactId === undefined
      ? []
      : records.filter(({ record }) => record.id === issue.artifactId);
    const [first, second] = declared;
    const entry = issue.artifactId === undefined
      ? records.find((candidate) => issuesOf(candidate).some(({ path, message }) => (
        path === issue.path && message === issue.message
      )))
      : duplicate ? second : first;
    const earlier = duplicate && entry ? first : undefined;
    // A content-rule issue (E-BL1-10) also links a source, but it is not an import issue.
    const content = issue.ruleId?.startsWith('content.') === true;
    const imported = issue.source !== undefined && !content;
    const ruleId = content
      ? 'authoring.compile.content-invalid'
      : imported
        ? 'authoring.compile.import-invalid'
        : error.code === 'MUXUI_SCHEMA_INVALID'
          ? 'authoring.compile.schema-invalid'
          : 'authoring.compile.graph-invalid';
    const message = imported
      ? `${issue.message}. Canonical import form: ${CANONICAL_IMPORT_FORM}`
      : content
        ? `${issue.message} (${issue.ruleId})`
        : `${error.code === 'MUXUI_SCHEMA_INVALID' ? 'The canonical source is invalid' : 'The catalog graph is invalid'}: ${issue.message}${earlier ? `; first declared in ${earlier.path}` : ''}`;
    return sourceDiagnostic(ruleId, message, {
      record: entry?.record ?? { id: issue.artifactId },
      recordPath: entry?.path ?? null,
      path: issue.path,
      owner: entry ? fieldOwner(entry.family, issue.path, authoring) : null,
      code: error.code,
      link: imported || content ? { file: issue.source, ...(issue.line === undefined ? {} : { line: issue.line }) } : {},
      command: 'pnpm --filter @muxui/catalog check',
      extra: {
        ...(imported ? { canonicalImportForm: CANONICAL_IMPORT_FORM } : {}),
        ...(earlier ? { duplicateOf: { artifactId: earlier.record.id, record: earlier.path } } : {}),
      },
    });
  });
  return deepFreeze({ valid: false, diagnostics });
}

function normalizedInputRows(value, path = '$', rows = []) {
  if (Array.isArray(value)) {
    if (value.length === 0) rows.push({ path, value: [] });
    else value.forEach((item, index) => normalizedInputRows(item, `${path}/${index}`, rows));
  } else if (isObject(value)) {
    const keys = Object.keys(value).sort(compareText);
    if (keys.length === 0) rows.push({ path, value: {} });
    for (const key of keys) {
      normalizedInputRows(value[key], `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`, rows);
    }
  } else {
    rows.push({ path, value });
  }
  return rows;
}

function revisionAxis(name, preimage) {
  const normalized = JSON.parse(canonicalJson(preimage));
  return {
    name,
    digest: canonicalDigest(preimage),
    normalizedInputs: normalizedInputRows(normalized),
  };
}

/** The inputs `patternRevision` folds: the pattern and each variant example with its exact source. */
function patternRevisionInput({ record, examples = [], exampleSources = {}, authoring = {} }) {
  for (const { example: id } of record.variants) {
    if (!examples.some((candidate) => candidate.id === id)) {
      throw new AuthoringPolicyError(
        'authoring.revision.variant-missing',
        `the revision context lacks the record of variant ${id}`,
        { id },
      );
    }
    if (typeof exampleSources[id] !== 'string') {
      throw new AuthoringPolicyError(
        'authoring.revision.variant-source-missing',
        `the revision context lacks the source text of variant ${id}`,
        { id },
      );
    }
  }
  return { pattern: record, examples, exampleSources, ...authoring };
}

/**
 * The digest preimages a record folds. A component's `derivedApis` (binding id
 * to derived API document) merge into the spec preimage only: content
 * revisions fold the authored record, as the catalog compiler does.
 */
export function explainRevisions({
  family,
  record,
  sourceBytes,
  bindingId,
  examples = [],
  exampleSources = {},
  tokenSources = [],
  tokenRequirementSets = {},
  platformSafetyRequirementSets = {},
  derivedApis = {},
  authoring = {},
} = {}) {
  const axes = [revisionAxis(
    'contentRevision',
    contentRevisionPreimage(family, record, { sourceBytes, ...authoring }),
  )];
  if (family === 'binding') {
    axes.push(revisionAxis(
      'bindingContentRevision',
      bindingContentRevisionPreimage(record, authoring),
    ));
  }
  if (family === 'component' && bindingId !== undefined) {
    const componentExamples = examples.filter((example) => example.binding?.ref?.startsWith(`${record.id}#`));
    axes.push(revisionAxis(
      'bindingContentRevision',
      bindingContentRevisionPreimage(record.bindings[bindingId], authoring),
    ));
    axes.push(revisionAxis('bindingSpecRevision', bindingSpecRevisionPreimage({
      component: mergeDerivedApis(record, derivedApis),
      bindingId,
      examples: componentExamples,
      exampleSources: Object.fromEntries(componentExamples.map((example) => [example.id, exampleSources[example.id]])),
      tokenSources,
      tokenRequirementSets: Array.isArray(tokenRequirementSets)
        ? tokenRequirementSets
        : Object.entries(tokenRequirementSets)
          .filter(([key]) => key.startsWith(`${bindingId}:`))
          .map(([, value]) => value),
      platformSafetyRequirementSets: Array.isArray(platformSafetyRequirementSets)
        ? platformSafetyRequirementSets
        : Object.entries(platformSafetyRequirementSets)
          .filter(([key]) => key.startsWith(`${bindingId}:`))
          .map(([, value]) => value),
      ...authoring,
    })));
  }
  if (family === 'pattern') {
    axes.push(revisionAxis(
      'patternRevision',
      patternRevisionPreimage(patternRevisionInput({ record, examples, exampleSources, authoring })),
    ));
  }
  return deepFreeze({ family, artifactId: record.id ?? null, bindingId: bindingId ?? null, axes });
}

function diffValues(before, after, path = '$', changes = []) {
  if (canonicalJson(before) === canonicalJson(after)) return changes;
  if (Array.isArray(before) && Array.isArray(after)) {
    const beforeKeys = before.map((value) => canonicalJson(value));
    const afterKeys = after.map((value) => canonicalJson(value));
    const lengths = Array.from(
      { length: before.length + 1 },
      () => Array(after.length + 1).fill(0),
    );
    for (let left = before.length - 1; left >= 0; left -= 1) {
      for (let right = after.length - 1; right >= 0; right -= 1) {
        lengths[left][right] = beforeKeys[left] === afterKeys[right]
          ? lengths[left + 1][right + 1] + 1
          : Math.max(lengths[left + 1][right], lengths[left][right + 1]);
      }
    }
    let left = 0;
    let right = 0;
    while (left < before.length || right < after.length) {
      if (
        left < before.length
        && right < after.length
        && beforeKeys[left] === afterKeys[right]
      ) {
        left += 1;
        right += 1;
      } else if (
        right < after.length
        && (left === before.length || lengths[left][right + 1] >= lengths[left + 1][right])
      ) {
        changes.push({ path: `${path}/${right}`, operation: 'add', after: after[right] });
        right += 1;
      } else {
        changes.push({ path: `${path}/${left}`, operation: 'remove', before: before[left] });
        left += 1;
      }
    }
    return changes;
  }
  if (isObject(before) && isObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort(compareText);
    for (const key of keys) {
      const nextPath = `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`;
      if (!Object.hasOwn(before, key)) {
        changes.push({ path: nextPath, operation: 'add', after: after[key] });
      } else if (!Object.hasOwn(after, key)) {
        changes.push({ path: nextPath, operation: 'remove', before: before[key] });
      } else {
        diffValues(before[key], after[key], nextPath, changes);
      }
    }
    return changes;
  }
  changes.push({ path, operation: 'replace', before, after });
  return changes;
}

function versionEffectFor(effect, changes) {
  if (changes.length === 0) return 'none';
  const changeType = effect === 'editorial'
    ? 'description-or-annotation'
    : effect === 'compatible'
      ? 'optional-stable-field'
      : changes.some(({ operation }) => operation === 'remove')
        ? 'field-removal'
        : 'required-field';
  return classifySchemaChange(changeType).versionEffect;
}

/** Content revisions fold the authored record; spec revisions fold it with derived APIs merged. */
function componentRevisionDelta(record, merged, context, authoring) {
  const content = contentRevision('component', record, authoring);
  const bindings = {};
  const componentExamples = (context.examples ?? []).filter((example) => example.binding?.ref?.startsWith(`${record.id}#`));
  for (const [bindingId, binding] of Object.entries(record.bindings)) {
    bindings[bindingId] = {
      content: bindingContentRevision(binding, authoring),
      ...(binding.strategy === 'unsupported' ? {} : {
        spec: bindingSpecRevision({
          component: merged,
          bindingId,
          examples: componentExamples,
          exampleSources: Object.fromEntries(componentExamples.map((example) => [example.id, context.exampleSources?.[example.id]])),
          tokenSources: context.tokenSources ?? [],
          tokenRequirementSets: Object.entries(context.tokenRequirementSets ?? {})
            .filter(([key]) => key.startsWith(`${bindingId}:`))
            .map(([, value]) => value),
          platformSafetyRequirementSets: Object.entries(
            context.platformSafetyRequirementSets ?? {},
          )
            .filter(([key]) => key.startsWith(`${bindingId}:`))
            .map(([, value]) => value),
          ...authoring,
        }),
      }),
    };
  }
  return { content, bindings };
}

/** A revision context may carry per-side overrides, so a source-byte edit can differ across the diff. */
function sideContext(revisionContext, side) {
  return { ...revisionContext, ...revisionContext[side] };
}

/** A component with one side's `derivedApis` (binding id to derived API document) merged in. */
function mergedRecord(family, record, revisionContext, side) {
  return family === 'component'
    ? mergeDerivedApis(record, sideContext(revisionContext, side).derivedApis ?? {})
    : record;
}

// A part's block (`partApis/<part>/…`) classifies like the root's, so each pattern takes an optional part segment.
const DERIVED_ENTRY = /^(\$\/bindings\/[^/]+\/api\/(?:partApis\/[^/]+\/)?(propDetails|eventDetails|types)\/[^/]+)(\/.*)?$/u;
const DERIVED_NAME = /^\$\/bindings\/([^/]+)\/api\/((?:partApis\/[^/]+\/)?)(props|events)\/\d+$/u;
// The whole of `partApis` (its first map), or one part's block.
const PART_APIS = /^\$\/bindings\/[^/]+\/api\/partApis(\/[^/]+)?$/u;
const PART_DEFAULTS = /^\$\/bindings\/[^/]+\/api\/partApis\/[^/]+\/defaults(?:\/.*)?$/u;
// Anywhere at or inside a host type's `typeArguments`, below the derived entry's own name.
const HOST_ARGUMENTS = /\/typeArguments(?:\/|$)/u;

/**
 * Whether a change path runs inside a tuple's elements or rest, in either record. A tuple is a fixed shape, not a list of
 * options: a union gains a member compatibly, but an element added, removed, retyped, or reordered changes which values the
 * tuple takes, and an element array's generic diff (one added item) reads as the compatible kind of change.
 */
function insideTuple(path, ...records) {
  const segments = pointerSegments(path);
  return records.some((record) => {
    let node = record;
    for (const segment of segments) {
      if (isObject(node) && node.kind === 'tuple' && (segment === 'elements' || segment === 'rest')) return true;
      node = node?.[segment];
    }
    return false;
  });
}

// In the derived grammar a `description` key is only ever documentation.
const withoutDescriptions = (value) => {
  if (Array.isArray(value)) return value.map(withoutDescriptions);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== 'description')
    .map(([key, child]) => [key, withoutDescriptions(child)]));
};

// An object type's member in the derived grammar: `{ name, type, required, readonly }`.
const isMember = (value) => isObject(value) && typeof value.name === 'string' && isObject(value.type);
// A required member, or an absent one (`name?: never`): either rejects input the type accepted before.
const narrowsInput = (value) => isMember(value) && (value.required === true || value.type.kind === 'never');
// A part block that owns a default, or a prop or event the caller must now pass, asks more of existing callers.
const obligates = (part) => isObject(part)
  && (Object.keys(part.defaults ?? {}).length > 0
    || [...Object.values(part.propDetails ?? {}), ...Object.values(part.eventDetails ?? {})].some((detail) => detail?.required === true));

/**
 * The refinements a derived block needs beyond its schema annotations: an
 * entry of propDetails, eventDetails, or types that differs only in descriptions is
 * editorial (the spec revision still moves with the block). Adding a required prop or
 * event, or a required or absent (`name?: never`) member to an object type inside one
 * (inline or a named type), is incompatible, and so is any change inside a host type's
 * `typeArguments`: adding, removing, replacing, or reordering an argument or a union member, and
 * so is any change inside a tuple's elements or rest (`insideTuple`).
 * A part's block (`partApis`) follows the same rules, and its additions are classified by
 * content, not by the schema's blanket compatible add: a default inside a part is
 * incompatible, as at the root, and so is adding a whole part, or the first `partApis` map,
 * whose parts carry a default or a required prop or event.
 */
function derivedEffect(change, effect, mergedBefore, mergedAfter) {
  if (PART_DEFAULTS.test(change.path)) return 'incompatible';
  const added = PART_APIS.exec(change.path);
  if (added && change.operation === 'add') {
    const parts = added[1] === undefined ? Object.values(change.after ?? {}) : [change.after];
    return parts.some(obligates) ? 'incompatible' : effect;
  }
  const entry = DERIVED_ENTRY.exec(change.path);
  if (entry) {
    const [, entryPath, field, rest] = entry;
    const left = valueAt(mergedBefore, entryPath);
    const right = valueAt(mergedAfter, entryPath);
    if (left !== undefined && right !== undefined
      && canonicalJson(withoutDescriptions(left)) === canonicalJson(withoutDescriptions(right))) return 'editorial';
    // A host application's arguments are part of its type: adding an excluded member, say, narrows
    // what the prop accepts, which the generic rule for an added array item would call compatible.
    if (rest !== undefined && HOST_ARGUMENTS.test(rest)) return 'incompatible';
    // The same goes for a change inside a tuple, which is incompatible however it is edited (a prefix element added, say,
    // rejects the one-element values it accepted).
    if (rest !== undefined && insideTuple(change.path, mergedBefore, mergedAfter)) return 'incompatible';
    if (change.operation !== 'add') return effect;
    if (rest === undefined && field !== 'types' && right?.required === true) return 'incompatible';
    if (/\/members\/\d+$/u.test(change.path) && narrowsInput(change.after)) return 'incompatible';
    return effect;
  }
  const name = DERIVED_NAME.exec(change.path);
  if (name && change.operation === 'add') {
    const details = valueAt(mergedAfter, `$/bindings/${name[1]}/api/${name[2]}${name[3] === 'props' ? 'propDetails' : 'eventDetails'}`);
    if (details?.[change.after]?.required === true) return 'incompatible';
  }
  return effect;
}

/**
 * Enabling is additive (Architecture "Add a supported runtime profile"): a binding or a runtime profile whose strategy moves
 * from `unsupported` to a supported one is compatible in every field it adds, drops, or replaces on the way (its
 * `strategy`, `reason`, `lifecycle`, and so on). A move between supported strategies, or to `unsupported`, keeps the
 * incompatible effect the field table gives it.
 */
function enablementEffect(change, effect, mergedBefore, mergedAfter) {
  if (effect !== 'incompatible') return effect;
  const [root, bindingId, section, profileId] = pointerSegments(change.path);
  if (root !== 'bindings' || bindingId === undefined) return effect;
  const enabling = (before, after) => before?.strategy === 'unsupported' && after?.strategy !== undefined && after.strategy !== 'unsupported';
  const [before, after] = [mergedBefore, mergedAfter].map((record) => record.bindings?.[bindingId]);
  if (enabling(before, after)) return 'compatible';
  if (section === 'runtimeProfiles' && profileId !== undefined && enabling(before?.runtimeProfiles?.[profileId], after?.runtimeProfiles?.[profileId])) return 'compatible';
  return effect;
}

function exampleSourceBytes(context, record) {
  const bytes = context.exampleSources?.[record.id];
  if (typeof bytes !== 'string') {
    throw new AuthoringPolicyError(
      'authoring.revision.source-missing',
      `the revision context lacks the source text of ${record.id}`,
      { id: record.id },
    );
  }
  return bytes;
}

/**
 * Classifies the field-level changes between two valid records of one family
 * and reports the revisions they move. Components read `examples`, token and
 * safety sets from `revisionContext`. Patterns read every variant's `examples`
 * record and `exampleSources` text, and an example reads its own
 * `exampleSources` entry. `revisionContext.before` and `.after` override the
 * shared context per side, so a source-byte edit can differ across the diff.
 * A component's `derivedApis` merge into both sides before the field diff, so
 * a derived prop change is classified like an authored one; a binding derived
 * on both sides reports only the binding-spec axis for its api changes. A
 * derived block's required additions and description edits classify as
 * `derivedEffect` says, and enabling an unsupported binding or runtime profile as
 * `enablementEffect` says.
 */
export function semanticDiff({
  family = 'component',
  before,
  after,
  revisionContext = {},
  authoring = {},
} = {}) {
  validateFamily(family, before, authoring);
  validateFamily(family, after, authoring);
  const mergedBefore = mergedRecord(family, before, revisionContext, 'before');
  const mergedAfter = mergedRecord(family, after, revisionContext, 'after');
  const derivedOnBothSides = Object.keys(sideContext(revisionContext, 'before').derivedApis ?? {})
    .filter((bindingId) => Object.hasOwn(sideContext(revisionContext, 'after').derivedApis ?? {}, bindingId))
    .map((bindingId) => `$/bindings/${bindingId.replaceAll('~', '~0').replaceAll('/', '~1')}/api/`);
  const changes = diffValues(mergedBefore, mergedAfter).map((change) => {
    const field = resolveAuthoringField(family, change.path, authoring);
    const derived = family === 'component' && derivedOnBothSides.some((prefix) => change.path.startsWith(prefix));
    return {
      ...change,
      effect: family === 'component'
        ? enablementEffect(change, derivedEffect(change, field.effects[change.operation], mergedBefore, mergedAfter), mergedBefore, mergedAfter)
        : field.effects[change.operation],
      revisionAxes: derived ? field.revisionAxes.filter((axis) => axis === 'binding-spec') : field.revisionAxes,
      owner: {
        name: field.owner,
        schema: field.schema,
        schemaPointer: field.schemaPointer,
      },
    };
  });
  const effect = changes.reduce(
    (current, change) => (
      EFFECT_ORDER[change.effect] > EFFECT_ORDER[current] ? change.effect : current
    ),
    'editorial',
  );
  let revisions;
  if (family === 'component') {
    const beforeRevisions = componentRevisionDelta(before, mergedBefore, revisionContext, authoring);
    const afterRevisions = componentRevisionDelta(after, mergedAfter, revisionContext, authoring);
    revisions = {
      contentRevision: {
        before: beforeRevisions.content,
        after: afterRevisions.content,
        changed: beforeRevisions.content !== afterRevisions.content,
      },
      bindings: Object.fromEntries(
        [...new Set([
          ...Object.keys(beforeRevisions.bindings),
          ...Object.keys(afterRevisions.bindings),
        ])].sort(compareText).map((bindingId) => {
          const left = beforeRevisions.bindings[bindingId] ?? null;
          const right = afterRevisions.bindings[bindingId] ?? null;
          return [bindingId, {
            bindingContentRevision: {
              before: left?.content ?? null,
              after: right?.content ?? null,
              changed: left?.content !== right?.content,
            },
            bindingSpecRevision: {
              before: left?.spec ?? null,
              after: right?.spec ?? null,
              changed: left?.spec !== right?.spec,
            },
          }];
        }),
      ),
    };
  } else {
    const contentOf = (record, side) => contentRevision(family, record, {
      ...(family === 'example'
        ? { sourceBytes: exampleSourceBytes(sideContext(revisionContext, side), record) }
        : {}),
      ...authoring,
    });
    const content = { before: contentOf(before, 'before'), after: contentOf(after, 'after') };
    revisions = { contentRevision: { ...content, changed: content.before !== content.after } };
    if (family === 'pattern') {
      const patternOf = (record, side) => patternRevision(patternRevisionInput({
        record,
        ...sideContext(revisionContext, side),
        authoring,
      }));
      const pattern = { before: patternOf(before, 'before'), after: patternOf(after, 'after') };
      revisions.patternRevision = { ...pattern, changed: pattern.before !== pattern.after };
    }
  }
  return deepFreeze({
    family,
    artifactId: before.id ?? after.id ?? null,
    effect: changes.length === 0 ? 'editorial' : effect,
    versionEffect: versionEffectFor(effect, changes),
    changes,
    revisions,
  });
}

function pointerSegments(path) {
  const value = path.startsWith('$/') ? path.slice(2) : path.replace(/^\//u, '');
  return value.split('/').filter(Boolean).map((segment) => (
    segment.replaceAll('~1', '/').replaceAll('~0', '~')
  ));
}

function valueAt(root, path) {
  return pointerSegments(path).reduce((value, segment) => value?.[segment], root);
}

function setAt(root, path, value) {
  const segments = pointerSegments(path);
  const field = segments.pop();
  const parent = segments.reduce((current, segment) => current[segment], root);
  parent[field] = value;
}

export function previewAutofix({
  family = 'component',
  record,
  path,
  autofix = 'trim-outer-whitespace',
  authoring = {},
} = {}) {
  let field;
  try {
    field = resolveAuthoringField(family, path, authoring);
  } catch {
    throw new AuthoringPolicyError(
      'authoring.autofix.field-denied',
      'autofix is denied because the path has no schema-owned mechanical policy',
      { path, autofix },
    );
  }
  if (!field.autofixes.includes(autofix)) {
    throw new AuthoringPolicyError(
      'authoring.autofix.semantic-denied',
      'autofix is denied for product meaning and review-owned fields',
      { path, autofix, owner: field.owner },
    );
  }
  const current = valueAt(record, path);
  if (typeof current !== 'string') {
    throw new AuthoringPolicyError(
      'authoring.autofix.value-denied',
      'the selected mechanical autofix requires a string value',
      { path, autofix },
    );
  }
  const next = current.trim();
  const preview = structuredClone(record);
  setAt(preview, path, next);
  validateFamily(family, preview, authoring);
  return deepFreeze({
    mode: 'preview-only',
    autofix,
    record: preview,
    changedPaths: current === next ? [] : [path],
  });
}

function schemaSources(authoring = {}) {
  return new Set(['binding', 'component', 'example', 'pattern']
    .flatMap((family) => authoringMetadata(family, authoring))
    .map(({ schema }) => `packages/schema/schemas/${schema}`));
}

/** The compiled inputs an artifact reads beyond its record: its content file and derived APIs. */
function artifactInputs({ source }) {
  return [
    ...(source.content === undefined ? [] : [source.content]),
    ...Object.values(source.derivedApis ?? {}).map(({ path }) => path),
  ];
}

function isCatalogSource(context, path) {
  return context.sourceManifest.commandRegistryPath === path
    || context.sourceManifest.pageBudgetProfilePath === path
    || context.sourceManifest.patternCategoriesPath === path
    || context.sourceManifest.platformSafetyContractPath === path
    || context.sourceManifest.records.some((entry) => entry.path === path)
    // Content files and derived APIs are named by their artifact's `source`, not the manifest.
    || context.catalogBundle.artifacts.some((artifact) => artifactInputs(artifact).includes(path));
}

function packageForPath(packages, path) {
  return packages
    .filter((item) => path === item.path || path.startsWith(`${item.path}/`))
    .sort((left, right) => right.path.length - left.path.length)[0] ?? null;
}

function dependencyNames(manifest) {
  return new Set(Object.keys({
    ...(manifest.dependencies ?? {}),
    ...(manifest.devDependencies ?? {}),
    ...(manifest.peerDependencies ?? {}),
    ...(manifest.optionalDependencies ?? {}),
  }));
}

function dependentClosure(packages, seedNames) {
  const selected = new Set(seedNames);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of packages) {
      if (
        !selected.has(item.name)
        && [...dependencyNames(item.manifest)].some((name) => selected.has(name))
      ) {
        selected.add(item.name);
        changed = true;
      }
    }
  }
  return packages.filter(({ name }) => selected.has(name));
}

function artifactIdFromEndpoint(endpoint, ids) {
  if (ids.has(endpoint)) return endpoint;
  const concept = endpoint.split('#')[0];
  return ids.has(concept) ? concept : null;
}

/**
 * Pattern participants are references, not relation edges, so the closure
 * derives them from the pattern records. The link is directional: a component
 * change reaches the patterns that use it, but a pattern change never reaches
 * its participants.
 *
 * The closure is a conservative over-approximation: it never misses a pattern
 * that uses a changed component, but it also reaches patterns that do not.
 * It is transitive through relation edges, and every real binding `uses`
 * muxui:token:default-theme, so a component change reaches the other
 * components on that token and the patterns that use them.
 */
function participantLinks(bundle) {
  return bundle.artifacts
    .filter(({ kind }) => kind === 'pattern')
    .flatMap(({ id, record }) => record.participants.map(({ role, component }) => ({
      pattern: id,
      role,
      component,
    })));
}

function relatedArtifactIds(bundle, initialIds, links) {
  const known = new Set(bundle.artifacts.map(({ id }) => id));
  const affected = new Set(initialIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { pattern, component } of links) {
      if (affected.has(component) && !affected.has(pattern)) {
        affected.add(pattern);
        changed = true;
      }
    }
    for (const edge of bundle.relations) {
      const source = artifactIdFromEndpoint(edge.source, known);
      const target = artifactIdFromEndpoint(edge.target, known);
      if (source && target && (affected.has(source) || affected.has(target))) {
        for (const id of [source, target]) {
          if (!affected.has(id)) {
            affected.add(id);
            changed = true;
          }
        }
      }
    }
  }
  return affected;
}

export function affectedClosure({
  context,
  sourcePaths = [],
  artifactIds = [],
  authoring = {},
} = {}) {
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) {
    throw new AuthoringPolicyError(
      'authoring.closure.source-required',
      'at least one exact canonical source path is required',
    );
  }
  const declaredSchemaSources = schemaSources(authoring);
  for (const path of sourcePaths) {
    assertRelativePath(path, 'sourcePaths');
    if (!isCatalogSource(context, path) && !declaredSchemaSources.has(path)) {
      throw new AuthoringPolicyError(
        'authoring.closure.source-undeclared',
        'affected closure refuses undeclared or inferred sources',
        { path },
      );
    }
  }
  const sourceArtifacts = context.catalogBundle.artifacts.filter((artifact) => (
    sourcePaths.includes(artifact.source.record)
    || artifactInputs(artifact).some((path) => sourcePaths.includes(path))
  ));
  const schemaFamilies = new Set(sourcePaths
    .filter((path) => declaredSchemaSources.has(path))
    .map((path) => posix.basename(path).replace('.schema.json', '')));
  const schemaArtifacts = context.catalogBundle.artifacts.filter((artifact) => (
    schemaFamilies.has(artifact.kind)
    || (schemaFamilies.has('binding') && artifact.kind === 'component')
  ));
  const initialIds = new Set([
    ...artifactIds,
    ...sourceArtifacts.map(({ id }) => id),
    ...schemaArtifacts.map(({ id }) => id),
  ]);
  const knownIds = new Set(context.catalogBundle.artifacts.map(({ id }) => id));
  for (const id of initialIds) {
    if (!knownIds.has(id)) {
      throw new AuthoringPolicyError(
        'authoring.closure.artifact-undeclared',
        'affected closure refuses an artifact absent from the exact catalog revision',
        { id },
      );
    }
  }
  const links = participantLinks(context.catalogBundle);
  const relatedIds = relatedArtifactIds(context.catalogBundle, initialIds, links);
  const relatedArtifacts = context.catalogBundle.artifacts.filter(({ id }) => relatedIds.has(id));
  const canonicalSources = new Set(sourcePaths);
  for (const artifact of relatedArtifacts) {
    canonicalSources.add(artifact.source.record);
    for (const path of artifactInputs(artifact)) canonicalSources.add(path);
  }

  const seedPackages = new Set();
  const catalogOwner = packageForPath(
    context.workspacePackages,
    dirname(context.sourceManifestPath),
  );
  // Policy names the packages that read a path without a workspace dependency
  // (React generation reads catalog/, which compiles React's derived APIs).
  const consumers = Object.entries(context.repositoryPolicy.affectedPathConsumers ?? {});
  for (const path of canonicalSources) {
    const directOwner = packageForPath(context.workspacePackages, path);
    if (directOwner) seedPackages.add(directOwner.name);
    if (isCatalogSource(context, path) && catalogOwner) seedPackages.add(catalogOwner.name);
    for (const [prefix, names] of consumers) {
      if (path === prefix || path.startsWith(prefix)) names.forEach((name) => seedPackages.add(name));
    }
  }
  const packages = dependentClosure(context.workspacePackages, seedPackages);
  const projections = new Set();
  if ([...canonicalSources].some((path) => isCatalogSource(context, path))) {
    for (const projection of context.repositoryPolicy.strictJsonProjections ?? []) {
      projections.add(projection.path);
      projections.add(projection.provenance);
    }
  }
  for (const path of canonicalSources) {
    if (!declaredSchemaSources.has(path)) continue;
    const schemaFile = posix.basename(path);
    if (context.typeProjection.projections.some(({ source }) => source.startsWith(`${schemaFile}#`))) {
      projections.add(context.typeProjection.output);
    }
  }
  const requiredChecks = [
    ...packages
      .filter(({ manifest }) => Object.hasOwn(manifest.scripts ?? {}, 'check'))
      .map(({ name }) => `pnpm --filter ${name} check`),
    'pnpm check',
    'pnpm generate:check',
  ];
  return deepFreeze({
    sourceRevision: context.sourceRevision,
    canonicalSources: [...canonicalSources].sort(compareText),
    artifacts: relatedArtifacts.map(({ id }) => id).sort(compareText),
    relations: context.catalogBundle.relations.filter(({ source, target }) => (
      relatedIds.has(artifactIdFromEndpoint(source, knownIds))
      || relatedIds.has(artifactIdFromEndpoint(target, knownIds))
    )),
    // Every participant of each affected pattern. A participant may lie outside
    // `artifacts`: it is a reference the pattern keeps, and the closure never
    // flows from a pattern to its participants.
    participantLinks: links.filter(({ pattern }) => relatedIds.has(pattern)),
    projections: [...projections].sort(compareText),
    packages: packages.map(({ name, path }) => ({ name, path })),
    requiredChecks,
    deferred: [{
      capability: 'renderer-proof-evaluation-closure',
      readiness: 'unavailable',
      earliestBoundary: 'Gate 1',
    }],
  });
}

/**
 * Builds a read-only impact preview for one validated canonical source change.
 * The returned write set identifies the source owner only; no operation is
 * authorized or executed by this helper.
 */
export function previewChangeIntent({
  context,
  family = 'component',
  recordPath,
  before,
  after,
  objective,
  revisionContext = {},
  authoring = {},
} = {}) {
  if (!isObject(context) || !isObject(context.catalogBundle) || !isObject(context.sourceManifest)) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.context-required',
      'a validated repository authoring context is required',
    );
  }
  if (typeof objective !== 'string' || objective.trim().length === 0) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.objective-required',
      'the proposed change must declare a non-empty objective',
    );
  }
  assertRelativePath(recordPath, 'recordPath');
  const entry = sourceEntry(context, recordPath, family);
  if (!entry) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.source-undeclared',
      'the proposed change must target an exact declared canonical source',
      { family, recordPath },
    );
  }
  const canonical = context.catalogBundle.artifacts.find(({ kind, source }) => (
    kind === family && source?.record === recordPath
  ));
  if (!canonical) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.artifact-missing',
      'the canonical source is absent from the validated catalog revision',
      { family, recordPath },
    );
  }
  let base = null;
  try {
    base = mergedRecord(family, before, revisionContext, 'before');
  } catch (error) {
    if (!(error instanceof SchemaValidationError)) throw error;
  }
  // The bundle holds the merged record, so the before-image compares with its derived APIs merged in.
  if (base === null || canonicalJson(canonical.record) !== canonicalJson(base)) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.base-drift',
      'the proposed before-image is not the exact canonical record at the source revision',
      { artifactId: canonical.id, recordPath, sourceRevision: context.sourceRevision },
    );
  }
  let semantic;
  try {
    semantic = semanticDiff({
      family,
      before,
      after,
      revisionContext,
      authoring,
    });
  } catch (error) {
    if (!(error instanceof SchemaValidationError)) throw error;
    throw new AuthoringPolicyError(
      'authoring.change-intent.proposed-invalid',
      'the proposed after-image is not a valid canonical source record',
      { artifactId: canonical.id, recordPath, diagnostics: error.issues },
    );
  }
  if (semantic.changes.length === 0) {
    throw new AuthoringPolicyError(
      'authoring.change-intent.no-op',
      'the proposed after-image does not change the canonical record',
      { artifactId: canonical.id, recordPath },
    );
  }
  const closure = affectedClosure({
    context,
    sourcePaths: [recordPath],
    artifactIds: [canonical.id],
    authoring,
  });
  return deepFreeze({
    mode: 'preview-only',
    base: {
      sourceRevision: context.sourceRevision,
      artifactId: canonical.id,
      recordPath,
    },
    objective: objective.trim(),
    writeSet: [{ path: recordPath, artifactId: canonical.id, bytes: `${canonicalJson(after)}\n` }],
    semantic: {
      effect: semantic.effect,
      changes: semantic.changes,
      revisions: semantic.revisions,
    },
    invalidated: {
      artifacts: closure.artifacts,
      projections: closure.projections,
      packages: closure.packages,
      checks: closure.requiredChecks,
    },
    versionEffect: semantic.versionEffect,
    proofEffects: {
      status: 'pending',
      deferred: closure.deferred,
      checks: closure.requiredChecks,
    },
    readiness: {
      status: 'not-ready',
      reason: 'preview-only; required checks and proof remain unexecuted',
    },
    confirmationPolicy: {
      mode: 'read-only',
      requiresConfirmation: false,
      authorization: 'not applicable',
    },
  });
}
