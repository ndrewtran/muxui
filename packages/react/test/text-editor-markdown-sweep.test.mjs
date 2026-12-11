import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../src/markdown/index.ts';
import { fromMarkdown, toMarkdown } from '../src/text-editor/text-editor-markdown.ts';

// Every paragraph of four one-character runs, each with any of bold, italic and strike, and a link over none or any
// span of them: 45,056 documents for each text. Markdown cannot write all of them, so the sweep pins how many read back
// unchanged and how many Mux UI's `Markdown` renders with the marks they read back with, and a change to the writer that
// keeps fewer of either fails here, naming the first documents it lost.
const SETS = [[], ['bold'], ['italic'], ['strike'], ['bold', 'italic'], ['bold', 'strike'], ['italic', 'strike'], ['bold', 'italic', 'strike']];
const HREF = 'https://example.org/';

function* documents(text, around) {
  const spans = [null];
  for (let from = 0; from < 4; from += 1) for (let to = from + 1; to <= 4; to += 1) spans.push([from, to]);
  for (let code = 0; code < 8 ** 4; code += 1) {
    for (const span of spans) {
      const content = [];
      for (let index = 0; index < 4; index += 1) {
        const marks = [...(span && index >= span[0] && index < span[1] ? [{ type: 'link', attrs: { href: HREF } }] : []), ...SETS[(code >> (3 * index)) & 7].map((type) => ({ type }))];
        const previous = content[content.length - 1];
        if (previous && JSON.stringify(previous.marks ?? []) === JSON.stringify(marks)) previous.text += text[index];
        else content.push(marks.length > 0 ? { type: 'text', text: text[index], marks } : { type: 'text', text: text[index] });
      }
      // Around the word, plain text with a space each side, so the paragraph is written as stretches.
      if (around) {
        if (content[0].marks) content.unshift({ type: 'text', text: 'x ' });
        else content[0] = { type: 'text', text: `x ${content[0].text}` };
        const last = content[content.length - 1];
        if (last.marks) content.push({ type: 'text', text: ' y' });
        else content[content.length - 1] = { type: 'text', text: `${last.text} y` };
      }
      yield { type: 'doc', content: [{ type: 'paragraph', content }] };
    }
  }
}

/** A paragraph's characters, each with its bold, italic and link, as the document holds them. */
function styled(value) {
  return value.content[0].content.flatMap((node) => {
    const has = (type) => node.marks?.some((mark) => mark.type === type) ?? false;
    const href = node.marks?.find((mark) => mark.type === 'link')?.attrs.href ?? null;
    return [...node.text].map((character) => `${character}${+has('bold')}${+has('italic')}${href ?? ''}`);
  }).join('|');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'", '#39': "'" };
/**
 * The same as Mux UI's Markdown renders the paragraph, read from its markup: strong, em and a elements. That renderer
 * reads no strike, so it shows `~~` as text: those are left out.
 */
function rendered(markdown) {
  const html = renderToStaticMarkup(React.createElement(Markdown, { source: markdown }));
  const characters = [];
  let bold = 0;
  let italic = 0;
  const links = [];
  for (const [, close, name, attributes, text] of html.matchAll(/<(\/?)(\w+)([^>]*)>|([^<]+)/g)) {
    if (text !== undefined) {
      for (const character of text.replace(/&(amp|lt|gt|quot|#x27|#39);/g, (_, entity) => ENTITIES[entity]).replaceAll('~~', '')) {
        characters.push(`${character}${+(bold > 0)}${+(italic > 0)}${links[links.length - 1] ?? ''}`);
      }
    } else if (name === 'strong') bold += close ? -1 : 1;
    else if (name === 'em') italic += close ? -1 : 1;
    else if (name === 'a') {
      if (close) links.pop();
      else links.push(/href="([^"]*)"/.exec(attributes)[1]);
    }
  }
  return characters.join('|');
}

/** Writes every document, checks each reaches a fixed point, and counts those kept and those rendering as they read. */
function sweep(text, around) {
  let documentCount = 0;
  let kept = 0;
  let rendering = 0;
  const lost = [];
  const misrendered = [];
  for (const value of documents(text, around)) {
    documentCount += 1;
    const written = toMarkdown(value);
    const read = fromMarkdown(written);
    assert.equal(toMarkdown(read), written, written);
    if (JSON.stringify(read) === JSON.stringify(value)) kept += 1;
    else if (lost.length < 5) lost.push(written);
    if (rendered(written) === styled(read)) rendering += 1;
    else if (misrendered.length < 5) misrendered.push(written);
  }
  return { documentCount, kept, rendering, lost, misrendered };
}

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
    const { documentCount, kept, rendering, lost, misrendered } = sweep(text, around);
    assert.equal(documentCount, 45_056);
    assert.deepEqual({ kept, rendering }, EXPECTED[label], `first lost: ${lost.join('  ')}\nfirst misrendered: ${misrendered.join('  ')}`);
  });
}
