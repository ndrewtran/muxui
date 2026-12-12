import assert from 'node:assert/strict';
import test from 'node:test';
import { sweep } from './support/markdown-sweep.mjs';

// The four runs after a plain letter, with a space inside the formatting. Mux UI's Markdown renders every document as it
// reads back.
const EXPECTED = {
  'de, .': { kept: 4_459, rendering: 45_056 },
  'de ,.': { kept: 6_417, rendering: 45_056 },
};

for (const text of ['e, .', 'e ,.']) {
  test(`every four-run paragraph d${text} writes a fixed point, and keeps and renders as many of its marks as before`, () => {
    const { documentCount, kept, rendering, lost, misrendered } = sweep(text, { prefix: 'd' });
    assert.equal(documentCount, 45_056);
    assert.deepEqual({ kept, rendering }, EXPECTED[`d${text}`], `first lost: ${lost.join('  ')}\nfirst misrendered: ${misrendered.join('  ')}`);
  });
}
