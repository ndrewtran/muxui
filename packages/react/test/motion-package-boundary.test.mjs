import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { build } from 'vite';
import test from 'node:test';

const repositoryRoot = resolve(import.meta.dirname, '../../..');
const publicEntry = resolve(repositoryRoot, 'packages/react/generated/index.mjs');
const externalRuntime = (id) => (
  ['react', 'react-dom', 'react-aria-components', '@internationalized/date', 'lucide-react'].includes(id)
  || id.startsWith('lucide-react/')
);

const motionModulePattern = /node_modules\/\.pnpm\/(?:motion|framer-motion|motion-dom|motion-utils)@/u;

function retainedModuleSummary(entries) {
  const renderedBytes = entries.reduce((total, [, module]) => total + module.renderedLength, 0);
  return `${entries.length} modules / ${renderedBytes} rendered bytes`;
}

function outputChunks(result) {
  const output = Array.isArray(result) ? result : result.output;
  return output.filter((entry) => entry.type === 'chunk');
}

async function bundlePublicExport(exportName, directory) {
  const entry = join(directory, `${exportName}.mjs`);
  await writeFile(entry, `import { ${exportName} } from ${JSON.stringify(publicEntry)};\nexport { ${exportName} };\n`);
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    root: directory,
    build: {
      write: false,
      rollupOptions: {
        input: entry,
        external: externalRuntime,
        preserveEntrySignatures: 'strict',
        output: { format: 'es' },
      },
    },
  });
  const chunks = outputChunks(result);
  assert.equal(chunks.length, 1, `${exportName} bundle emits one entry chunk`);
  assert.ok(chunks[0].exports.includes(exportName), `${exportName} remains a public bundle export`);
  assert.ok(chunks[0].modules, `${exportName} exposes Rollup module retention metadata`);
  return chunks[0];
}

// Button is covered by release-prepare's packed tree-shaking check, which forbids motion and every package outside its closure.
for (const exportName of ['TextField']) {
  test(`public ${exportName} bundle excludes the private motion edge`, async () => {
    const directory = await mkdtemp(join(tmpdir(), `muxui-motion-public-${exportName.toLowerCase()}-`));
    try {
      const chunk = await bundlePublicExport(exportName, directory);
      const retainedMotionModules = Object.entries(chunk.modules)
        .filter(([id, module]) => motionModulePattern.test(id) && module.renderedLength > 0);
      assert.equal(
        retainedMotionModules.length,
        0,
        `${exportName} does not retain the bundled motion dependency closure (${retainedModuleSummary(retainedMotionModules)})`,
      );
      assert.doesNotMatch(chunk.code, /(?:motion\/react|framer-motion|motion-dom|motion-utils)/u, `${exportName} output has no motion runtime code`);
      assert.ok(Object.entries(chunk.modules).every(([id, module]) => !/node_modules\/\.pnpm\/(?:shiki|@shikijs\+)/u.test(id) || module.renderedLength === 0), `${exportName} excludes Shiki modules`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test('public Switch bundle retains its required private motion edge', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'muxui-motion-public-switch-'));
  try {
    const chunk = await bundlePublicExport('Switch', directory);
    const retainedMotionModules = Object.entries(chunk.modules)
      .filter(([id, module]) => motionModulePattern.test(id) && module.renderedLength > 0);
    assert.ok(
      retainedMotionModules.length > 0,
      'Switch retains the bundled motion dependency closure required by its interaction feedback',
    );
    assert.match(chunk.code, /\banimate\b/u, 'Switch bundle includes the motion runtime call');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

for (const file of ['radio-motion.mjs', 'calendar-selection-motion.mjs']) {
  test(`${file} imports Motion from motion/react-sync`, async () => {
    const source = await readFile(resolve(repositoryRoot, 'packages/react/src', file), 'utf8');
    const reason = 'motion/react fetches layout code lazily, so a first selection change could arrive before it and not animate';
    assert.match(source, /from 'motion\/react-sync';/u, `${file}: ${reason}`);
    assert.doesNotMatch(source, /from 'motion\/react';/u, `${file}: ${reason}`);
  });
}

// Shiki stays bundled here (only the runtime packages above are external), so its engine and grammars are seen to stay
// behind dynamic chunks.
test('CodeBlock bundle keeps Shiki engine and grammars behind dynamic chunks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'muxui-code-block-bundle-'));
  try {
    const entry = join(directory, 'entry.mjs');
    await writeFile(entry, `export { CodeBlock } from ${JSON.stringify(publicEntry)};\n`);
    const result = await build({ configFile: false, logLevel: 'silent', root: directory, build: { write: false, rollupOptions: {
      input: entry, external: externalRuntime, preserveEntrySignatures: 'strict', output: { format: 'es' },
    } } });
    const chunks = outputChunks(result);
    const initial = chunks.find((chunk) => chunk.isEntry);
    assert.ok(initial.exports.includes('CodeBlock'));
    const shikiModules = (chunk) => Object.entries(chunk.modules).filter(([id, module]) => /node_modules\/\.pnpm\/(?:shiki|@shikijs\+)/u.test(id) && module.renderedLength > 0);
    assert.equal(shikiModules(initial).length, 0);
    assert.ok(initial.dynamicImports.length > 0);
    assert.ok(chunks.some((chunk) => chunk !== initial && shikiModules(chunk).some(([id]) => /engine-oniguruma/u.test(id))));
    assert.ok(chunks.some((chunk) => chunk !== initial && shikiModules(chunk).some(([id]) => /langs.*typescript/u.test(id))));
    assert.ok(chunks.flatMap(shikiModules).every(([id]) => !/\/shiki\/dist\/bundle-full/u.test(id)));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
