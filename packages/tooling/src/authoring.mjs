import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  SchemaValidationError,
  authoredApiIssues,
  authoringMetadata,
  canonicalJson,
  parseJsonStrict,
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
