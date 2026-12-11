// What the reference-reader*.test.mjs files share: reading the synthetic declarations against the fixture manifest.
import { printDeclaration } from '../../reference-reader/printer.mjs';
import { readDeclarationGraph, readReference } from '../../reference-reader/read.mjs';
import { fixtureManifest, ownedByFixture, single } from './reference-inputs.mjs';

export const read = (declarations, host) => readDeclarationGraph({ declarations, manifest: fixtureManifest, host });
export const printed = (graph) => Object.fromEntries(graph.types.map((declaration) => [declaration.name, printDeclaration(declaration)]));

export const modelOf = (text, host) => {
  const declarations = single(text);
  return readReference({ declarations, manifest: fixtureManifest, host, families: [], exceptions: ownedByFixture(read(declarations, host)), untypedEntries: {} }).files.get('shared.json');
};
export const REACT = "import type * as React from 'react';\nimport type { ReactElement } from 'react';\n";
export const partOf = (file, name) => file.exports.find((item) => item.name === name).parts[0];
