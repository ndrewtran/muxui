/*
 * Anatomy records, discovered: every `<family>.mjs` in this folder is the
 * record for that catalog family and default-exports it. Helpers shared by a
 * group of records live in `shared/`, which is not scanned. Records load in
 * file-name order, which is the spec's set order.
 */
import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';

/** File names of the records in this folder, sorted. */
export async function recordFiles() {
  return (await readdir(import.meta.dirname, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.mjs') && entry.name !== 'index.mjs')
    .map(({ name }) => name)
    .sort();
}

/** @type {readonly import('../anatomy.mjs').Anatomy[]} */
export const anatomies = Object.freeze(await Promise.all((await recordFiles()).map(async (file) => {
  const { default: record } = await import(`./${file}`);
  if (record?.family !== basename(file, '.mjs')) throw new Error(`MUXUI_FIGMA_ANATOMY_FILE: ${file} must default-export the record whose family is ${basename(file, '.mjs')}`);
  return record;
})));
