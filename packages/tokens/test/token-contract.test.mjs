import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { canonicalJson, parseJsonStrict } from '@muxui/schema';
import { compilePureTokenGraph, cssDeclaration, cssValue } from '../src/core.mjs';
import {
  TokenContractError,
  compileNativeTheme,
  compileTokenGraph,
  compileTokenRequirementSet,
  compileWebTheme,
  validateSourceCrosswalk,
  validateThemeForRequirementSet,
} from '../src/index.mjs';
import { consumeButtonStaticWebTransform } from '../../../tests/fixtures/g1.0/consumers/button-web.consumer.mjs';
import { consumeButtonStaticNativeTransform } from '../../../tests/fixtures/g1.0/consumers/button-native.consumer.mjs';

const source = parseJsonStrict(await readFile(
  new URL('../../../catalog/tokens/default-theme.json', import.meta.url),
  'utf8',
));
const recipe = {
  source: source.id,
  requirements: [
    { token: 'component.button.background', requirement: 'required' },
    { token: 'component.button.foreground', requirement: 'required' },
  ],
};

function expectCode(code, operation) {
  assert.throws(operation, (error) => error instanceof TokenContractError && error.code === code);
}

function contrastRatio(foreground, background) {
  const luminance = (hex) => {
    const channels = [0, 1, 2].map((index) => Number.parseInt(hex.slice(index * 2 + 1, index * 2 + 3), 16) / 255);
    return channels.reduce((total, channel, index) => {
      const linear = channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      return total + linear * [0.2126, 0.7152, 0.0722][index];
    }, 0);
  };
  const foregroundLuminance = luminance(foreground);
  const backgroundLuminance = luminance(background);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function crosswalkFixture() {
  const occurrences = [
    { ordinal: 1, file: '_color.css', selector: ':root', name: '--action-dark', value: '#1f2937' },
    { ordinal: 2, file: '_color.css', selector: '.dark', name: '--action-dark', value: '#1f2937' },
  ];
  const directTargets = {
    'web.html': 'direct',
    'web.react': 'direct',
    'native.ios': 'direct',
    'native.android': 'direct',
    'native.react-native-web': 'deferred',
  };
  const candidate = structuredClone(source);
  candidate.sourceCrosswalk = {
    baseline: {
      repository: 'reference/tokens',
      revision: 'a'.repeat(40),
      path: 'packages/tokens/tokens.json',
      sha256: `sha256:${'b'.repeat(64)}`,
      baseFontSizePx: 16,
      declarationOccurrences: 2,
      customPropertyOccurrences: 2,
      uniqueCustomPropertyNames: 1,
      nonCustomPropertyOccurrences: 0,
    },
    entries: occurrences.map((occurrence) => ({
      occurrence,
      disposition: 'adopt',
      muxuiTokenId: 'reference.color.neutral-90',
      groupId: 'source.action-dark-equivalence',
      reason: 'Both source occurrences are exactly the canonical dark action reference value.',
      targets: directTargets,
    })),
    groups: [{
      id: 'source.action-dark-equivalence',
      relationship: 'equivalent-source-values',
      muxuiTokenId: 'reference.color.neutral-90',
      members: occurrences.map(({ ordinal }) => ({ ordinal, role: 'equivalent-source-value' })),
    }],
  };
  return { candidate, occurrences: structuredClone(occurrences) };
}

function selectorCrosswalkFixture() {
  const occurrences = [
    { ordinal: 1, file: '_space.css', selector: ':root', name: '--space-m', value: '16px' },
    { ordinal: 2, file: '_space.css', selector: '@media (min-width: 48rem)', name: '--space-m', value: '24px' },
  ];
  const candidate = structuredClone(source);
  candidate.sourceCrosswalk = {
    baseline: {
      repository: 'reference/tokens', revision: 'a'.repeat(40), path: 'catalog/tokens/default-theme.json',
      sha256: `sha256:${'b'.repeat(64)}`, baseFontSizePx: 16, declarationOccurrences: 2,
      customPropertyOccurrences: 2, uniqueCustomPropertyNames: 1, nonCustomPropertyOccurrences: 0,
    },
    entries: [
      {
        occurrence: occurrences[0], disposition: 'adapt', muxuiTokenId: 'reference.dimension.space-xs',
        groupId: 'source.space-m-responsive', reason: 'The base value is portable.',
        targets: { 'web.html': 'direct', 'web.react': 'direct', 'native.ios': 'direct', 'native.android': 'direct', 'native.react-native-web': 'deferred' },
      },
      {
        occurrence: occurrences[1], disposition: 'defer', groupId: 'source.space-m-responsive',
        reason: 'The responsive selector remains deferred.',
        targets: { 'web.html': 'deferred', 'web.react': 'deferred', 'native.ios': 'deferred', 'native.android': 'deferred', 'native.react-native-web': 'deferred' },
      },
    ],
    groups: [{
      id: 'source.space-m-responsive', relationship: 'selector-variants',
      muxuiTokenId: 'reference.dimension.space-xs',
      members: [{ ordinal: 1, role: 'base' }, { ordinal: 2, role: 'web-responsive' }],
    }],
  };
  return { candidate, occurrences: structuredClone(occurrences) };
}

function modeCrosswalkFixture() {
  const occurrences = [
    { ordinal: 1, file: '_motion.css', selector: ':root', name: '--motion', value: '120ms' },
    { ordinal: 2, file: '_motion.css', selector: '@media (prefers-reduced-motion)', name: '--motion', value: '0ms' },
    { ordinal: 3, file: '_motion.css', selector: '[data-reduced-motion]', name: '--motion', value: '0ms' },
  ];
  const deferredTargets = { 'web.html': 'deferred', 'web.react': 'deferred', 'native.ios': 'deferred', 'native.android': 'deferred', 'native.react-native-web': 'deferred' };
  const candidate = structuredClone(source);
  candidate.sourceCrosswalk = {
    baseline: {
      repository: 'reference/tokens', revision: 'a'.repeat(40), path: 'catalog/tokens/default-theme.json',
      sha256: `sha256:${'b'.repeat(64)}`, baseFontSizePx: 16, declarationOccurrences: 3,
      customPropertyOccurrences: 3, uniqueCustomPropertyNames: 1, nonCustomPropertyOccurrences: 0,
    },
    entries: occurrences.map((occurrence) => ({
      occurrence, disposition: 'defer', groupId: 'source.motion-modes',
      reason: 'Motion variants remain deferred.', targets: deferredTargets,
    })),
    groups: [{
      id: 'source.motion-modes', relationship: 'mode-variants',
      members: [
        { ordinal: 1, role: 'default', mode: 'motion.full' },
        { ordinal: 2, role: 'reduced-system', mode: 'motion.reduced' },
        { ordinal: 3, role: 'reduced-explicit', mode: 'motion.reduced' },
      ],
    }],
  };
  return { candidate, occurrences: structuredClone(occurrences) };
}

function expectCrosswalkInvalid(value) {
  assert.throws(
    () => validateSourceCrosswalk(value.candidate, { baselineOccurrences: value.occurrences }),
    (error) => error instanceof TokenContractError && error.code.startsWith('MUXUI_TOKEN_CROSSWALK_'),
  );
}

test('source-crosswalk validation is optional and binds coverage when supplied', () => {
  const canonical = validateSourceCrosswalk(source);
  assert.deepEqual(canonical, { status: 'absent', digest: null, crosswalk: null });
  const { candidate, occurrences } = crosswalkFixture();
  const validated = validateSourceCrosswalk(candidate, { baselineOccurrences: occurrences });
  assert.equal(validated.status, 'available');
  assert.match(validated.digest, /^sha256:[a-f0-9]{64}$/u);
  assert.deepEqual(validated.crosswalk, candidate.sourceCrosswalk);

  for (const mutate of [
    (value) => { value.occurrences[1].value = '#000001'; },
    (value) => { value.candidate.sourceCrosswalk.entries[0].muxuiTokenId = 'semantic.action.background'; },
    (value) => { value.candidate.sourceCrosswalk.entries[1].groupId = 'source.other'; },
    (value) => { value.candidate.sourceCrosswalk.groups[0].members[1].role = 'base'; },
    (value) => { value.candidate.sourceCrosswalk.entries[0].targets['native.ios'] = 'rejected'; },
    (value) => { value.candidate.sourceCrosswalk.entries[1].occurrence.ordinal = 1; },
    (value) => { value.candidate.sourceCrosswalk.entries.pop(); },
    (value) => { value.candidate.sourceCrosswalk.entries.push(structuredClone(value.candidate.sourceCrosswalk.entries[1])); },
    (value) => { value.candidate.sourceCrosswalk.baseline.customPropertyOccurrences = 1; },
    (value) => { value.candidate.sourceCrosswalk.baseline.uniqueCustomPropertyNames = 3; },
    (value) => { value.candidate.sourceCrosswalk.entries[1].occurrence.value = '#000001'; value.occurrences[1].value = '#000001'; },
    (value) => { value.candidate.sourceCrosswalk.entries[1].disposition = 'adapt'; },
    (value) => { delete value.candidate.sourceCrosswalk.groups[0].muxuiTokenId; },
    (value) => { value.candidate.sourceCrosswalk.groups[0].muxuiTokenId = 'reference.color.neutral-5'; },
    (value) => { value.candidate.sourceCrosswalk.groups.push({ ...structuredClone(value.candidate.sourceCrosswalk.groups[0]), id: 'source.second' }); },
    (value) => { delete value.candidate.sourceCrosswalk.entries[0].groupId; delete value.candidate.sourceCrosswalk.entries[1].groupId; value.candidate.sourceCrosswalk.groups = []; },
  ]) {
    const invalid = crosswalkFixture();
    mutate(invalid);
    expectCrosswalkInvalid(invalid);
  }

  for (const fixture of [selectorCrosswalkFixture, modeCrosswalkFixture]) {
    const valid = fixture();
    assert.equal(validateSourceCrosswalk(valid.candidate, { baselineOccurrences: valid.occurrences }).status, 'available');
  }

  for (const mutate of [
    (value) => { value.candidate.sourceCrosswalk.groups[0].members[1].role = 'base'; },
    (value) => {
      value.candidate.sourceCrosswalk.entries[1].disposition = 'reject';
      for (const target of Object.keys(value.candidate.sourceCrosswalk.entries[1].targets)) {
        value.candidate.sourceCrosswalk.entries[1].targets[target] = 'rejected';
      }
    },
    (value) => { delete value.candidate.sourceCrosswalk.groups[0].muxuiTokenId; },
  ]) {
    const invalid = selectorCrosswalkFixture();
    mutate(invalid);
    expectCrosswalkInvalid(invalid);
  }

  for (const mutate of [
    (value) => { value.candidate.sourceCrosswalk.groups[0].members[1].role = 'default'; value.candidate.sourceCrosswalk.groups[0].members[1].mode = 'motion.full'; },
    (value) => { value.candidate.sourceCrosswalk.groups[0].members.pop(); value.candidate.sourceCrosswalk.entries.pop(); value.occurrences.pop(); value.candidate.sourceCrosswalk.baseline.declarationOccurrences = 2; value.candidate.sourceCrosswalk.baseline.customPropertyOccurrences = 2; },
    (value) => { value.candidate.sourceCrosswalk.groups[0].muxuiTokenId = 'reference.motion.not-a-token'; },
    (value) => {
      value.candidate.sourceCrosswalk.entries[1].disposition = 'reject';
      for (const target of Object.keys(value.candidate.sourceCrosswalk.entries[1].targets)) {
        value.candidate.sourceCrosswalk.entries[1].targets[target] = 'rejected';
      }
    },
  ]) {
    const invalid = modeCrosswalkFixture();
    mutate(invalid);
    expectCrosswalkInvalid(invalid);
  }

  const wrongGroupOrder = modeCrosswalkFixture();
  const extraOccurrences = [
    { ordinal: 4, file: '_weight.css', selector: ':root', name: '--weight', value: '400' },
    { ordinal: 5, file: '_weight.css', selector: '.regular', name: '--weight', value: '400' },
  ];
  wrongGroupOrder.occurrences.push(...structuredClone(extraOccurrences));
  wrongGroupOrder.candidate.sourceCrosswalk.baseline.declarationOccurrences = 5;
  wrongGroupOrder.candidate.sourceCrosswalk.baseline.customPropertyOccurrences = 5;
  wrongGroupOrder.candidate.sourceCrosswalk.baseline.uniqueCustomPropertyNames = 2;
  wrongGroupOrder.candidate.sourceCrosswalk.entries.push(...extraOccurrences.map((occurrence) => ({
    occurrence,
    disposition: 'adapt',
    muxuiTokenId: 'reference.dimension.space-xs',
    groupId: 'source.aaa-out-of-order',
    reason: 'Equivalent source values share one Core reference.',
    targets: { 'web.html': 'direct', 'web.react': 'direct', 'native.ios': 'direct', 'native.android': 'direct', 'native.react-native-web': 'deferred' },
  })));
  wrongGroupOrder.candidate.sourceCrosswalk.groups.push({
    id: 'source.aaa-out-of-order',
    relationship: 'equivalent-source-values',
    muxuiTokenId: 'reference.dimension.space-xs',
    members: [{ ordinal: 4, role: 'equivalent-source-value' }, { ordinal: 5, role: 'equivalent-source-value' }],
  });
  expectCrosswalkInvalid(wrongGroupOrder);
});

test('E-G1.0-01 rejects cycles, reverse layers, incompatible units, and overrides', () => {
  const cycle = structuredClone(source);
  cycle.tokens['semantic.test.a'] = {
    layer: 'semantic', type: 'color', unit: 'hex', meaning: 'Cycle A.', overridePolicy: 'fixed',
    alias: 'semantic.test.b', equivalence: 'semantic-equivalence',
  };
  cycle.tokens['semantic.test.b'] = {
    layer: 'semantic', type: 'color', unit: 'hex', meaning: 'Cycle B.', overridePolicy: 'fixed',
    alias: 'semantic.test.a', equivalence: 'semantic-equivalence',
  };
  expectCode('MUXUI_TOKEN_ALIAS_CYCLE', () => compileTokenGraph(cycle));

  const reverse = structuredClone(source);
  delete reverse.tokens['reference.color.neutral-90'].value;
  reverse.tokens['reference.color.neutral-90'].alias = 'semantic.action.background';
  expectCode('MUXUI_TOKEN_LAYER_DIRECTION', () => compileTokenGraph(reverse));

  const incompatible = structuredClone(source);
  incompatible.tokens['semantic.action.background'].unit = 'px';
  expectCode('MUXUI_TOKEN_TYPE_MISMATCH', () => compileTokenGraph(incompatible));

  const missingMixColor = structuredClone(source);
  missingMixColor.tokens['semantic.content.link'].modes['colorScheme.dark'].mix.color = 'semantic.color.color-75';
  expectCode('MUXUI_TOKEN_MIX_MISSING', () => compileTokenGraph(missingMixColor, { modes: { colorScheme: 'dark' } }));

  expectCode('MUXUI_TOKEN_OVERRIDE_UNAUTHORIZED', () => compileTokenGraph(source, {
    overrides: {
      'reference.color.neutral-90': { type: 'color', unit: 'hex', value: '#000000' },
    },
  }));
});

test('E-G1.0-02 web and native transforms retain canonical provenance without cross-target authority', () => {
  const web = compileWebTheme(source);
  const react = compileWebTheme(source);
  const ios = compileNativeTheme(source, { profile: 'native.ios' });
  const android = compileNativeTheme(source, { profile: 'native.android' });
  assert.equal(web.css, react.css);
  const expectedCounts = Object.fromEntries(['reference', 'semantic', 'component'].map((layer) => [layer, Object.values(source.tokens).filter((token) => token.layer === layer).length]));
  assert.equal((web.css.match(/^  --muxui-reference-[^:]+:/gmu) ?? []).length, expectedCounts.reference);
  assert.ok(Object.keys(ios.theme).filter((id) => id.startsWith('reference.')).length < expectedCounts.reference);
  assert.ok(Object.keys(ios.theme).filter((id) => id.startsWith('semantic.')).length <= expectedCounts.semantic);
  assert.ok(Object.keys(ios.theme).filter((id) => id.startsWith('component.')).length <= expectedCounts.component);
  assert.deepEqual(android.theme, ios.theme);
  assert.equal(Object.hasOwn(ios, 'css'), false);
  assert.equal(ios.provenance.digest, web.provenance.digest);
  assert.equal(android.provenance.digest, web.provenance.digest);
  assert.ok(Object.keys(ios.theme).length < Object.keys(source.tokens).length);
  assert.ok(ios.diagnostics.some(({ code }) => code === 'MUXUI_TOKEN_RELATIVE_ROOT_METRIC_REQUIRED'));
  assert.ok(ios.diagnostics.some(({ code }) => code === 'MUXUI_TOKEN_FORMULA_DEFERRED'));
  assert.equal(web.tokenContractVersion, source.tokenContractVersion);
  consumeButtonStaticWebTransform(web, { target: 'web.html' });
  consumeButtonStaticWebTransform(react, { target: 'web.react' });
  consumeButtonStaticNativeTransform(ios, { profile: 'native.ios' });
  consumeButtonStaticNativeTransform(android, { profile: 'native.android' });
  for (const profile of ['native.ios', 'native.android']) {
    for (const field of ['css', 'cssSource']) {
      expectCode('MUXUI_TOKEN_OPTIONS_INVALID', () => compileNativeTheme(source, {
        profile,
        [field]: ':root {}',
      }));
    }
  }
  expectCode('MUXUI_TOKEN_PROFILE_INVALID', () => compileNativeTheme(source, {
    profile: 'native.react-native-web',
  }));
});

test('default theme link and invalid semantic colors meet contrast in both color schemes', () => {
  const references = Object.fromEntries(
    Object.entries(source.tokens)
      .filter(([id]) => id.startsWith('reference.'))
      .map(([id, token]) => [id, token.value]),
  );
  const link = source.tokens['semantic.content.link'];
  const invalid = source.tokens['semantic.feedback.invalid'];
  assert.equal(link.alias, 'semantic.color.color-70');
  assert.deepEqual({ ...link.modes['colorScheme.dark'].mix }, {
    space: 'srgb', token: 'semantic.color.color-70', color: 'semantic.color.color-80', weight: 0.5,
  });
  assert.equal(invalid.alias, 'reference.color.error-60');
  assert.equal(invalid.modes['colorScheme.dark'].alias, 'reference.color.error-30');

  const light = compileTokenGraph(source);
  const dark = compileTokenGraph(source, { modes: { colorScheme: 'dark' } });
  // A mix of two tokens depends on both and keeps both var()s in CSS.
  assert.deepEqual(dark.dependencies['semantic.content.link'], ['semantic.color.color-70', 'semantic.color.color-80']);
  assert.equal(cssValue(dark.tokens['semantic.content.link']), 'color-mix(in srgb, var(--muxui-semantic-color-color-70) 50%, var(--muxui-semantic-color-color-80))');

  for (const [foreground, background] of [
    [light.tokens['semantic.content.link'].value, light.tokens['semantic.surface.canvas'].value],
    [dark.tokens['semantic.content.link'].value, dark.tokens['semantic.surface.canvas'].value],
    [light.tokens['semantic.feedback.invalid'].value, light.tokens['semantic.surface.canvas'].value],
    [dark.tokens['semantic.feedback.invalid'].value, dark.tokens['semantic.surface.canvas'].value],
  ]) {
    assert.ok(contrastRatio(foreground, background) >= 4.5, `${foreground} on ${background} lacks 4.5:1 contrast`);
  }
});

test('default theme motion scale removes Quick and preserves Fast (120ms) semantic roles', () => {
  assert.equal(Object.values(source.tokens).some((token) => Object.hasOwn(token, 'deprecation')), false);
  const durationScale = new Map([
    ['instant', 0], ['fast', 120], ['moderate', 180], ['slow', 300], ['deliberate', 500],
  ]);
  const prefix = 'reference.motion.duration-';
  const names = Object.keys(source.tokens)
    .filter((id) => id.startsWith(prefix))
    .map((id) => id.slice(prefix.length))
    .sort();
  assert.deepEqual(names, [...durationScale.keys()].sort());
  for (const [name, value] of durationScale) {
    assert.equal(source.tokens[`${prefix}${name}`].value, value);
  }

  const full = compileTokenGraph(source);
  const reduced = compileTokenGraph(source, { modes: { motion: 'reduced' } });
  for (const semantic of [
    'semantic.motion.feedback-duration',
    'semantic.motion.state-duration',
    'semantic.motion.exit-duration',
  ]) {
    assert.equal(source.tokens[semantic].alias, 'reference.motion.duration-fast');
    assert.equal(full.tokens[semantic].value, 120);
    assert.equal(reduced.tokens[semantic].value, 0);
  }
  assert.equal(source.tokens['semantic.motion.modal-enter-duration'].alias, 'reference.motion.duration-moderate');
  assert.equal(full.tokens['semantic.motion.modal-enter-duration'].value, 180);
  assert.equal(reduced.tokens['semantic.motion.modal-enter-duration'].value, 0);
});

const SPRING_ROLES = {
  interaction: { visualDuration: 'interaction-duration', settle: 350 },
  state: { visualDuration: 'state-duration', settle: 250 },
  dismiss: { visualDuration: 'exit-duration', settle: 250 },
  reveal: { visualDuration: 'reveal-duration', settle: 400 },
  'content-resize': { visualDuration: 'content-resize-duration', settle: 1050 },
  modal: { visualDuration: 'modal-enter-duration', settle: 400 },
  'modal-dismiss': { visualDuration: 'exit-duration', settle: 250 },
};

function cssDeclarations(css) {
  return new Map([...css.matchAll(/^ {2}(--[a-z0-9-]+): (.+);$/gmu)].map(([, name, value]) => [name, value]));
}

test('spring roles compose their own settle duration and linear() curve', () => {
  const declarations = cssDeclarations(compileWebTheme(source).css);
  for (const [role, { visualDuration, settle }] of Object.entries(SPRING_ROLES)) {
    const prefix = `--muxui-semantic-motion-${role}-transition`;
    // The shorthand composes its own public parts, which resolve to the spring pair.
    assert.equal(declarations.get(prefix), `var(${prefix}-duration) var(${prefix}-easing)`, role);
    assert.equal(declarations.get(`${prefix}-duration`), `var(${prefix}-spring-duration)`, role);
    // No role borrows another role's curve: each composite reads its own spring easing.
    assert.equal(declarations.get(`${prefix}-easing`), `var(${prefix}-spring-easing)`, role);
    assert.equal(declarations.get(`${prefix}-spring-duration`), `${settle}ms`, role);
    assert.match(declarations.get(`${prefix}-spring-easing`), /^linear\(0, .+, 1\)$/u, role);
    // The perceived duration and bounce stay for JavaScript springs.
    assert.equal(declarations.get(`${prefix}-spring-visual-duration`), `var(--muxui-semantic-motion-${visualDuration})`, role);
    assert.equal(declarations.get(`${prefix}-spring-bounce`), '0', role);
  }
  // Roles without a spring keep their authored duration and easing.
  assert.equal(
    declarations.get('--muxui-semantic-motion-progress-transition'),
    'var(--muxui-semantic-motion-progress-update-duration) var(--muxui-semantic-motion-progress-easing)',
  );
  // The perceived base durations are untouched.
  const graph = compileTokenGraph(source);
  assert.equal(graph.tokens['semantic.motion.interaction-duration'].value, 150);
  assert.equal(graph.tokens['semantic.motion.modal-enter-duration'].value, 180);
});

test('a spring transition token formats as its spring pair', () => {
  const graph = compileTokenGraph(source);
  assert.match(
    cssValue(graph.tokens['semantic.motion.state-transition']),
    /^250ms linear\(0, 0\.4615, 0\.8176, /u,
  );
  assert.equal(cssValue(graph.tokens['semantic.motion.progress-transition']), '300ms ease-in-out');
});

test('reduced motion zeroes the compiled settle where the duration role is Instant', () => {
  const reduced = cssDeclarations(compileWebTheme(source, { modes: { motion: 'reduced' } }).css);
  for (const role of ['state', 'dismiss', 'modal', 'modal-dismiss']) {
    const prefix = `--muxui-semantic-motion-${role}-transition`;
    assert.equal(reduced.get(`${prefix}-spring-duration`), '0ms', role);
    assert.equal(reduced.get(`${prefix}-spring-easing`), 'linear', role);
    assert.equal(reduced.get(`${prefix}-duration`), `var(${prefix}-spring-duration)`, role);
  }
  // Roles without a reduced branch keep their authored values, as before.
  assert.equal(reduced.get('--muxui-semantic-motion-interaction-transition-spring-duration'), '350ms');
});

test('motion compositions preserve references and regenerate spring CSS from theme overrides', () => {
  const defaultCss = compileWebTheme(source).css;
  assert.match(defaultCss, /--muxui-semantic-motion-interaction-transition-duration: var\(--muxui-semantic-motion-interaction-transition-spring-duration\);/u);
  assert.match(defaultCss, /--muxui-semantic-motion-interaction-transition-spring-duration: 350ms;/u);
  assert.match(defaultCss, /--muxui-semantic-motion-interaction-transition-spring-easing: linear\(0, 0\.3049/u);
  const overriddenCss = compileWebTheme(source, {
    overrides: {
      'semantic.motion.interaction-duration': { type: 'duration', unit: 'ms', value: 200 },
    },
  }).css;
  // A retimed perceived duration regenerates the settle pair the composite follows.
  assert.match(overriddenCss, /--muxui-semantic-motion-interaction-transition-spring-duration: 400ms;/u);
  assert.match(overriddenCss, /--muxui-semantic-motion-interaction-transition-duration: var\(--muxui-semantic-motion-interaction-transition-spring-duration\);/u);
  const reduced = compileWebTheme(source, { modes: { motion: 'reduced' } }).css;
  assert.match(reduced, /--muxui-semantic-motion-state-transition-duration: var\(--muxui-semantic-motion-state-transition-spring-duration\);/u);
  assert.match(reduced, /--muxui-semantic-motion-state-transition-spring-duration: 0ms;/u);
  assert.throws(() => compileWebTheme(source, {
    overrides: {
      'semantic.motion.interaction-transition': {
        type: 'transition',
        unit: 'structured',
        value: {
          kind: 'transition',
          duration: 'semantic.motion.state-duration',
          spring: { kind: 'time', visualDuration: 'semantic.motion.state-duration', bounce: 0 },
        },
      },
    },
  }), /MUXUI_TOKEN_MOTION_TRANSITION_TOPOLOGY/u);
  const native = compileNativeTheme(source, { profile: 'native.ios' });
  assert.ok(native.diagnostics.some(({ id, code }) => id === 'semantic.motion.interaction-transition' && code === 'MUXUI_TOKEN_TRANSITION_NATIVE_DEFERRED'));
});

test('modal transition overrides from the previous contract are rejected with a clear diagnostic', () => {
  assert.equal(source.tokenContractVersion, '9.0.0');
  for (const [id, visualDuration] of [
    ['semantic.motion.modal-transition', 'semantic.motion.modal-enter-duration'],
    ['semantic.motion.modal-dismiss-transition', 'semantic.motion.exit-duration'],
  ]) {
    const previous = { type: 'transition', unit: 'structured', value: { kind: 'transition', duration: visualDuration, easing: 'semantic.motion.modal-easing' } };
    assert.throws(
      () => compileWebTheme(source, { overrides: { [id]: previous } }),
      (error) => error instanceof TokenContractError
        && error.code === 'MUXUI_TOKEN_MOTION_TRANSITION_TOPOLOGY'
        && error.message.includes('declares a spring')
        && error.message.includes(visualDuration)
        && error.details.visualDuration === visualDuration,
      id,
    );
    const current = { ...previous, value: { kind: 'transition', duration: visualDuration, spring: { kind: 'time', visualDuration, bounce: 0.2 } } };
    assert.doesNotThrow(() => compileWebTheme(source, { overrides: { [id]: current } }), id);
  }
});

test('a spring transition names no easing and a transition without a spring still must', () => {
  const candidate = structuredClone(source);
  const springOnly = {
    layer: 'semantic',
    type: 'transition',
    unit: 'structured',
    meaning: 'Spring-only transition.',
    overridePolicy: 'theme',
    value: {
      kind: 'transition',
      duration: 'semantic.motion.state-duration',
      spring: { kind: 'time', visualDuration: 'semantic.motion.reveal-duration', bounce: 0.1 },
    },
  };
  candidate.tokens['semantic.motion.test-spring-transition'] = springOnly;
  const graph = compileTokenGraph(candidate);
  const resolved = graph.tokens['semantic.motion.test-spring-transition'];
  assert.equal(Object.hasOwn(resolved.value, 'easing'), false);
  assert.deepEqual(graph.dependencies['semantic.motion.test-spring-transition'], ['semantic.motion.state-duration', 'semantic.motion.reveal-duration']);
  const declarations = cssDeclarations(cssDeclaration(resolved, graph.dependencies));
  const prefix = '--muxui-semantic-motion-test-spring-transition';
  assert.equal(declarations.get(prefix), `var(${prefix}-duration) var(${prefix}-easing)`);
  assert.equal(declarations.get(`${prefix}-easing`), `var(${prefix}-spring-easing)`);
  assert.equal(declarations.get(`${prefix}-spring-visual-duration`), 'var(--muxui-semantic-motion-reveal-duration)');
  assert.match(cssValue(resolved), /^\d+ms linear\(0, /u);

  // A record with both, or with neither, fails the source schema and the compiler's own validator.
  const withEasing = structuredClone(candidate);
  withEasing.tokens['semantic.motion.test-spring-transition'].value.easing = 'semantic.motion.progress-easing';
  const withoutEither = structuredClone(candidate);
  delete withoutEither.tokens['semantic.motion.test-spring-transition'].value.spring;
  for (const invalid of [withEasing, withoutEither]) {
    assert.throws(() => compileTokenGraph(invalid), /MUXUI_SCHEMA_INVALID/u);
    assert.throws(() => compilePureTokenGraph(invalid), /MUXUI_TOKEN_MOTION_TRANSITION_INVALID/u);
  }
  expectCode('MUXUI_TOKEN_MOTION_TRANSITION_INVALID', () => compileWebTheme(source, {
    overrides: {
      'semantic.motion.reveal-transition': {
        type: 'transition',
        unit: 'structured',
        value: {
          kind: 'transition',
          duration: 'semantic.motion.reveal-duration',
          easing: 'semantic.motion.progress-easing',
          spring: { kind: 'time', visualDuration: 'semantic.motion.reveal-duration', bounce: 0 },
        },
      },
    },
  }));
});

test('removed motion easing tokens are undeclared, so a theme cannot override them', () => {
  for (const id of ['semantic.motion.reveal-easing', 'semantic.motion.dismiss-easing', 'semantic.motion.modal-easing']) {
    assert.equal(Object.hasOwn(source.tokens, id), false, id);
    expectCode('MUXUI_TOKEN_OVERRIDE_UNKNOWN', () => compileWebTheme(source, {
      overrides: { [id]: { type: 'easing', unit: 'structured', value: { kind: 'keyword', value: 'linear' } } },
    }));
  }
  // interaction-easing stays: progress consumers read it directly.
  assert.doesNotThrow(() => compileWebTheme(source, {
    overrides: { 'semantic.motion.interaction-easing': { type: 'easing', unit: 'structured', value: { kind: 'keyword', value: 'linear' } } },
  }));
});

test('transition overrides follow selected mode and alias target topology', () => {
  const candidate = structuredClone(source);
  candidate.tokens['semantic.motion.test-target'] = {
    layer: 'semantic',
    type: 'transition',
    unit: 'structured',
    meaning: 'Transition topology target.',
    overridePolicy: 'theme',
    value: {
      kind: 'transition',
      duration: 'semantic.motion.state-duration',
      spring: { kind: 'time', visualDuration: 'semantic.motion.state-duration', bounce: 0 },
    },
  };
  candidate.tokens['semantic.motion.test-target'].modes = {
    'motion.reduced': {
      value: {
        kind: 'transition',
        duration: 'reference.motion.duration-instant',
        spring: { kind: 'time', visualDuration: 'reference.motion.duration-instant', bounce: 0 },
      },
    },
  };
  candidate.tokens['semantic.motion.test-alias'] = {
    layer: 'semantic',
    type: 'transition',
    unit: 'structured',
    meaning: 'Transition topology alias.',
    overridePolicy: 'theme',
    alias: 'semantic.motion.test-target',
    equivalence: 'semantic-equivalence',
  };
  const fullOverride = {
    type: 'transition',
    unit: 'structured',
    value: {
      kind: 'transition',
      duration: 'semantic.motion.state-duration',
      spring: { kind: 'time', visualDuration: 'semantic.motion.state-duration', bounce: 0.2 },
    },
  };
  assert.doesNotThrow(() => compileTokenGraph(candidate, {
    overrides: { 'semantic.motion.test-alias': fullOverride },
  }));
  const reducedOverride = structuredClone(fullOverride);
  reducedOverride.value.duration = 'reference.motion.duration-instant';
  reducedOverride.value.spring.visualDuration = 'reference.motion.duration-instant';
  assert.doesNotThrow(() => compileTokenGraph(candidate, {
    modes: { motion: 'reduced' },
    overrides: { 'semantic.motion.test-alias': reducedOverride },
  }));
  assert.throws(() => compileTokenGraph(candidate, {
    modes: { motion: 'reduced' },
    overrides: { 'semantic.motion.test-alias': fullOverride },
  }), /MUXUI_TOKEN_MOTION_TRANSITION_TOPOLOGY/u);
});

test('transition references cannot point forward across token layers', () => {
  const candidate = structuredClone(source);
  candidate.tokens['component.motion.forward-duration'] = {
    layer: 'component',
    type: 'duration',
    unit: 'ms',
    meaning: 'Forward transition duration.',
    overridePolicy: 'theme',
    value: 120,
  };
  candidate.tokens['semantic.motion.forward-transition'] = {
    layer: 'semantic',
    type: 'transition',
    unit: 'structured',
    meaning: 'Invalid forward transition.',
    overridePolicy: 'theme',
    value: {
      kind: 'transition',
      duration: 'component.motion.forward-duration',
      easing: 'semantic.motion.interaction-easing',
    },
  };
  expectCode('MUXUI_TOKEN_LAYER_DIRECTION', () => compileTokenGraph(candidate));
});

test('default theme color modes preserve canonical shade positions', () => {
  const dark = compileTokenGraph(source, { modes: { colorScheme: 'dark' } });
  const namedShades = [5, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  for (const shade of namedShades) {
    assert.equal(
      source.tokens[`semantic.color.color-${shade}`].modes['colorScheme.dark'].alias,
      `reference.color.brand-${namedShades[namedShades.length - 1 - namedShades.indexOf(shade)]}`,
    );
  }
  const neutralShades = [5, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 40, 50, 60, 70, 80, 82, 84, 86, 88, 90, 92, 94, 96, 98, 100];
  assert.deepEqual({ ...source.tokens['semantic.color.neutral-5'].modes['colorScheme.dark'].mix }, {
    space: 'srgb', token: 'semantic.color.neutral-10', color: '#000000', weight: 0.85,
  });
  for (const shade of neutralShades.slice(1)) {
    const target = `semantic.color.neutral-default-${110 - shade}`;
    assert.equal(source.tokens[`semantic.color.neutral-${shade}`].modes['colorScheme.dark'].alias, target);
    assert.equal(dark.tokens[`semantic.color.neutral-${shade}`].value, dark.tokens[target].value);
  }
  assert.equal(dark.tokens['semantic.color.neutral-5'].value, '#0e0e0d');
});

test('the translucent hover surface matches the former neutral-14 on the page and follows a raised surface', () => {
  const channels = (hex) => [1, 3, 5, 7].map((offset) => (hex.length > offset ? Number.parseInt(hex.slice(offset, offset + 2), 16) : 255));
  const over = ([r, g, b, a], ground) => [r, g, b].map((channel, index) => channel * (a / 255) + ground[index] * (1 - a / 255));
  for (const colorScheme of ['light', 'dark']) {
    const { tokens } = compileTokenGraph(source, { modes: { colorScheme } });
    const value = (id) => channels(tokens[id].value);
    const hover = value('semantic.surface.hover');
    assert.ok(hover[3] < 255, `${colorScheme}: surface.hover is translucent`);
    const onPage = over(hover, value('semantic.surface.background'));
    const former = value('semantic.color.neutral-14');
    for (const [index, channel] of onPage.entries()) {
      assert.ok(Math.abs(channel - former[index]) <= 1, `${colorScheme}: hover over surface.background is within 1/255 of neutral-14 (${onPage} vs ${former})`);
    }
    // Raised is itself a translucent layer, so it is painted on the page first.
    const onRaised = over(hover, over(value('semantic.surface.raised'), value('semantic.surface.background')));
    assert.notDeepEqual(onRaised.map(Math.round), onPage.map(Math.round), `${colorScheme}: hover over surface.raised tints the raised surface`);
  }
});

test('changing source identity changes provenance while preserving renderer output', () => {
  const decision0004 = structuredClone(source);
  decision0004.id = 'muxui:token:button-minimum';
  const beforeWeb = compileWebTheme(decision0004);
  const afterWeb = compileWebTheme(source);
  const beforeIos = compileNativeTheme(decision0004, { profile: 'native.ios' });
  const beforeAndroid = compileNativeTheme(decision0004, { profile: 'native.android' });
  const afterIos = compileNativeTheme(source, { profile: 'native.ios' });
  const afterAndroid = compileNativeTheme(source, { profile: 'native.android' });
  assert.equal(beforeWeb.css, afterWeb.css);
  assert.equal(canonicalJson(beforeIos.theme), canonicalJson(afterIos.theme));
  assert.equal(canonicalJson(beforeAndroid.theme), canonicalJson(afterAndroid.theme));
  assert.equal(Object.hasOwn(beforeIos, 'css'), false);
  assert.equal(Object.hasOwn(afterIos, 'css'), false);
  assert.equal(Object.hasOwn(beforeAndroid, 'css'), false);
  assert.equal(Object.hasOwn(afterAndroid, 'css'), false);
  assert.notEqual(beforeWeb.provenance.digest, afterWeb.provenance.digest);
  assert.notEqual(beforeIos.provenance.digest, afterIos.provenance.digest);
  assert.notEqual(beforeAndroid.provenance.digest, afterAndroid.provenance.digest);
  assert.equal(beforeWeb.tokenContractVersion, afterWeb.tokenContractVersion);
  assert.equal(beforeIos.tokenContractVersion, afterIos.tokenContractVersion);
  assert.equal(beforeAndroid.tokenContractVersion, afterAndroid.tokenContractVersion);
});

test('E-G1.0-03 missing required tokens fail per profile and exact proved fallbacks diagnose use', () => {
  for (const profile of ['web.html', 'web.react', 'native.ios', 'native.android']) {
    const set = compileTokenRequirementSet({ source, recipe, bindingId: 'button', profile });
    expectCode('MUXUI_TOKEN_REQUIRED_MISSING', () => validateThemeForRequirementSet({
      requirementSet: set,
      values: {},
    }));
  }

  const fallbackRecipe = structuredClone(recipe);
  fallbackRecipe.requirements[0].fallback = {
    kind: 'value',
    profiles: ['web.html'],
    evidenceIds: ['E-G1.0-03'],
    type: 'color',
    unit: 'hex',
    value: '#000000',
  };
  const set = compileTokenRequirementSet({
    source,
    recipe: fallbackRecipe,
    bindingId: 'web.html',
    profile: 'web.html',
  });
  const result = validateThemeForRequirementSet({
    requirementSet: set,
    values: { 'component.button.foreground': '#ffffff' },
  });
  assert.equal(result.diagnostics[0].code, 'MUXUI_TOKEN_FALLBACK_USED');
  assert.equal(result.diagnostics[0].profile, 'web.html');

  const otherProfile = compileTokenRequirementSet({
    source,
    recipe: fallbackRecipe,
    bindingId: 'web.react',
    profile: 'web.react',
  });
  expectCode('MUXUI_TOKEN_REQUIRED_MISSING', () => validateThemeForRequirementSet({
    requirementSet: otherProfile,
    values: { 'component.button.foreground': '#ffffff' },
  }));

  const tokenFallbackRecipe = structuredClone(recipe);
  tokenFallbackRecipe.requirements[0].fallback = {
    kind: 'token',
    profiles: ['web.html'],
    evidenceIds: ['E-G1.0-03'],
    token: 'semantic.action.background',
  };
  const tokenFallbackSet = compileTokenRequirementSet({
    source,
    recipe: tokenFallbackRecipe,
    bindingId: 'web.html',
    profile: 'web.html',
  });
  assert.ok(tokenFallbackSet.closure.some(({ token }) => token === 'semantic.action.background'));
  expectCode('MUXUI_TOKEN_REQUIRED_MISSING', () => validateThemeForRequirementSet({
    requirementSet: tokenFallbackSet,
    values: { 'component.button.foreground': '#ffffff' },
  }));
  assert.equal(validateThemeForRequirementSet({
    requirementSet: tokenFallbackSet,
    values: {
      'component.button.foreground': '#ffffff',
      'semantic.action.background': '#000000',
    },
  }).diagnostics[0].code, 'MUXUI_TOKEN_FALLBACK_USED');
});

test('E-G1.0-04 requirement digests track exact semantic closure only', () => {
  const base = compileTokenRequirementSet({ source, recipe, bindingId: 'web.html', profile: 'web.html' });
  const unrelated = structuredClone(source);
  unrelated.tokens['semantic.unrelated.value'] = {
    layer: 'semantic', type: 'string', unit: 'string', meaning: 'Unrelated value.',
    overridePolicy: 'theme', value: 'unrelated',
  };
  const unrelatedSet = compileTokenRequirementSet({
    source: unrelated, recipe, bindingId: 'web.html', profile: 'web.html',
  });
  assert.equal(unrelatedSet.digest, base.digest);
  assert.notEqual(unrelatedSet.sourceRevision, base.sourceRevision);

  const dependency = structuredClone(source);
  dependency.tokens['reference.color.brand-60'].value = '#000001';
  const dependencySet = compileTokenRequirementSet({
    source: dependency, recipe, bindingId: 'web.html', profile: 'web.html',
  });
  assert.notEqual(dependencySet.digest, base.digest);
});

// What each component's code reads from the motion tokens, per its record: a bounce change on a consumed spring role, or an edit to a
// consumed spinner token, must move the requirement digest, and a change to any other spring or spinner token must not. IconButton spins
// Button's pending spinner, so it reads the Button spring and every spinner token.
const SPINNER_EDITS = {
  'semantic.motion.progress-spin-duration': (token) => { token.value += 100; },
  'semantic.motion.progress-sweep-duration': (token) => { token.value += 100; },
  'semantic.motion.progress-easing': (token) => { token.value = { kind: 'keyword', value: 'linear' }; },
  'semantic.motion.constant-easing': (token) => { token.alias = 'reference.motion.easing-standard'; },
};
const MOTION_CONSUMERS = {
  tooltip: { springs: ['dismiss', 'reveal'], spinner: [] },
  button: { springs: ['interaction'], spinner: Object.keys(SPINNER_EDITS) },
  'icon-button': { springs: ['interaction'], spinner: Object.keys(SPINNER_EDITS) },
  'alert-dialog': { springs: ['interaction', 'modal', 'modal-dismiss'], spinner: [] },
  disclosure: { springs: ['content-resize', 'dismiss', 'interaction', 'reveal', 'state'], spinner: [] },
};

test('a component record lists the motion tokens it consumes, so a change to one moves its digest', async () => {
  for (const [slug, { springs, spinner }] of Object.entries(MOTION_CONSUMERS)) {
    const artifact = parseJsonStrict(await readFile(
      new URL(`../../../catalog/components/${slug}/artifact.json`, import.meta.url),
      'utf8',
    ));
    const recipe = artifact.bindings['web.react'].tokenRecipe;
    const digestFor = (candidate) => compileTokenRequirementSet({
      source: candidate, recipe, bindingId: 'web.react', profile: 'web.react',
    }).digest;
    const edited = (tokenId, edit) => {
      const candidate = structuredClone(source);
      edit(candidate.tokens[tokenId]);
      return candidate;
    };
    assert.deepEqual(
      recipe.requirements.map(({ token }) => token).filter((token) => token.startsWith('semantic.motion.')).sort(),
      [...springs.map((role) => `semantic.motion.${role}-transition`), ...spinner].sort(),
      slug,
    );
    const base = digestFor(source);
    for (const role of Object.keys(SPRING_ROLES)) {
      const moved = digestFor(edited(`semantic.motion.${role}-transition`, (token) => { token.value.spring.bounce = 0.3; })) !== base;
      assert.equal(moved, springs.includes(role), `${slug}: ${role} spring ${springs.includes(role) ? 'moves' : 'leaves'} the digest`);
    }
    for (const [tokenId, edit] of Object.entries(SPINNER_EDITS)) {
      const moved = digestFor(edited(tokenId, edit)) !== base;
      assert.equal(moved, spinner.includes(tokenId), `${slug}: ${tokenId} ${spinner.includes(tokenId) ? 'moves' : 'leaves'} the digest`);
    }
  }
});

test('E-G1.0-06 static mode output works while runtime switching remains unavailable', () => {
  const light = compileWebTheme(source);
  const dark = compileWebTheme(source, { modes: { colorScheme: 'dark' } });
  const reduced = compileNativeTheme(source, {
    profile: 'native.ios',
    modes: { motion: 'reduced' },
  });
  assert.notEqual(light.css, dark.css);
  assert.equal(light.runtimeSwitching, false);
  assert.equal(reduced.runtimeSwitching, false);
  assert.equal(reduced.theme['semantic.motion.feedback-duration'].value, 0);
  assert.equal(source.theme.runtimeSwitching, 'unavailable');
});
