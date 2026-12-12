import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../../src/markdown/index.ts';
import { fromMarkdown, toMarkdown } from '../../src/text-editor/text-editor-markdown.ts';

// Every paragraph of four one-character runs, each with any of bold, italic and strike, and a link over none or any
// span of them: 45,056 documents for each text. Markdown cannot write all of them, so the sweep tests pin which documents
// lose a mark when read back and which Mux UI's `Markdown` renders without one, by their numbers in this order, and fail
// on any change to either set, naming the documents that changed. They also pin a fingerprint of the documents, so a
// change to this order or to the documents fails on its own rather than as every number moving.
const SETS = [[], ['bold'], ['italic'], ['strike'], ['bold', 'italic'], ['bold', 'strike'], ['italic', 'strike'], ['bold', 'italic', 'strike']];
const HREF = 'https://example.org/';

function* documents(text, { around = false, prefix = '' }) {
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
      // Plain text before the runs, a letter they touch.
      if (prefix) {
        if (content[0].marks) content.unshift({ type: 'text', text: prefix });
        else content[0] = { type: 'text', text: `${prefix}${content[0].text}` };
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

/** A set of document numbers as a deflated bitmap in base64, short enough to pin in a test. */
export function encodeDocuments(numbers, count) {
  const bits = Buffer.alloc(Math.ceil(count / 8));
  for (const number of numbers) bits[number >> 3] |= 1 << (number & 7);
  return deflateRawSync(bits, { level: 9 }).toString('base64');
}

function decodeDocuments(encoded) {
  const bits = inflateRawSync(Buffer.from(encoded, 'base64'));
  const numbers = new Set();
  for (let number = 0; number < bits.length * 8; number += 1) if (bits[number >> 3] & (1 << (number & 7))) numbers.add(number);
  return numbers;
}

/**
 * Writes every document of the text, with `prefix` as plain text before it or `around` setting it apart between spaces,
 * and checks each reaches a fixed point. Returns the documents, by number, that read back with a mark lost or changed
 * (`lost`), and that `Markdown` renders other than with the bold, italic and links they hold (`misrendered`); that
 * renderer shows no strike, so strike counts only in `lost`. `disagreeing` lists written Markdown that `Markdown` renders
 * other than as the converters read it, and `fingerprint` identifies the documents and their order.
 */
export function sweep(text, options = {}) {
  const hash = createHash('sha256');
  const written = [];
  const lost = [];
  const misrendered = [];
  const disagreeing = [];
  for (const value of documents(text, options)) {
    hash.update(`${JSON.stringify(value)}\n`);
    const number = written.length;
    const markdown = toMarkdown(value);
    written.push(markdown);
    const read = fromMarkdown(markdown);
    assert.equal(toMarkdown(read), markdown, markdown);
    if (JSON.stringify(read) !== JSON.stringify(value)) lost.push(number);
    const shown = rendered(markdown);
    if (shown !== styled(value)) misrendered.push(number);
    if (shown !== styled(read) && disagreeing.length < 5) disagreeing.push(markdown);
  }
  return { fingerprint: hash.digest('hex').slice(0, 16), written, lost, misrendered, disagreeing };
}

/** Fails when `numbers` differ from the pinned set, naming the documents that joined or left it and the set to pin. */
export function assertPinned(label, numbers, pinned, written) {
  const expected = decodeDocuments(pinned);
  const actual = new Set(numbers);
  const joined = numbers.filter((number) => !expected.has(number));
  const left = [...expected].filter((number) => !actual.has(number));
  const list = (changed) => changed.slice(0, 5).map((number) => `#${number} ${written[number]}`).join('  ');
  assert.ok(
    joined.length === 0 && left.length === 0,
    `${label}: ${joined.length} documents joined (${list(joined)}) and ${left.length} left (${list(left)}); pin ${encodeDocuments(numbers, written.length)}`,
  );
}
