/*
 * Structure differences between the generator's plan and the Figma library
 * that are accepted for now. Figma may lead React: each exception names the
 * family, the compared field (as `compareStructure` names it, for example
 * `componentProperty:Label`), optionally the set (by `setKey`: `<name> [2]`
 * for a repeated name), why the difference stands, and the GitHub issue that
 * brings React (or the record) into line. Nothing else excuses a difference,
 * and an exception that excuses nothing fails.
 */

/** @type {readonly { family: string, set?: string, field: string, reason: string, issue: number }[]} */
export const LIBRARY_EXCEPTIONS = Object.freeze([]);

/** Problems with an exceptions list: missing fields, or a field the comparison never reports. */
export function exceptionProblems(exceptions) {
  const field = /^(?:set|private|kind|variantCount|instances|modes|propertyReferences|variantProperties\.order|variantProperty:.+|componentProperty:.+)$/u;
  return exceptions.flatMap((exception, index) => {
    const problems = [];
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(exception.family ?? '')) problems.push('family must be a catalog slug');
    if (exception.set !== undefined && (typeof exception.set !== 'string' || !exception.set)) problems.push('set must be a component name');
    if (!field.test(exception.field ?? '')) problems.push(`field ${exception.field} is not a compared field`);
    if (typeof exception.reason !== 'string' || exception.reason.trim().length < 10) problems.push('reason must say why the difference stands');
    if (!Number.isInteger(exception.issue) || exception.issue < 1) problems.push('issue must be the follow-up GitHub issue number');
    return problems.map((problem) => `exception ${index} (${exception.family ?? '?'} ${exception.field ?? '?'}): ${problem}`);
  });
}
