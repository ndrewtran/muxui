// The shared fixtures of the api-extraction-*.test.mjs files: the synthetic Thing declarations and the extract helper
// every group uses, and the helpers more than one group shares.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ApiExtractionError, extractApis } from '../../api-extraction/extract.mjs';

// Synthetic fixtures for the closed grammar (Decision 0031 item 3). They sit under the
// package's ignored build/ directory so `react` resolves to the package's own types.
export const packageRoot = resolve(import.meta.dirname, '../..');

export const header = "import type * as React from 'react';\n";
export const ownProps = (members, extra = '') => `${header}${extra}
export interface ThingOwnProps {
${members}
}
export interface ThingProps extends ThingOwnProps, Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  children?: React.ReactNode;
}
export declare const Thing: React.ForwardRefExoticComponent<ThingProps & React.RefAttributes<HTMLButtonElement>>;
`;

// `outside` holds files beside the package under test, such as a stand-in node_modules/@types/react: when given, the
// declarations and the sources sit in a package/ directory of their own, so those files are not Mux UI-owned.
export function extract({ declarations, source, sourceName = 'thing.ts', hostAllowlist, hostOverlaps, files = {}, outside = {}, part, callable, also, parts }) {
  mkdirSync(resolve(packageRoot, 'build'), { recursive: true });
  const base = mkdtempSync(join(packageRoot, 'build', 'api-extraction-'));
  const root = Object.keys(outside).length > 0 ? join(base, 'package') : base;
  try {
    mkdirSync(root, { recursive: true });
    for (const [name, text] of Object.entries(outside)) {
      mkdirSync(dirname(join(base, name)), { recursive: true });
      writeFileSync(join(base, name), text);
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    writeFileSync(join(root, 'thing.d.ts'), declarations);
    if (source !== undefined) writeFileSync(join(root, sourceName), source);
    const component = {
      name: 'Thing',
      ...(part === undefined ? {} : { part }),
      ...(callable === undefined ? {} : { callable }),
      ...(also === undefined ? {} : { also }),
      ...(parts === undefined ? {} : { parts }),
      declarations: join(root, 'thing.d.ts'),
      ...(source === undefined ? {} : { source: join(root, sourceName) }),
    };
    return extractApis({ declarationRoot: root, components: [component], ...(hostAllowlist ? { hostAllowlist } : {}), ...(hostOverlaps ? { hostOverlaps } : {}) }).get('Thing');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

export function rejects(declarations, pattern, options = {}, rule) {
  assert.throws(() => extract({ declarations, ...options }), (error) => {
    assert.ok(error instanceof ApiExtractionError, error.stack);
    assert.match(error.message, pattern);
    return true;
  }, rule);
}

export const event = `/** What an activation reports. */
export interface ThingEvent {
  readonly type: 'activate';
  readonly pointer: ThingPointer;
  readonly target: HTMLButtonElement;
}
export type ThingPointer = 'mouse' | 'pen' | undefined;
`;

// Host type values as the extraction serializes them.
export const host = (name, ...typeArguments) => ({ kind: 'host', name, ...(typeArguments.length > 0 ? { typeArguments } : {}) });
export const keyword = (kind) => ({ kind });
export const handlerFunction = (parameter, eventType) => ({ kind: 'function', parameters: [{ name: parameter, type: eventType, required: true }], returns: keyword('void') });

// The change event a handler alias over HTMLInputElement reaches, and the allowlist that admits it.
export const CHANGE_ALLOWLIST = Object.freeze(['HTMLInputElement', host('React.ChangeEvent', host('HTMLInputElement'))]);
export const changeEvent = host('React.ChangeEvent', host('HTMLInputElement'));

// The D3 type-parameter fixture: the shape of MultiSelect and TagSelect (see api-extraction-generics-defaults.test.mjs).
export const ROW = 'export interface Row { id: string; [key: string]: unknown }\nexport interface SubRow extends Row { extra: string }\n';
export const genericThing = ({
  declarations = ROW,
  own = '<T extends Row = Row>',
  members = '  items?: T[];',
  props = '<T extends Row = Row>',
  body = (args) => `Omit<React.HTMLAttributes<HTMLDivElement>, 'children'> & ThingOwnProps${args}`,
  args = '<T>',
  signature = '<T extends Row = Row>',
  call = '<T>',
  form = 'type',
} = {}) => `${header}${declarations}
${form === 'interface' ? `export interface ThingOwnProps${own} {\n${members}\n}` : `export type ThingOwnProps${own} = {\n${members}\n};`}
export type ThingProps${props} = ${body(args)};
export interface ThingComponent {
  ${signature}(props: ThingProps${call} & React.RefAttributes<HTMLDivElement>): React.ReactElement | null;
}
export declare const Thing: ThingComponent;
`;

// A component's render function can be replaced by writing to the object it is stored on. These
// are the ways a source can write: an assignment, an update, a delete, an Object mutator, a
// destructuring assignment, and a for-in or for-of target, each through any number of nested
// patterns, rest elements, and defaults.
export const access = (name, key) => ({
  plain: `(${name} as unknown as { ${key}: unknown }).${key}`,
  nonNull: `(${name} as unknown as { ${key}: unknown })!.${key}`,
  assertion: `(<{ ${key}: unknown }><unknown>${name}).${key}`,
});
export const writeForms = (name, key) => {
  const { plain, nonNull, assertion } = access(name, key);
  return {
    'an assignment': `${plain} = replacement;`,
    'a non-null assertion': `${nonNull} = replacement;`,
    'a type assertion': `${assertion} = replacement;`,
    'an array pattern': `[${plain}] = [replacement];`,
    'an object pattern': `({ a: ${plain} } = { a: replacement });`,
    'a nested array pattern': `[[${plain}]] = [[replacement]];`,
    'an object pattern inside an array pattern': `[{ a: ${plain} }] = [{ a: replacement }];`,
    'an array pattern inside an object pattern': `({ a: [${plain}] } = { a: [replacement] });`,
    'an array rest element': `[...${plain}] = [replacement];`,
    'an object rest property': `({ ...${plain} } = { a: replacement });`,
    'an array pattern default': `[${plain} = replacement] = [];`,
    'an object pattern default': `({ a: ${plain} = replacement } = {});`,
    'a for-of target': `for (${plain} of [replacement]) {}`,
    'a for-in target': `for (${plain} in { replacement }) {}`,
    'a for-of array pattern': `for ([${plain}] of [[replacement]]) {}`,
    'a for-of object pattern': `for ({ a: ${plain} } of [{ a: replacement }]) {}`,
    'a shorthand pattern property': `({ ${name} } = { ${name}: replacement });`,
  };
};

/** The labels of the cases whose extraction does not fail with the pattern: every one is a missed write. */
export const accepted = (cases) => cases.filter(([, run, pattern]) => {
  try {
    run();
    return true;
  } catch (error) {
    return !(error instanceof ApiExtractionError && pattern.test(error.message));
  }
}).map(([label]) => label);

export const compoundDeclarations = `${header}export interface ThingOwnProps {
  size?: 'sm' | 'md';
}
export interface ThingRootProps extends ThingOwnProps, React.HTMLAttributes<HTMLSpanElement> {}
export declare const Thing: { Root: React.ForwardRefExoticComponent<ThingRootProps & React.RefAttributes<HTMLSpanElement>> };
`;
