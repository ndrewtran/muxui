import assert from 'node:assert/strict';
import test from 'node:test';
import { sweep } from './support/markdown-sweep.mjs';

// The four runs after a plain letter, with a space inside the formatting. Where strike opens and closes with italic
// inside bold, as in `d***e*, *~~.~~***`, Mux UI's Markdown leaves the italic delimiters literal, so the writer places
// strike there only outside italic. The writer at the end of the previous round rendered 44,950 and 44,845 of these;
// each document that rendered then renders now.
const EXPECTED = {
  'de, .': { kept: 4_459, rendering: 44_963 },
  'de ,.': { kept: 6_417, rendering: 44_856 },
};

for (const text of ['e, .', 'e ,.']) {
  test(`every four-run paragraph d${text} writes a fixed point, and keeps and renders as many of its marks as before`, () => {
    const { documentCount, kept, rendering, lost, misrendered } = sweep(text, { prefix: 'd' });
    assert.equal(documentCount, 45_056);
    assert.deepEqual({ kept, rendering }, EXPECTED[`d${text}`], `first lost: ${lost.join('  ')}\nfirst misrendered: ${misrendered.join('  ')}`);
  });
}
