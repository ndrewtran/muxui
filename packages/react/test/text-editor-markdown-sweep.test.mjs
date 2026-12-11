import assert from 'node:assert/strict';
import test from 'node:test';
import { sweep } from './support/markdown-sweep.mjs';

// What the sweep keeps today. Where Markdown cannot open or close a mark beside a letter or punctuation, the writer drops
// it; Mux UI's Markdown (marked) also misreads some delimiter runs that CommonMark reads as written, as in
// `**[a](https://example.org/)*b*c**d`.
const EXPECTED = {
  'abcd': { kept: 37_784, rendering: 44_296 },
  'a,cd': { kept: 17_274, rendering: 44_676 },
  'x a,cd y': { kept: 17_274, rendering: 44_676 },
};

for (const [label, text, around] of [['abcd', 'abcd', false], ['a,cd', 'a,cd', false], ['x a,cd y', 'a,cd', true]]) {
  test(`every four-run paragraph ${label} writes a fixed point, and keeps and renders as many of its marks as before`, () => {
    const { documentCount, kept, rendering, lost, misrendered } = sweep(text, { around });
    assert.equal(documentCount, 45_056);
    assert.deepEqual({ kept, rendering }, EXPECTED[label], `first lost: ${lost.join('  ')}\nfirst misrendered: ${misrendered.join('  ')}`);
  });
}
