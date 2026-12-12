/*
 * Figma component export CLI. Measures every recorded family in headless
 * Chrome, compiles the component spec (which fails on a property that
 * differs by mode where no one variable and no library exception carries
 * it, on a `modeConsistency` exception whose named variant has no refusal it
 * pins, which value parity tells only for the variants it measures, and on
 * an unbound paint; `report` also fails on a literal size more than 1 px from
 * React's, which `plan` and `batch` only warn of), and prints the coverage report or the
 * batch plan, or writes applier scripts. Nothing touches Figma.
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
 * shape (fill in the reason; the issue is `PIN_ISSUE`), then on stderr the
 * exceptions of the compared families that excuse nothing and the families
 * whose default variants could not be measured or compiled (their value
 * exceptions are not checked). It exits 1 when any of the three is not
 * empty. It needs no sandbox key.
 *
 * Requires `pnpm generate --package @muxui/react` and Chrome (or
 * MUXUI_CHROME_EXECUTABLE), as the React browser tests do.
 */
import { anatomies } from './anatomy/index.mjs';
import { loadAnatomySources, resolveAnatomy } from './anatomy.mjs';
import { auditSummary } from './audit.mjs';
import { compileFigmaExport } from '@muxui/tokens/figma';
import { planComponentBatches, writeBatchScripts } from './batches.mjs';
import { LIBRARY_EXCEPTIONS, PIN_ISSUE, isValueField } from './library-exceptions/index.mjs';
import { applyExceptions, compareStructure, structureFromSets } from './library-snapshot.mjs';
import { loadLibrarySnapshot, valueParity } from './library-values.mjs';
import { loadTokenSource, measureFamilies } from './measure.mjs';
import { bindingCoverageErrors, compileComponentSpec, sizeMismatches, unusedModePins } from './spec.mjs';

const usage = 'usage: figma:components report | plan | batch <n|all> [--out <folder>] | parity [<family>...]';
const [command = 'report', argument, flag, out] = process.argv.slice(2);
if (command === 'parity') {
  const families = process.argv.slice(3);
  const resolvedSets = [];
  for (const anatomy of anatomies.filter(({ family }) => !families.length || families.includes(family))) resolvedSets.push(...resolveAnatomy(anatomy, await loadAnatomySources(anatomy)));
  const snapshot = await loadLibrarySnapshot();
  const compared = new Set(resolvedSets.map(({ family }) => family));
  const structure = applyExceptions(compareStructure(structureFromSets(resolvedSets), snapshot), LIBRARY_EXCEPTIONS.filter(({ family, field }) => compared.has(family) && !isValueField(field)));
  const values = Object.entries(await valueParity(resolvedSets, snapshot));
  for (const difference of [...structure.remaining, ...values.flatMap(([, { remaining }]) => remaining)]) console.log(`${JSON.stringify({ ...difference, reason: '', issue: PIN_ISSUE })},`);
  const remaining = structure.remaining.length + values.reduce((total, [, family]) => total + family.remaining.length, 0);
  const unused = [...structure.unused, ...values.flatMap(([, family]) => family.unused)];
  for (const exception of unused) console.error(`unused exception: ${JSON.stringify(exception)}`);
  const failed = values.filter(([, { failures }]) => failures.length);
  for (const [family, { failures }] of failed) console.error(`${family} cannot be compared:\n  ${failures.join('\n  ')}`);
  process.exit(remaining || unused.length || failed.length ? 1 : 0);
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
const { source } = await loadTokenSource();
const exported = compileFigmaExport({ source });
// Every failing list is printed before the run exits, so one run of the full compile shows them all.
let failed = false;
let spec;
try {
  spec = compileComponentSpec({ resolvedSets, measurements, source, exported });
} catch (error) {
  console.error(error.message);
  failed = true;
}
const stale = unusedModePins({ resolvedSets, measurements, source, exported });
if (stale.length) {
  console.error(`MUXUI_FIGMA_UNUSED_MODE_PINS: ${stale.length} modeConsistency exceptions have no refusal they pin in the variant they name\n${stale.map((exception) => JSON.stringify(exception)).join('\n')}`);
  failed = true;
}
const unbound = spec ? bindingCoverageErrors(spec) : [];
if (unbound.length) {
  console.error(`MUXUI_FIGMA_BINDING_COVERAGE: ${unbound.length} painted fields are unbound\n${JSON.stringify(unbound, null, 2)}`);
  failed = true;
}
// A literal size React does not render fails the report; plans and batches warn and go on.
const mismatched = spec ? sizeMismatches(spec) : [];
if (mismatched.length) {
  console.error(`MUXUI_FIGMA_COMPONENTS_SIZE: ${mismatched.length} literal sizes differ from React's rendered size by more than 1 px\n${mismatched.map((entry) => JSON.stringify(entry)).join('\n')}`);
  if (command === 'report') failed = true;
}
if (failed) process.exit(1);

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
