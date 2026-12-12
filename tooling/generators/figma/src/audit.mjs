/*
 * Mode-consistency audit: Figma binds one variable per part property and lets
 * variable modes vary the value, so every measured mode must resolve a part
 * property to the same token (or the same literal). A component-local
 * override that swaps tokens per mode is first rewritten to one variable
 * where one carries every mode's token (`unifyModes` in measure.mjs); a swap
 * it refuses is reported here with its winning rules.
 */

/** A literal relative length, which the spec converts through its computed pixels. */
export const RELATIVE_LENGTH = /^-?\d*\.?\d+(?:em|ex|ch|lh)$/u;

/**
 * True when the spec takes this value's browser-computed pixels: calc()
 * expressions and relative lengths. Their computed value must then match
 * across modes too, or Figma would show the default mode's pixels everywhere.
 */
function usesComputed(measured) {
  return measured.kind === 'expression' || (measured.kind === 'literal' && RELATIVE_LENGTH.test(measured.value));
}

/** A measured value without diagnostics, for comparison; computed values count only where the spec uses them. */
export function comparable(measured) {
  const { rule, via, computed, ...value } = measured;
  return JSON.stringify(usesComputed(measured) ? { ...value, computed } : value);
}

/** A measured value as a pinned `modeConsistency` difference shows it: the token, else the value without its rule (stable across stylesheet edits). */
export function pinnedValue(measured) {
  return measured?.kind === 'token' ? measured.token : JSON.parse(comparable(measured ?? { kind: 'none' }));
}

function describe(measured) {
  const { rule, via, computed, ...value } = measured;
  const target = value.kind === 'token' ? value.token : JSON.stringify(usesComputed(measured) ? { ...value, computed } : value);
  const hops = (via ?? []).map((hop) => `${hop.property} from ${hop.rule}`).join(' -> ');
  return `${target} by ${rule ?? 'no declaration'}${hops ? ` via ${hops}` : ''}`;
}

/**
 * Every part property whose resolution differs between modes.
 * @param {ReturnType<typeof import('./measure.mjs').measureFamilies> extends Promise<infer T> ? T : never} measurements
 */
export function modeInconsistencies(measurements) {
  const findings = [];
  for (const { family, modes, variants } of measurements) {
    for (const variant of variants) {
      for (const [part, { properties }] of Object.entries(variant.parts)) {
        for (const [property, byMode] of Object.entries(properties)) {
          const values = modes.map((mode) => comparable(byMode[mode]));
          if (values.every((value) => value === values[0])) continue;
          findings.push({
            family,
            variant: variant.key,
            part,
            property,
            modes: Object.fromEntries(modes.map((mode) => [mode, describe(byMode[mode])])),
          });
        }
      }
    }
  }
  return findings;
}

/** Per-family audit summary for reports. */
export function auditSummary(measurements) {
  const findings = modeInconsistencies(measurements);
  return measurements.map(({ family, variants }) => ({
    family,
    variants: variants.length,
    partProperties: variants.reduce((total, variant) => total + Object.values(variant.parts).reduce((sum, { properties }) => sum + Object.keys(properties).length, 0), 0),
    inconsistent: findings.filter((finding) => finding.family === family).length,
  }));
}
