/*
 * Figma component export CLI. Measures every recorded family in headless
 * Chrome, runs the mode-consistency audit, compiles the component spec, and
 * prints the coverage report or the batch plan, or writes applier scripts.
 * Nothing touches Figma.
 *
 * `plan` and `batch` build scripts, which run only in one sandbox file: they
 * need its key in MUXUI_FIGMA_SANDBOX_FILE_KEY (never committed; the library
 * file's key must never be used or written in this repository). `batch`
 * writes `muxui-figma-batch-<n>.js` for batch n, or for every batch, into a
 * new temporary folder or the `--out` folder, which must be outside the
 * repository, and prints the folder.
 *
 *   pnpm --filter @muxui/figma figma:components report
 *   pnpm --filter @muxui/figma figma:components plan
 *   pnpm --filter @muxui/figma figma:components batch <n|all> [--out <folder>]
 *   pnpm --filter @muxui/figma figma:components parity [<family>...]
 *
 * `parity` prints, one per line, every structure and value difference with
 * the library snapshot that no exception excuses, in the exceptions files'
 * shape (fill in the reason), then the sets whose default variant could not
 * be measured. It needs no sandbox key.
 *
 * Requires `pnpm generate --package @muxui/react` and Chrome (or
 * MUXUI_CHROME_EXECUTABLE), as the React browser tests do.
 */
import { readFile } from 'node:fs/promises';
import { anatomies } from './anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from './anatomy.mjs';
import { assertModeConsistency, auditSummary } from './audit.mjs';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { planComponentBatches, writeBatchScripts } from './batches.mjs';
import { LIBRARY_EXCEPTIONS } from './library-exceptions/index.mjs';
import { applyExceptions, compareStructure, structureFromSets } from './library-snapshot.mjs';
import { compareValues, defaultVariantValues } from './library-values.mjs';
import { loadTokenSource, measureFamilies } from './measure.mjs';
import { bindingCoverageErrors, compileComponentSpec } from './spec.mjs';

const usage = 'usage: figma:components report | plan | batch <n|all> [--out <folder>] | parity [<family>...]';
const [command = 'report', argument, flag, out] = process.argv.slice(2);
if (command === 'parity') {
  const families = process.argv.slice(3);
  const resolvedSets = [];
  for (const anatomy of anatomies.filter(({ family }) => !families.length || families.includes(family))) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const snapshot = JSON.parse(await readFile(new URL('../test/fixtures/library-structure.json', import.meta.url), 'utf8'));
  const { plan, failures } = await defaultVariantValues(resolvedSets);
  const differences = [...compareStructure(structureFromSets(resolvedSets), snapshot), ...compareValues(plan, snapshot)];
  for (const difference of applyExceptions(differences, LIBRARY_EXCEPTIONS).remaining) console.log(`${JSON.stringify({ ...difference, reason: '', issue: 534 })},`);
  for (const [family, errors] of Object.entries(failures)) console.error(`${family} cannot be measured:\n  ${errors.join('\n  ')}`);
  process.exit(Object.keys(failures).length ? 1 : 0);
}
if (!['report', 'plan', 'batch'].includes(command) || (flag !== undefined && (flag !== '--out' || !out))) {
  console.error(usage);
  process.exit(2);
}
const fileKey = process.env.MUXUI_FIGMA_SANDBOX_FILE_KEY;
if (command !== 'report' && !/^[A-Za-z0-9]{8,64}$/u.test(fileKey ?? '')) {
  console.error('MUXUI_FIGMA_SANDBOX_FILE_KEY must be the sandbox file\'s key (letters and digits): scripts are built only for that file');
  process.exit(2);
}

const resolvedSets = [];
for (const anatomy of anatomies) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
const measurements = await measureFamilies(resolvedSets);
try {
  assertModeConsistency(measurements);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const { source } = await loadTokenSource();
const exported = compileFigmaExport({ source });
const spec = compileComponentSpec({ resolvedSets, measurements, source, exported });
const unbound = bindingCoverageErrors(spec);
if (unbound.length) {
  console.error(`MUXUI_FIGMA_BINDING_COVERAGE: ${unbound.length} painted fields are unbound\n${JSON.stringify(unbound, null, 2)}`);
  process.exit(1);
}

if (command === 'report') {
  console.log(JSON.stringify({ provenance: spec.provenance, audit: auditSummary(measurements), coverage: spec.coverage }, null, 2));
} else {
  const batches = planComponentBatches(spec, { exported, fileKey });
  if (command === 'plan') {
    console.log(JSON.stringify({ provenance: spec.provenance, batches: batches.map(({ script, ...batch }) => batch) }, null, 2));
  } else {
    const selected = argument === 'all' ? batches : batches.filter(({ batch }) => String(batch) === argument);
    if (!selected.length) {
      console.error(`batch must be 1..${batches.length} or all\n${usage}`);
      process.exit(2);
    }
    console.log(await writeBatchScripts(selected, { out }));
  }
}
