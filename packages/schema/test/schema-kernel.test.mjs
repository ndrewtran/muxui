import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  ARTIFACT_REF_PATTERN,
  ERROR_CODES,
  SchemaValidationError,
  assertAppendOnlyErrorCodes,
  bindingContentRevision,
  bindingSpecRevision,
  canonicalDigest,
  canonicalJson,
  classifySchemaChange,
  contentRevision,
  loadFieldOwnershipRegistry,
  negotiateSchemaVersion,
  parseArtifactRef,
  parseJsonStrict,
  relationEdges,
  sha256Digest,
  validateCatalogRecords,
  validateContractDocument,
  validateFamily,
  validateFieldOwnershipRegistry,
  validateRelationRegistry,
} from '../src/index.mjs';
import {
  allRecords,
  capability,
  component,
  example,
  guide,
  pattern,
  tokenSource,
} from './fixtures.mjs';
import { loadJsonDocument } from '../src/contracts.mjs';

const normativeExampleSource = '<Button disabled={false}>Save</Button>\n';

function revisionInput({
  concept,
  bindingId = 'web.react',
  examples = [],
  tokenSources = [],
  exampleSources = {},
}) {
  return { component: concept, bindingId, examples, tokenSources, exampleSources };
}

function expectCode(code) {
  return (error) => {
    assert.ok(error instanceof SchemaValidationError);
    assert.equal(error.code, code);
    return true;
  };
}

function validationIssues(family, value) {
  try {
    validateFamily(family, value);
  } catch (error) {
    assert.ok(error instanceof SchemaValidationError);
    return error.issues;
  }
  assert.fail(`${family} unexpectedly validated`);
}

function sectionCursor(payload) {
  const bytes = canonicalJson(payload);
  return `c1.${Buffer.from(bytes, 'utf8').toString('base64url')}.${sha256Digest(bytes).slice(7)}`;
}

function countLexemes(value) {
  return canonicalJson(value).match(/[\p{L}\p{N}_]+/gu)?.length ?? 0;
}

test('E-G0.1-01: minimum records, envelopes, diagnostics, ownership, and relations validate', () => {
  const graph = validateCatalogRecords(allRecords());
  assert.equal(graph.records.length, 5);
  assert.equal(relationEdges(graph.records).length, 8);
  assert.equal(validateRelationRegistry().relations.length, 5);
  const ownership = validateFieldOwnershipRegistry();
  assert.equal(ownership.classes.length, 3);
  assert.ok(ownership.fields.length > 100);
  const nestedStrategy = component();
  nestedStrategy.bindings['web.react'].api.defaults.strategy = 'compact';
  nestedStrategy.bindings['web.react'].extensions = {
    'muxui.experimental.g01-proof': { strategy: 'memo' },
  };
  assert.equal(validateCatalogRecords([nestedStrategy, tokenSource()]).records.length, 2);
  const duplicateOwnership = structuredClone(ownership);
  duplicateOwnership.fields.push(structuredClone(duplicateOwnership.fields[0]));
  assert.throws(
    () => validateFieldOwnershipRegistry(duplicateOwnership),
    expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
  );
  const misowned = structuredClone(ownership);
  misowned.fields[0].owner = 'not-the-canonical-owner';
  assert.throws(
    () => validateFieldOwnershipRegistry(misowned),
    expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
  );
  for (const schema of [
    'binding.schema.json',
    'component.schema.json',
    'query-envelope.schema.json',
  ]) {
    const missingSchema = structuredClone(ownership);
    missingSchema.governedSchemas = missingSchema.governedSchemas.filter(
      (entry) => entry.file !== schema,
    );
    missingSchema.fields = missingSchema.fields.filter((field) => field.schema !== schema);
    assert.throws(
      () => validateFieldOwnershipRegistry(missingSchema),
      expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
    );
  }
  for (const name of ownership.reservedFields.map((field) => field.name)) {
    const missingReserved = structuredClone(ownership);
    missingReserved.reservedFields = missingReserved.reservedFields.filter(
      (field) => field.name !== name,
    );
    assert.throws(
      () => validateFieldOwnershipRegistry(missingReserved),
      expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
    );
    for (const mutation of [
      { owner: 'not-the-canonical-owner' },
      { class: 'authored' },
      { forbiddenInAuthoredSource: false },
    ]) {
      const mutatedReserved = structuredClone(ownership);
      Object.assign(
        mutatedReserved.reservedFields.find((field) => field.name === name),
        mutation,
      );
      assert.throws(
        () => validateFieldOwnershipRegistry(mutatedReserved),
        expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
      );
    }
  }
  for (const mutation of [
    { owner: 'coordinated-mutated-owner' },
    { class: 'proved' },
  ]) {
    const coordinatedMutation = structuredClone(ownership);
    Object.assign(
      coordinatedMutation.governedSchemas.find(
        (context) => context.file === 'component.schema.json',
      ),
      mutation,
    );
    for (const field of coordinatedMutation.fields.filter(
      (entry) => entry.schema === 'component.schema.json',
    )) {
      Object.assign(field, mutation);
    }
    assert.throws(
      () => validateFieldOwnershipRegistry(coordinatedMutation),
      expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
    );
  }
  assert.deepEqual(parseArtifactRef('muxui:component:button'), {
    value: 'muxui:component:button',
    kind: 'component',
    slug: 'button',
  });
  assert.match('muxui:pitfall:form', new RegExp(ARTIFACT_REF_PATTERN));
  assert.equal(parseArtifactRef('muxui:pattern:form', { requireEnabledRecordKind: true }).kind, 'pattern');
  assert.throws(
    () => parseArtifactRef('muxui:pitfall:form', { requireEnabledRecordKind: true }),
    /record behavior is unavailable in G0\.1/,
  );

  const bindingContent = bindingContentRevision(component().bindings['web.react']);
  assert.match(bindingContent, /^sha256:[a-f0-9]{64}$/);
  validateFamily('query-envelope', {
    apiVersion: '3.0.0',
    type: 'artifact.detail',
    data: {
      artifact: {
        id: 'muxui:component:button',
        kind: 'component',
        source: { record: 'catalog/components/button/artifact.json' },
      },
    },
    meta: {
      schemaVersion: '3.0.0',
      authority: 'advisory',
      revisions: {
        conceptContent: `sha256:${'1'.repeat(64)}`,
        bindingContent,
        bindingSpec: `sha256:${'2'.repeat(64)}`,
      },
      muxuiVersion: '0.0.0',
      catalogVersion: '0.0.0',
      catalogDigest: `sha256:${'3'.repeat(64)}`,
      sourceRevision: `sha256:${'4'.repeat(64)}`,
      resolution: {
        authority: 'advisory',
        compatibility: 'unresolved',
        catalogSource: 'package',
        sourceRevision: `sha256:${'4'.repeat(64)}`,
        revisions: {
          conceptContent: `sha256:${'1'.repeat(64)}`,
          bindingContent,
          bindingSpec: `sha256:${'2'.repeat(64)}`,
        },
        targetPackages: {},
      },
      platform: 'web.react',
      detail: 'full',
      truncated: false,
      nextCursor: null,
    },
    warnings: [],
    futureOptionalMember: true,
  });
  validateFamily('diagnostic', {
    code: 'MUXUI_SCHEMA_INVALID',
    ruleId: 'schema.record.valid',
    message: 'The record is invalid.',
    retryable: false,
    details: {},
  });
});

test('E-G0.1-01 negative: unknown, duplicate, invalid-relation, and unowned fields fail closed', () => {
  const unknown = component();
  unknown.unowned = true;
  assert.throws(() => validateFamily('component', unknown), expectCode('MUXUI_SCHEMA_INVALID'));

  const duplicate = component();
  assert.throws(
    () => validateCatalogRecords([duplicate, structuredClone(duplicate), tokenSource()]),
    expectCode('MUXUI_ARTIFACT_ID_INVALID'),
  );

  for (const hostileKind of ['toString', 'constructor', '__proto__']) {
    const invalidKind = component();
    invalidKind.kind = hostileKind;
    assert.throws(
      () => validateCatalogRecords([invalidKind, tokenSource()]),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
  }

  const badRelation = example();
  badRelation.binding.ref = 'muxui:component:missing#web.react';
  assert.throws(
    () => validateCatalogRecords([component(), badRelation, tokenSource()]),
    expectCode('MUXUI_RELATION_INVALID'),
  );

  const unowned = component();
  unowned.bindings['web.react'].contentRevision = `sha256:${'0'.repeat(64)}`;
  assert.throws(() => validateFamily('component', unowned), expectCode('MUXUI_SCHEMA_INVALID'));

  const mismatchedValidationProfile = component();
  mismatchedValidationProfile.bindings['native.react-native'].runtimeProfiles.ios.validationProfile =
    'native.android';
  assert.throws(
    () => validateCatalogRecords([mismatchedValidationProfile, tokenSource()]),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );

  const impossibleApplicability = example();
  impossibleApplicability.binding.runtimeProfiles = ['ios'];
  assert.throws(
    () => validateCatalogRecords([component(), impossibleApplicability, tokenSource()]),
    expectCode('MUXUI_RELATION_INVALID'),
  );

  const unsupportedApplicability = example();
  unsupportedApplicability.binding.ref = 'muxui:component:button#native.react-native';
  unsupportedApplicability.binding.runtimeProfiles = ['native.react-native-web'];
  assert.throws(
    () => validateCatalogRecords([component(), unsupportedApplicability, tokenSource()]),
    expectCode('MUXUI_RELATION_INVALID'),
  );

  const crossBindingProfile = component();
  crossBindingProfile.bindings['web.react'].runtimeProfiles.ios = {
    strategy: 'adapted',
    lifecycle: 'experimental',
    validationProfile: 'native.ios',
  };
  assert.throws(
    () => validateCatalogRecords([crossBindingProfile, tokenSource()]),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );

  const missingNativeDisposition = component();
  delete missingNativeDisposition.bindings['native.react-native'].runtimeProfiles.android;
  assert.throws(
    () => validateCatalogRecords([missingNativeDisposition, tokenSource()]),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );

  const unsupportedBinding = {
    schemaVersion: '2.0.0',
    strategy: 'unsupported',
    reason: 'No responsible implementation exists.',
  };
  assert.deepEqual(validateFamily('binding', unsupportedBinding), unsupportedBinding);
  const componentWithUnsupportedBinding = component();
  componentWithUnsupportedBinding.bindings['web.react'] = unsupportedBinding;
  assert.equal(
    validateCatalogRecords([componentWithUnsupportedBinding, tokenSource()]).records.length,
    2,
  );
  assert.throws(
    () => validateCatalogRecords([
      componentWithUnsupportedBinding,
      example(),
      tokenSource(),
    ]),
    expectCode('MUXUI_RELATION_INVALID'),
  );
  assert.throws(
    () => validateFamily('binding', {
      schemaVersion: '2.0.0',
      strategy: 'unsupported',
      alternative: 'muxui:component:button',
    }),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  assert.throws(
    () => validateFamily('binding', { schemaVersion: '2.0.0', strategy: 'unsupported' }),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  assert.throws(
    () => validateFamily('binding', { ...unsupportedBinding, lifecycle: 'experimental' }),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  for (const field of ['reason', 'alternative']) {
    assert.throws(
      () => validateFamily('binding', {
        ...component().bindings['web.react'],
        [field]: field === 'reason' ? 'Not applicable.' : 'muxui:component:button',
      }),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
    const implementedProfile = component().bindings['native.react-native'].runtimeProfiles.ios;
    assert.throws(
      () => validateFamily('binding', {
        ...component().bindings['native.react-native'],
        runtimeProfiles: {
          ...component().bindings['native.react-native'].runtimeProfiles,
          ios: {
            ...implementedProfile,
            [field]: field === 'reason' ? 'Not applicable.' : 'muxui:component:button',
          },
        },
      }),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
  }
  const alternativeOnlyProfile = component().bindings['native.react-native'];
  alternativeOnlyProfile.runtimeProfiles['native.react-native-web'] = {
    strategy: 'unsupported',
    alternative: 'muxui:component:button',
  };
  assert.throws(
    () => validateFamily('binding', alternativeOnlyProfile),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  const forbiddenUnsupportedFields = {
    api: { props: [], events: [], parts: [], defaults: {} },
    behavior: [],
    accessibility: [],
    tokenRecipe: { source: 'muxui:token:default-theme', requirements: [] },
    runtimeProfiles: {
      ios: {
        strategy: 'adapted',
        lifecycle: 'experimental',
        validationProfile: 'native.ios',
      },
    },
  };
  for (const [field, fieldValue] of Object.entries(forbiddenUnsupportedFields)) {
    assert.throws(
      () => validateFamily('binding', { ...unsupportedBinding, [field]: fieldValue }),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
  }

  const danglingPrerequisite = example();
  danglingPrerequisite.prerequisites = ['muxui:component:missing'];
  assert.throws(
    () => validateCatalogRecords([component(), danglingPrerequisite, tokenSource()]),
    expectCode('MUXUI_RELATION_INVALID'),
  );

  const danglingAlternative = component();
  danglingAlternative.bindings['web.react'] = {
    ...unsupportedBinding,
    alternative: 'muxui:component:missing',
  };
  assert.throws(
    () => validateCatalogRecords([danglingAlternative, tokenSource()]),
    expectCode('MUXUI_RELATION_INVALID'),
  );

  const unsupportedProfileExample = example();
  unsupportedProfileExample.binding.runtimeProfiles = ['ios'];
  assert.throws(
    () => validateCatalogRecords([
      componentWithUnsupportedBinding,
      unsupportedProfileExample,
      tokenSource(),
    ]),
    expectCode('MUXUI_RELATION_INVALID'),
  );
});

test('E-G0.5-01: discriminated binding branches retain exact required-field diagnostics', () => {
  // `api` is optional here: a binding may take it from a derived API source
  // instead, and the compiler's merge requires exactly one.
  const supportedRequiredPaths = [
    '$/lifecycle',
    '$/behavior',
    '$/accessibility',
    '$/tokenRecipe',
    '$/runtimeProfiles',
  ];
  for (const strategy of ['direct', 'adapted', 'native-alternative']) {
    const issues = validationIssues('binding', { schemaVersion: '2.0.0', strategy });
    for (const path of supportedRequiredPaths) {
      assert.ok(issues.some((issue) => issue.path === path), `${strategy}: ${path}`);
    }
    assert.equal(issues.some((issue) => issue.path === '$/reason'), false, strategy);
    // A binding takes the registry's platform-safety defaults unless it overrides them.
    assert.equal(issues.some((issue) => issue.path === '$/platformSafety'), false, strategy);
    assert.equal(
      issues.some((issue) => issue.message.includes('must equal "unsupported"')),
      false,
      strategy,
    );
  }

  const unsupportedIssues = validationIssues('binding', {
    schemaVersion: '2.0.0',
    strategy: 'unsupported',
  });
  assert.ok(unsupportedIssues.some((issue) => issue.path === '$/reason'));
  assert.equal(unsupportedIssues.some((issue) => issue.path === '$/platformSafety'), false);
  assert.equal(unsupportedIssues.some((issue) => issue.path === '$/api'), false);

  for (const strategy of ['direct', 'adapted', 'native-alternative']) {
    const record = component().bindings['native.react-native'];
    record.runtimeProfiles.ios = { strategy };
    const issues = validationIssues('binding', record);
    assert.ok(issues.some((issue) => issue.path === '$/runtimeProfiles/ios/lifecycle'), strategy);
    assert.ok(
      issues.some((issue) => issue.path === '$/runtimeProfiles/ios/validationProfile'),
      strategy,
    );
    assert.equal(
      issues.some((issue) => issue.path === '$/runtimeProfiles/ios/reason'),
      false,
      strategy,
    );
  }

  const runtimeUnsupported = component().bindings['native.react-native'];
  runtimeUnsupported.runtimeProfiles['native.react-native-web'] = { strategy: 'unsupported' };
  const runtimeIssues = validationIssues('binding', runtimeUnsupported);
  assert.ok(runtimeIssues.some(
    (issue) => issue.path === '$/runtimeProfiles/native.react-native-web/reason',
  ));
});

test('the validator keeps exact diagnostics and resolves references per call', () => {
  const rejects = (validate, message) => assert.throws(
    validate,
    (error) => error instanceof SchemaValidationError && error.message === message,
  );

  const record = tokenSource();
  const [first, second] = Object.keys(record.tokens);
  delete record.tokens[first].meaning;
  record.tokens[first].value = true;
  record.tokens[second].modes = { 'colorScheme.dark': { alias: 'Reference.color.black' } };
  const aliasPattern = '^(reference|semantic|component)\\.[a-z][a-z0-9]*(?:\\.[a-z][a-z0-9-]*)+$';
  rejects(() => validateFamily('token-source', record), [
    `MUXUI_SCHEMA_INVALID: $/tokens/${first} matches no allowed schema`,
    `$/tokens/${first}/value matches no allowed schema`,
    `$/tokens/${first}/meaning is missing required field meaning`,
    `$/tokens/${first}/value matches no allowed schema`,
    `$/tokens/${second}/modes/colorScheme.dark/alias does not match ${aliasPattern}`,
    `$/tokens/${second}/modes/colorScheme.dark matches no allowed schema`,
  ].join('; '));

  const probe = (labelPattern) => ({
    'probe.schema.json': {
      $defs: {
        label: { type: 'string', pattern: labelPattern },
        size: { type: 'integer' },
      },
      type: 'object',
      additionalProperties: false,
      properties: {
        toggle: {
          oneOf: [
            {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'size'],
              properties: { kind: { const: 'on' }, size: { $ref: '#/$defs/size' } },
            },
            {
              type: 'object',
              additionalProperties: false,
              required: ['kind'],
              properties: { kind: { const: 'off' } },
            },
          ],
        },
        either: { oneOf: [{ type: 'string' }, { type: 'string', minLength: 1 }] },
        text: { const: 'a\nb' },
        labels: { type: 'array', items: { $ref: '#/$defs/label' } },
        broken: { $ref: '#/$defs/missing' },
      },
    },
  });
  const lower = probe('^[a-z]+$');
  const validateProbe = (value, schemas = lower) => validateContractDocument(
    'probe.schema.json',
    value,
    { schemas },
  );
  // A oneOf miss reports the discriminated branch's own issues, or the count.
  rejects(
    () => validateProbe({ toggle: { kind: 'on', size: 'x', extra: 1 } }),
    'MUXUI_SCHEMA_INVALID: $/toggle/size must be integer; $/toggle/extra is an unknown field',
  );
  rejects(
    () => validateProbe({ toggle: { kind: 'dim' } }),
    'MUXUI_SCHEMA_INVALID: $/toggle must match exactly one schema; matched 0',
  );
  rejects(
    () => validateProbe({ either: 'x' }),
    'MUXUI_SCHEMA_INVALID: $/either must match exactly one schema; matched 2',
  );
  // const compares canonical JSON, so CRLF still equals LF.
  validateProbe({ text: 'a\r\nb' });
  rejects(() => validateProbe({ text: 'a\nc' }), 'MUXUI_SCHEMA_INVALID: $/text must equal "a\\nb"');
  rejects(
    () => validateProbe({ labels: ['ok', 'Bad', 'ok', 'no-'] }),
    'MUXUI_SCHEMA_INVALID: $/labels/1 does not match ^[a-z]+$; $/labels/3 does not match ^[a-z]+$',
  );

  // Each call resolves references against its own documents.
  const upper = probe('^[A-Z]+$');
  validateProbe({ labels: ['ok'] });
  rejects(
    () => validateProbe({ labels: ['ok'] }, upper),
    'MUXUI_SCHEMA_INVALID: $/labels/0 does not match ^[A-Z]+$',
  );
  validateProbe({ labels: ['ok'] });
  // ...even when the same documents change between calls.
  lower['probe.schema.json'].$defs.label = { type: 'string', pattern: '^[0-9]+$' };
  rejects(
    () => validateProbe({ labels: ['ok'] }),
    'MUXUI_SCHEMA_INVALID: $/labels/0 does not match ^[0-9]+$',
  );
  // A failed resolution is never remembered: it throws again, then resolves once repaired.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    assert.throws(() => validateProbe({ broken: 1 }), /^Error: SCHEMA_POINTER_INVALID: #\/\$defs\/missing$/);
  }
  lower['probe.schema.json'].$defs.missing = { type: 'integer' };
  validateProbe({ broken: 1 });
  rejects(() => validateProbe({ broken: 'x' }), 'MUXUI_SCHEMA_INVALID: $/broken must be integer');

  // One local pointer names a different definition in each document of one call.
  const twoFiles = {
    ...probe('^[a-z]+$'),
    'other.schema.json': {
      $defs: {
        label: { type: 'string', pattern: '^[0-9]+$' },
        entry: { $ref: '#/$defs/label' },
      },
    },
  };
  twoFiles['probe.schema.json'].properties.other = { $ref: 'other.schema.json#/$defs/entry' };
  validateProbe({ labels: ['ok'], other: '12' }, twoFiles);
  rejects(
    () => validateProbe({ labels: ['12'], other: 'ok' }, twoFiles),
    'MUXUI_SCHEMA_INVALID: $/labels/0 does not match ^[a-z]+$; $/other does not match ^[0-9]+$',
  );
});

test('a value that passed once is validated again in full after any in-place change', () => {
  // A changed value must fail exactly as a fresh copy of it does.
  const failsLikeACopy = (family, value) => {
    const message = (subject) => {
      try {
        validateFamily(family, subject);
      } catch (error) {
        assert.ok(error instanceof SchemaValidationError);
        return `${error.code} ${error.message}`;
      }
      return 'passed';
    };
    const expected = message(structuredClone(value));
    assert.notEqual(expected, 'passed');
    assert.equal(message(value), expected);
  };
  const passed = () => {
    const record = tokenSource();
    // repository allows 256 characters, so CRLF in place of LF crosses the limit.
    record.sourceCrosswalk = {
      baseline: {
        repository: `${'a'.repeat(254)}\nb`,
        revision: 'a'.repeat(40),
        path: 'theme.css',
        sha256: `sha256:${'0'.repeat(64)}`,
        baseFontSizePx: 16,
        declarationOccurrences: 1,
        customPropertyOccurrences: 1,
        uniqueCustomPropertyNames: 1,
        nonCustomPropertyOccurrences: 0,
      },
      entries: [{
        occurrence: { ordinal: 1, file: 'theme.css', selector: ':root', name: '--x', value: '0' },
        disposition: 'defer',
        reason: 'Not used yet.',
        targets: {
          'web.html': 'deferred',
          'web.react': 'deferred',
          'native.ios': 'deferred',
          'native.android': 'deferred',
          'native.react-native-web': 'deferred',
        },
      }],
      groups: [],
    };
    validateFamily('token-source', record);
    validateFamily('token-source', record);
    return record;
  };
  const tokenId = Object.keys(tokenSource().tokens)[0];

  const nested = passed();
  nested.tokens[tokenId].value = true;
  failsLikeACopy('token-source', nested);

  const unknown = passed();
  unknown.extra = 1;
  failsLikeACopy('token-source', unknown);

  // JSON text drops an undefined field, but the validator still sees its key.
  const undefinedField = passed();
  undefinedField.tokens[tokenId].extra = undefined;
  failsLikeACopy('token-source', undefinedField);

  const carriageReturn = passed();
  carriageReturn.sourceCrosswalk.baseline.repository = `${'a'.repeat(254)}\r\nb`;
  assert.equal(canonicalJson(carriageReturn), canonicalJson(passed()));
  failsLikeACopy('token-source', carriageReturn);

  // JSON text skips a non-enumerable field, but `required` still sees it.
  const hidden = passed();
  Object.defineProperty(hidden, 'summary', { enumerable: false });
  validateFamily('token-source', hidden);
  delete hidden.summary;
  failsLikeACopy('token-source', hidden);

  // A pass is kept per family, and only for the default documents.
  const record = passed();
  failsLikeACopy('component', record);
  assert.throws(
    () => validateFamily('token-source', record, { schemas: { 'token-source.schema.json': false } }),
    /^SchemaValidationError: MUXUI_SCHEMA_INVALID: \$ is denied by the closed schema$/u,
  );
  // A value restored to what passed passes again.
  record.extra = 1;
  failsLikeACopy('token-source', record);
  delete record.extra;
  validateFamily('token-source', record);
});

test('E-G0.1-02: canonical bytes ignore key order and whitespace but preserve meaning', () => {
  const first = parseJsonStrict('{"b":"line\\r\\nvalue","a":1}');
  const second = parseJsonStrict(' { "a" : 1, "b" : "line\\nvalue" } ');
  assert.equal(canonicalJson(first), canonicalJson(second));
  assert.equal(canonicalDigest(first), canonicalDigest(second));
  assert.notEqual(canonicalDigest(first), canonicalDigest({ ...first, a: 2 }));
  assert.throws(() => parseJsonStrict('{"a":1,"a":2}'), /JSON_DUPLICATE_KEY/);
  assert.throws(() => parseJsonStrict('{\u00a0"a":1}'), /JSON_PARSE_INVALID/);
  assert.throws(() => parseJsonStrict('{\f"a":1}'), /JSON_PARSE_INVALID/);
  assert.throws(() => parseJsonStrict('{"value":9007199254740993}'), /JSON_NUMBER_LOSSY/);
  assert.throws(() => parseJsonStrict('{"value":0.10000000000000001}'), /JSON_NUMBER_LOSSY/);
  const prototypeObject = parseJsonStrict('{"__proto__":{"polluted":true}}');
  assert.equal(Object.getPrototypeOf(prototypeObject), null);
  assert.equal(Object.hasOwn(prototypeObject, '__proto__'), true);
  const topLevelPrototype = parseJsonStrict(
    `${JSON.stringify(component()).slice(0, -1)},"__proto__":{"polluted":true}}`,
  );
  assert.throws(
    () => validateFamily('component', topLevelPrototype),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  const nestedPrototype = parseJsonStrict(
    JSON.stringify(component()).replace(
      '"defaults":{"disabled":false}',
      '"defaults":{"disabled":false,"__proto__":{"polluted":true}}',
    ),
  );
  assert.throws(
    () => validateFamily('component', nestedPrototype),
    expectCode('MUXUI_SCHEMA_INVALID'),
  );
  for (const inheritedKey of [
    'toString',
    'valueOf',
    'hasOwnProperty',
    '__defineGetter__',
    '__lookupSetter__',
  ]) {
    const hostileRecord = parseJsonStrict(
      `${JSON.stringify(component()).slice(0, -1)},${JSON.stringify(inheritedKey)}:true}`,
    );
    assert.throws(
      () => validateFamily('component', hostileRecord),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );

    const hostileBinding = component();
    hostileBinding.bindings[inheritedKey] = structuredClone(
      hostileBinding.bindings['web.react'],
    );
    assert.throws(
      () => validateFamily('component', hostileBinding),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );

    const hostileRuntimeProfile = component();
    hostileRuntimeProfile.bindings['native.react-native'].runtimeProfiles[inheritedKey] = {
      strategy: 'adapted',
      lifecycle: 'experimental',
      validationProfile: 'native.ios',
    };
    assert.throws(
      () => validateFamily('component', hostileRuntimeProfile),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
  }
  assert.throws(
    () => canonicalJson({ 'line\r\n': 1, 'line\n': 2 }),
    /CANONICAL_KEY_COLLISION/,
  );
});

test('a component category is optional kebab-case navigation metadata that leaves the binding spec alone', () => {
  const concept = component();
  const categorized = structuredClone(concept);
  categorized.category = 'ai-agent';
  validateFamily('component', concept);
  validateFamily('component', categorized);
  assert.notEqual(contentRevision('component', categorized), contentRevision('component', concept));
  const input = (record) => bindingSpecRevision({ ...revisionInput({ concept: record, examples: [example()], tokenSources: [tokenSource()], exampleSources: { [example().id]: normativeExampleSource } }) });
  assert.equal(input(categorized), input(concept));
  for (const category of ['AI Agent', 'ai_agent', '']) {
    const invalid = structuredClone(concept);
    invalid.category = category;
    assert.throws(() => validateFamily('component', invalid), expectCode('MUXUI_SCHEMA_INVALID'), category);
  }
});

test('E-G0.1-03: editorial content and normative binding closure affect the correct revision', () => {
  const concept = component();
  const token = tokenSource();
  const normative = example();
  const baseContent = contentRevision('component', concept);
  const baseSpec = bindingSpecRevision({
    ...revisionInput({
      concept,
      examples: [normative],
      tokenSources: [token],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  });
  assert.throws(
    () => bindingSpecRevision({
      ...revisionInput({ concept, examples: [normative], tokenSources: [token] }),
    }),
    /missing executable source bytes/,
  );

  const editorialConcept = structuredClone(concept);
  editorialConcept.summary = 'Editorially clarified immediate-action guidance.';
  assert.notEqual(contentRevision('component', editorialConcept), baseContent);
  assert.equal(bindingSpecRevision({
    ...revisionInput({
      concept: editorialConcept,
      examples: [normative],
      tokenSources: [token],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  }), baseSpec);

  const inertExtension = structuredClone(concept);
  inertExtension.extensions = {
    'muxui.experimental.g01-proof': { note: 'inert', strategy: 'memo' },
  };
  assert.notEqual(contentRevision('component', inertExtension), baseContent);
  assert.equal(bindingSpecRevision({
    ...revisionInput({
      concept: inertExtension,
      examples: [normative],
      tokenSources: [token],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  }), baseSpec);

  const stableExtension = structuredClone(inertExtension);
  stableExtension.lifecycle = 'stable';
  assert.throws(() => validateFamily('component', stableExtension), /requires experimental lifecycle/);

  const normativeBinding = structuredClone(concept);
  normativeBinding.bindings['web.react'].api.defaults.disabled = true;
  assert.notEqual(bindingSpecRevision({
    ...revisionInput({
      concept: normativeBinding,
      examples: [normative],
      tokenSources: [token],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  }), baseSpec);

  assert.notEqual(bindingSpecRevision({
    ...revisionInput({
      concept,
      examples: [normative],
      tokenSources: [token],
      exampleSources: { [normative.id]: `${normativeExampleSource}// normative change\n` },
    }),
  }), baseSpec);

  const editorialToken = structuredClone(token);
  editorialToken.summary = 'Editorially clarified token guidance.';
  editorialToken.tokens['reference.color.black'].value = '#ffffff';
  assert.equal(bindingSpecRevision({
    ...revisionInput({
      concept,
      examples: [normative],
      tokenSources: [editorialToken],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  }), baseSpec);

  const normativeTokenContract = structuredClone(token);
  normativeTokenContract.tokenContractVersion = '1.2.0';
  assert.notEqual(bindingSpecRevision({
    ...revisionInput({
      concept,
      examples: [normative],
      tokenSources: [normativeTokenContract],
      exampleSources: { [normative.id]: normativeExampleSource },
    }),
  }), baseSpec);

  const unsafeTokenNumber = structuredClone(token);
  unsafeTokenNumber.tokens['reference.color.black'].value = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(
    () => contentRevision('token-source', unsafeTokenNumber),
    /CANONICAL_NUMBER_INVALID/,
  );

  const unsafeDefault = structuredClone(concept);
  unsafeDefault.bindings['web.react'].api.defaults.disabled = Number.MAX_SAFE_INTEGER + 1;
  assert.throws(
    () => bindingSpecRevision({
      ...revisionInput({
        concept: unsafeDefault,
        examples: [normative],
        tokenSources: [token],
        exampleSources: { [normative.id]: normativeExampleSource },
      }),
    }),
    /CANONICAL_NUMBER_INVALID/,
  );

  const editorialExample = example({ guidanceImpact: 'editorial', purposes: ['explanation'] });
  editorialExample.summary = 'An editorial explanation only.';
  assert.equal(bindingSpecRevision({
    ...revisionInput({
      concept,
      examples: [editorialExample],
      tokenSources: [token],
    }),
  }), bindingSpecRevision({
    ...revisionInput({ concept, examples: [], tokenSources: [token] }),
  }));

  const forbiddenDowngrade = example({ guidanceImpact: 'editorial', purposes: ['generation'] });
  assert.throws(
    () => validateFamily('example', forbiddenDowngrade),
    /implementation-relevant examples must be normative/,
  );
});

test('field ownership rules reject orphan, duplicate, missing, unclassed, and authored reserved fields', () => {
  const ownership = validateFieldOwnershipRegistry();
  assert.deepEqual(ownership.reservedFields.map(({ name }) => name).sort(), [
    'contentRevision',
    'evidenceResults',
    'evidenceStatus',
    'exportPath',
    'group',
    'packageVersion',
    'patternRevision',
    'sourceLocation',
    'specRevision',
  ]);
  for (const value of [ownership, ownership.fields, ownership.fields[0], ownership.governedSchemas[0]]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.throws(() => {
    ownership.governedSchemas[0].owner = 'hijacked';
  }, TypeError);
  for (const { file, class: fieldClass, owner } of ownership.governedSchemas) {
    const fields = ownership.fields.filter(({ schema }) => schema === file);
    assert.ok(fields.every((field) => field.class === fieldClass && field.owner === owner), file);
  }
  const reject = (mutate, label) => {
    const registry = structuredClone(ownership);
    mutate(registry);
    assert.throws(
      () => validateFieldOwnershipRegistry(registry),
      expectCode('MUXUI_FIELD_OWNERSHIP_INVALID'),
      label,
    );
  };
  reject((registry) => registry.governedSchemas.push({ ...registry.governedSchemas[0] }), 'file claimed twice');
  reject((registry) => {
    registry.classes = registry.classes.filter((name) => name !== 'derived');
  }, 'class outside classes');
  reject((registry) => {
    registry.fields.push({ ...registry.fields[0], schema: 'ungoverned.schema.json' });
  }, 'field in an ungoverned schema');
  reject((registry) => {
    registry.fields.push({ ...registry.fields[0], schemaPointer: '#/properties/notDeclared', name: 'notDeclared' });
  }, 'pointer outside its schema');
  reject((registry) => {
    registry.fields[0].name = `${registry.fields[0].name}Renamed`;
  }, 'name differs from the declared property');
  reject((registry) => {
    registry.fields[0].schemaPointer = registry.fields[0].schemaPointer.replace(/\/properties\/[^/]+$/u, '');
  }, 'pointer is not a property declaration');
  reject((registry) => {
    registry.fields[0].class = registry.classes.find((name) => name !== registry.fields[0].class);
  }, 'field class differs from its schema');
  reject((registry) => {
    registry.reservedFields.push({ ...registry.reservedFields[0] });
  }, 'reserved field declared twice');
  reject((registry) => registry.fields.pop(), 'missing field');
  reject((registry) => {
    registry.fields.push({
      ...registry.fields.find(({ schema }) => schema === 'component.schema.json'),
      name: 'x',
      schemaPointer: '#/properties/properties/properties/x',
    });
  }, 'pointer through a property named properties');

  const componentSchema = structuredClone(loadJsonDocument('component.schema.json'));
  componentSchema.properties.undeclaredOwner = { type: 'string' };
  assert.throws(
    () => validateFieldOwnershipRegistry(ownership, {
      schemas: { 'component.schema.json': componentSchema },
    }),
    (error) => error.code === 'MUXUI_FIELD_OWNERSHIP_INVALID'
      && error.message.includes('component.schema.json#/properties/undeclaredOwner'),
  );

  for (const { name, families } of ownership.reservedFields) {
    // A family-scoped reserved field is authored-checked in its own family (pattern.test.mjs).
    if (families !== undefined) continue;
    const record = component();
    record[name] = 'authored';
    assert.ok(
      validationIssues('component', record).some((issue) => (
        issue.path === `$/${name}` && issue.message === 'is derived or proved and cannot be authored'
      )),
      name,
    );
  }
  reject((registry) => {
    registry.reservedFields.find(({ name }) => name === 'group').families = ['pattern', 'guide'];
  }, 'reserved scope widened');
  reject((registry) => {
    delete registry.reservedFields.find(({ name }) => name === 'group').families;
  }, 'reserved scope dropped');
});

test('pattern-scoped reserved fields stay authorable in another family', () => {
  const scoped = loadFieldOwnershipRegistry().reservedFields.filter(({ families }) => families !== undefined);
  assert.deepEqual(scoped.map(({ name }) => name), ['group', 'patternRevision']);
  assert.ok(scoped.every(({ families }) => families.length === 1 && families[0] === 'pattern'));
  // `group` is not declared by the guide schema, so a family that declares it must stay valid.
  const guideSchema = structuredClone(loadJsonDocument('guide.schema.json'));
  guideSchema.properties.group = { type: 'string' };
  const schemas = { 'guide.schema.json': guideSchema };
  for (const { name } of scoped) {
    guideSchema.properties[name] = { type: 'string' };
    assert.equal(validateFamily('guide', { ...guide(), [name]: 'x' }, { schemas }).kind, 'guide', name);
    // Contrast: the same field is still reserved in the pattern family.
    assert.ok(
      validationIssues('pattern', { ...pattern(), [name]: 'x' }).some((issue) => (
        issue.path === `$/${name}` && issue.message === 'is derived or proved and cannot be authored'
      )),
      name,
    );
  }
  // Unscoped reserved fields keep applying to every family.
  assert.ok(validationIssues('pattern', { ...pattern(), contentRevision: 'x' }).some((issue) => (
    issue.path === '$/contentRevision' && issue.message === 'is derived or proved and cannot be authored'
  )));
});

test('E-G0.1-04: package/source locations remain derived and generated types retain owner linkage', async () => {
  for (const record of [component(), example(), guide(), capability(), tokenSource()]) {
    record.sourceLocation = 'packages/incorrect';
    assert.throws(
      () => validateFamily(record.kind === 'token' ? 'token-source' : record.kind, record),
      expectCode('MUXUI_SCHEMA_INVALID'),
    );
  }
  const generated = await readFile(resolve(import.meta.dirname, '../generated/types.d.ts'), 'utf8');
  assert.match(generated, /@generated-from: packages\/schema\/schemas\/type-projection\.json/);
  assert.match(generated, /export type ArtifactKind/);
});

test('section-page grammar is closed, typed, and position-safe', () => {
  const page = {
    schemaVersion: '3.0.0',
    responseType: 'artifact.detail.section-page',
    meta: {
      queryApiVersion: '3.0.0',
      catalogVersion: '0.1.0',
      catalogDigest: `sha256:${'a'.repeat(64)}`,
      tokenSourceContentRevision: `sha256:${'b'.repeat(64)}`,
      artifactId: 'muxui:token:default-theme',
      section: 'tokens',
      selectorDigest: `sha256:${'c'.repeat(64)}`,
    },
    entries: {
      status: 'available',
      items: [{
        id: 'reference.color.black',
        definition: {
          layer: 'reference',
          type: 'color',
          unit: 'hex',
          meaning: 'Pinned black reference value.',
          overridePolicy: 'fixed',
          value: '#000000',
        },
      }],
    },
    page: {
      position: 0,
      returned: 1,
      remaining: 0,
      nextCursor: null,
      entryTokens: 20,
      densePageBudget: 2048,
    },
    diagnostics: [],
  };
  assert.doesNotThrow(() => validateFamily('section-page', page));
  assert.doesNotThrow(() => validateFamily('query-envelope', page));

  const continued = structuredClone(page);
  continued.page.remaining = 1;
  continued.page.nextCursor = sectionCursor({
    catalogDigest: continued.meta.catalogDigest,
    nextPosition: 1,
    queryApiVersion: continued.meta.queryApiVersion,
    section: continued.meta.section,
    selectorDigest: continued.meta.selectorDigest,
    tokenSourceContentRevision: continued.meta.tokenSourceContentRevision,
  });
  assert.doesNotThrow(() => validateFamily('section-page', continued));

  for (const mutate of [
    (value) => { value.extra = true; },
    (value) => { value.entries.status = 1; },
    (value) => { value.entries.reason = 'not-allowed-when-available'; },
    (value) => { value.entries.tokenSourceSchemaVersion = '2.0.0'; },
    (value) => { value.page.returned = 0; },
    (value) => { value.page.remaining = 1; },
    (value) => { value.page.position = 4294967295; value.page.returned = 1; },
    (value) => { value.meta.catalogVersion = '1'.repeat(65); },
    (value) => { value.meta.catalogVersion = 'not-semver'; },
    (value) => { value.meta.artifactId = `muxui:token:${'a-'.repeat(130)}a`; },
    (value) => { value.page.remaining = 1; value.page.nextCursor = 'c1.e30.0000000000000000000000000000000000000000000000000000000000000000'; },
  ]) {
    const invalid = structuredClone(page);
    mutate(invalid);
    assert.throws(() => validateFamily('section-page', invalid), /MUXUI_SCHEMA_INVALID/);
  }

  const terminal = structuredClone(page);
  terminal.entries.items = [];
  terminal.page = {
    position: 4294967295,
    returned: 0,
    remaining: 0,
    nextCursor: null,
    entryTokens: 0,
    densePageBudget: 2048,
  };
  assert.doesNotThrow(() => validateFamily('section-page', terminal));

  const absent = structuredClone(page);
  absent.meta.section = 'source-crosswalk';
  absent.entries = {
    status: 'absent',
    reason: 'token-source-omits-source-crosswalk',
    tokenSourceSchemaVersion: '2.1.0',
    items: [],
  };
  absent.page = {
    position: 0,
    returned: 0,
    remaining: 0,
    nextCursor: null,
    entryTokens: 0,
    densePageBudget: 2048,
  };
  assert.doesNotThrow(() => validateFamily('section-page', absent));

  const sourceCrosswalk = structuredClone(page);
  sourceCrosswalk.meta.section = 'source-crosswalk';
  sourceCrosswalk.entries.items = [{
    occurrence: {
      ordinal: 1,
      file: '_base.css',
      selector: 'html',
      name: 'font-size',
      value: '100%',
    },
    disposition: 'reject',
    reason: 'This is an HTML root style, not a portable token declaration.',
    targets: {
      'web.html': 'rejected',
      'web.react': 'rejected',
      'native.ios': 'rejected',
      'native.android': 'rejected',
      'native.react-native-web': 'rejected',
    },
  }];
  sourceCrosswalk.page.entryTokens = countLexemes(sourceCrosswalk.entries.items[0]);
  assert.doesNotThrow(() => validateFamily('section-page', sourceCrosswalk));

  const ordinalTie = structuredClone(sourceCrosswalk);
  const tiedEntry = structuredClone(ordinalTie.entries.items[0]);
  tiedEntry.occurrence.name = '--muxui-font-size';
  tiedEntry.occurrence.value = '1rem';
  ordinalTie.entries.items = [ordinalTie.entries.items[0], tiedEntry]
    .sort((left, right) => {
      const leftBytes = canonicalJson(left);
      const rightBytes = canonicalJson(right);
      return leftBytes < rightBytes ? -1 : leftBytes > rightBytes ? 1 : 0;
    });
  ordinalTie.page.returned = ordinalTie.entries.items.length;
  ordinalTie.page.entryTokens = ordinalTie.entries.items.reduce(
    (total, entry) => total + countLexemes(entry),
    0,
  );
  assert.doesNotThrow(() => validateFamily('section-page', ordinalTie));
  const reversedOrdinalTie = structuredClone(ordinalTie);
  reversedOrdinalTie.entries.items.reverse();
  assert.throws(() => validateFamily('section-page', reversedOrdinalTie), /MUXUI_SCHEMA_INVALID/);
  const duplicateOrdinalTie = structuredClone(ordinalTie);
  duplicateOrdinalTie.entries.items[1] = structuredClone(duplicateOrdinalTie.entries.items[0]);
  duplicateOrdinalTie.page.entryTokens = duplicateOrdinalTie.entries.items.reduce(
    (total, entry) => total + countLexemes(entry),
    0,
  );
  assert.throws(() => validateFamily('section-page', duplicateOrdinalTie), /MUXUI_SCHEMA_INVALID/);

  for (const mutate of [
    (value) => { value.entries.items[0].muxuiTokenId = 'reference.color.black'; },
    (value) => { value.entries.items[0].occurrence.ordinal = 0; },
    (value) => { value.entries.items[0].targets['web.html'] = 'invented'; },
    (value) => { value.meta.section = 'tokens'; },
  ]) {
    const invalid = structuredClone(sourceCrosswalk);
    mutate(invalid);
    assert.throws(() => validateFamily('section-page', invalid), /MUXUI_SCHEMA_INVALID/);
  }

  const wrongCursorBinding = structuredClone(continued);
  wrongCursorBinding.meta.selectorDigest = `sha256:${'d'.repeat(64)}`;
  assert.throws(() => validateFamily('section-page', wrongCursorBinding), /MUXUI_SCHEMA_INVALID/);
  const tamperedCursor = structuredClone(continued);
  tamperedCursor.page.nextCursor = `${continued.page.nextCursor.slice(0, -1)}${continued.page.nextCursor.endsWith('0') ? '1' : '0'}`;
  assert.throws(() => validateFamily('section-page', tamperedCursor), /MUXUI_SCHEMA_INVALID/);
});

test('page budget profile grammar is closed and internally bounded', async () => {
  const profile = parseJsonStrict(await readFile(
    resolve(import.meta.dirname, '../../catalog/token-section-page-budget-profile.json'),
    'utf8',
  ));
  assert.doesNotThrow(() => validateFamily('token-section-page-budget-profile', profile));
  for (const mutate of [
    (value) => { value.unowned = true; },
    (value) => { value.cursorBindings.reverse(); },
    (value) => { value.maximumEntryTokens -= 1; },
    (value) => { value.defaultItemLimit = value.maximumItemLimit + 1; },
    (value) => { value.normalizedWorstCaseEnvelopeSha256 = 'not-a-digest'; },
    (value) => { value.id = 'muxui-token-section-page-budget-99-0-0'; },
    (value) => { value.queryApiVersion = '99.0.0'; },
  ]) {
    const invalid = structuredClone(profile);
    mutate(invalid);
    assert.throws(
      () => validateFamily('token-section-page-budget-profile', invalid),
      /MUXUI_SCHEMA_INVALID/,
    );
  }
});

test('E-G0.1-05: schema evolution and append-only response policy enforce declared effects', () => {
  assert.equal(classifySchemaChange('description-or-annotation').versionEffect, 'patch');
  assert.equal(classifySchemaChange('optional-stable-field').versionEffect, 'minor');
  assert.equal(classifySchemaChange('required-field').versionEffect, 'major');
  assert.equal(classifySchemaChange('field-removal').migration, 'deprecate-in-minor-remove-next-major');
  for (const inheritedChangeType of ['toString', 'constructor', '__proto__']) {
    assert.throws(
      () => classifySchemaChange(inheritedChangeType),
      expectCode('MUXUI_SCHEMA_VERSION_UNSUPPORTED'),
    );
  }
  assert.deepEqual(
    negotiateSchemaVersion('1.2.3', { minimum: '1.0.0', maximumExclusive: '2.0.0' }),
    { version: '1.2.3', compatibility: 'readable' },
  );
  assert.throws(
    () => negotiateSchemaVersion('2.0.0', { minimum: '1.0.0', maximumExclusive: '2.0.0' }),
    expectCode('MUXUI_SCHEMA_VERSION_UNSUPPORTED'),
  );
  assert.deepEqual(assertAppendOnlyErrorCodes(ERROR_CODES, [...ERROR_CODES, 'MUXUI_NEW_CODE']), [
    ...ERROR_CODES,
    'MUXUI_NEW_CODE',
  ]);
  assert.throws(
    () => assertAppendOnlyErrorCodes(ERROR_CODES, ERROR_CODES.slice(1)),
    expectCode('MUXUI_SCHEMA_VERSION_UNSUPPORTED'),
  );
});
