/*
 * Differences between the generator and the Figma library that are accepted
 * for now. Figma may lead React: each exception names the family, the
 * compared field (as `compareStructure` or `compareValues` names it, for
 * example `componentProperty:Label`, `layout.gap` or
 * `modeConsistency:root.background-color`), the set (by `setKey`:
 * `<name> [2]` for a repeated name; required for the list fields
 * `instances`, `modes`, `propertyReferences`, for `defaultVariant` and for
 * every value field),
 * the `library` and `generator` values it accepts (as the difference reports
 * them, null when absent), why the difference stands, and the GitHub issue
 * that brings React (or the record) into line. Nothing else excuses a
 * difference; an exception stops matching once either value changes, and an
 * exception that excuses nothing fails. A `modeConsistency` exception also
 * lets the compile bind the default mode's value (or a tie's first
 * candidate) where no one variable carries every mode, in any variant with
 * the same values (see `compileComponentSpec`). It names a `variant` that has
 * the refusal, its witness, and matches on field and values only: value
 * parity fails one whose variant it measures without that refusal, and the
 * CLI's full compile fails any whose variant has no such refusal
 * (`unusedModePins`).
 *
 * Exceptions are discovered like records: every `<group>.mjs` in this folder
 * default-exports a frozen list for one group of `groups.mjs`, and holds only
 * that group's families.
 */
import { readdir } from 'node:fs/promises';
import { basename } from 'node:path';
import { groupOf, RECORD_GROUPS } from './groups.mjs';

/** @typedef {{ family: string, set?: string, field: string, variant?: string, library: unknown, generator: unknown, reason: string, issue: number }} LibraryException */

const MODULES = new Set(['index.mjs', 'groups.mjs']);

/** @type {readonly { group: string, exceptions: readonly LibraryException[] }[]} */
export const exceptionFiles = Object.freeze(await Promise.all((await readdir(import.meta.dirname))
  .filter((file) => file.endsWith('.mjs') && !MODULES.has(file))
  .sort()
  .map(async (file) => ({ group: basename(file, '.mjs'), exceptions: (await import(`./${file}`)).default }))));

/** Every exception, in group file order. */
export const LIBRARY_EXCEPTIONS = Object.freeze(exceptionFiles.flatMap(({ exceptions }) => (Array.isArray(exceptions) ? exceptions : [])));

/** Problems with the exception files: a name that is no group, a default export that is not a frozen list, a family of another group. */
export function exceptionFileProblems(files = exceptionFiles) {
  return files.flatMap(({ group, exceptions }) => {
    if (!Object.hasOwn(RECORD_GROUPS, group)) return [`${group}.mjs: not a record group (${Object.keys(RECORD_GROUPS).join(', ')})`];
    if (!Array.isArray(exceptions) || !Object.isFrozen(exceptions)) return [`${group}.mjs: must default-export a frozen list`];
    return exceptions.filter(({ family }) => groupOf(family) !== group).map(({ family, field }) => `${group}.mjs: ${family} ${field} belongs to ${groupOf(family) ?? 'no group'}`);
  });
}

const STRUCTURE_FIELD = /^(?:set|private|kind|variantCount|defaultVariant|instances|modes|propertyReferences|variantProperties\.order|variantProperty:.+|componentProperty:.+)$/u;
const VALUE_FIELD = /^(?:layout\.(?:direction|gap|padding|sizing|width|height)|bindings(?::.+)?|modeConsistency:.+|unbound:.+)$/u;
const SET_FIELDS = /^(?:instances|modes|propertyReferences|defaultVariant|layout\..+|bindings(?::.+)?|modeConsistency:.+|unbound:.+)$/u;

/** The follow-up issue the pins `figma:components parity` prints cite. */
export const PIN_ISSUE = 627;

/** Whether a field is one value parity compares; the rest are structure fields. */
export const isValueField = (field) => VALUE_FIELD.test(field ?? '');

/** Problems with an exceptions list: missing fields, or a field no comparison reports. */
export function exceptionProblems(exceptions) {
  return exceptions.flatMap((exception, index) => {
    const problems = [];
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(exception.family ?? '')) problems.push('family must be a catalog slug');
    if (exception.set !== undefined && (typeof exception.set !== 'string' || !exception.set)) problems.push('set must be a component name');
    if (exception.set === undefined && SET_FIELDS.test(exception.field ?? '')) problems.push(`${exception.field} needs a set`);
    const modePin = /^modeConsistency:/u.test(exception.field ?? '');
    if (modePin && (typeof exception.variant !== 'string' || !exception.variant)) problems.push('a modeConsistency pin names the variant it was found in');
    if (!modePin && exception.variant !== undefined) problems.push('only a modeConsistency pin names a variant');
    if (!STRUCTURE_FIELD.test(exception.field ?? '') && !isValueField(exception.field)) problems.push(`field ${exception.field} is not a compared field`);
    for (const side of ['library', 'generator']) if (!(side in exception)) problems.push(`${side} must pin the accepted value (null when absent)`);
    if (typeof exception.reason !== 'string' || exception.reason.trim().length < 10) problems.push('reason must say why the difference stands');
    if (!Number.isInteger(exception.issue) || exception.issue < 1) problems.push('issue must be the follow-up GitHub issue number');
    return problems.map((problem) => `exception ${index} (${exception.family ?? '?'} ${exception.field ?? '?'}): ${problem}`);
  });
}
