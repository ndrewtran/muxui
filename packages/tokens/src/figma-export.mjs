/*
 * Figma export CLI. Reads the canonical token source at run time and prints
 * the lossy/unsupported report. Nothing is written to disk and nothing
 * touches Figma.
 *
 *   pnpm --filter @muxui/tokens figma:export report
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseJsonStrict } from '@muxui/schema';
import { compileFigmaExport } from './figma.mjs';

const usage = 'usage: figma:export report';
const [command = 'report'] = process.argv.slice(2);
const sourcePath = resolve(import.meta.dirname, '../../../catalog/tokens/default-theme.json');
const source = parseJsonStrict(await readFile(sourcePath, 'utf8'));
const document = compileFigmaExport({ source });

if (command === 'report') {
  console.log(JSON.stringify({ provenance: document.provenance, ...document.report }, null, 2));
} else {
  console.error(usage);
  process.exit(2);
}
