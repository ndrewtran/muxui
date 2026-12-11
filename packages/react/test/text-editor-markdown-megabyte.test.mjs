import assert from 'node:assert/strict';
import test from 'node:test';
import { fromMarkdown, toMarkdown } from '../src/text-editor/text-editor-markdown.ts';
import { closerUnit, documentInputs, markdownInputs, mixedUnit, tableRows } from './support/markdown-inputs.mjs';

// The long inputs the work counts read, at a megabyte: each converts and reads back as it should. Elapsed times are
// reported as information only. A paragraph whose every word must drop a mark is left at 100 kB, as at a megabyte it
// takes seconds to write.
const SIZE = 1_000_000;

function timed(context, label, run) {
  const started = performance.now();
  const result = run();
  context.diagnostic(`${label}: ${Math.round(performance.now() - started)} ms`);
  return result;
}

test('a megabyte of ordinary or pathological Markdown reads and writes back as it should', (context) => {
  for (const [name, make] of Object.entries(markdownInputs)) {
    const value = timed(context, name, () => fromMarkdown(make(SIZE)));
    assert.deepEqual(fromMarkdown(toMarkdown(value)), value, name);
  }
  for (const [name, row] of Object.entries(tableRows)) {
    const value = timed(context, name, () => fromMarkdown(`a|b\n${row(SIZE)}`));
    assert.deepEqual(fromMarkdown(toMarkdown(value)), value, name);
  }
  const count = Math.ceil(SIZE / closerUnit.length);
  const closers = timed(context, 'closers', () => fromMarkdown(closerUnit.repeat(count)));
  assert.equal(closers.content[0].content.filter((node) => node.marks?.some((mark) => mark.type === 'strike')).length, 2 * count);
  const mixed = timed(context, 'mixed', () => fromMarkdown(mixedUnit.repeat(SIZE / mixedUnit.length)));
  assert.deepEqual(fromMarkdown(toMarkdown(mixed)), mixed);
});

test('a megabyte document that almost writes as syntax writes and reads back once settled', (context) => {
  for (const [name, make] of Object.entries(documentInputs)) {
    const written = timed(context, name, () => toMarkdown(make(SIZE)));
    const read = fromMarkdown(written);
    assert.equal(toMarkdown(read), written, name);
    assert.deepEqual(fromMarkdown(toMarkdown(read)), read, name);
  }
});
