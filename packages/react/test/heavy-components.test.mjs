import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import React from 'react';
import { act } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { closeHistory, undoDepth } from '@tiptap/pm/history';
import { JSDOM } from 'jsdom';
import { MARKDOWN_DEPTH_LIMIT, MARKDOWN_LINE_LENGTH_LIMIT, MARKDOWN_LINE_LIMIT, MARKDOWN_NODE_LIMIT, MARKDOWN_SOURCE_LIMIT, Markdown } from '../src/markdown/index.ts';
import { TextEditor, isTextEditorDocument, normalizeTextEditorDocument, normalizeTextEditorUrl } from '../src/text-editor/index.ts';
import { Resizable, ResizableHandle, ResizablePanel } from '../src/supplemental/resizable.ts';
import { Lightbox, LightboxBackdrop, LightboxClose, LightboxContent, LightboxNext, LightboxPopup, LightboxTrigger } from '../src/supplemental/lightbox.ts';
import { installDom } from './support/dom.mjs';
import { assertLinearWork } from './support/linear-work.mjs';

const MARKDOWN_LEXER = new URL('../src/markdown/markdown-lexer.ts', import.meta.url);

function reactProps(element) {
  const key = Object.keys(element).find((name) => name.startsWith('__reactProps'));
  return key ? element[key] : {};
}

test('Markdown renders its bounded subset without raw HTML or unsafe URLs', () => {
  const html = renderToStaticMarkup(React.createElement(Markdown, { source: '# Heading\n\n[bad](javascript:alert(1)) <img src=x>\n\n`code`\n\n> Quote' }));
  assert.match(html, /Heading/u); assert.match(html, /muxui-markdown__code/u); assert.match(html, /muxui-markdown__blockquote/u);
  assert.doesNotMatch(html, /javascript:|<img/u);
  const mixed = renderToStaticMarkup(React.createElement(Markdown, { source: 'before <span>raw</span> after' }));
  assert.match(mixed, /before raw after/u); assert.doesNotMatch(mixed, /<span>|<\/span>/u);
});
test('Markdown pairs emphasis as CommonMark does, in dense runs, beside links and code, and in a link text', () => {
  // Emphasis as `<em>`/`<strong>` and other elements as their name, so each case reads like CommonMark's output.
  const render = (source) => renderToStaticMarkup(React.createElement(Markdown, { source }))
    .replace(/<(\/?)(\w+)[^>]*>/gu, '<$1$2>').replace(/^<div><p>|<\/p><\/div>$/gu, '');
  for (const [source, expected] of [
    // Stock marked leaves these literal: the italic opens after punctuation inside bold.
    ['**~~a~~*b*c**d', '<strong>~~a~~<em>b</em>c</strong>d'],
    ['**[a](https://example.org/)*b*c**d', '<strong><a>a</a><em>b</em>c</strong>d'],
    ['***a*,*c***d', '<strong><em>a</em>,<em>c</em></strong>d'],
    ['**~~a~~*b*c**d**', '<strong>~~a~~<em>b</em>c</strong>d**'],
    // Nesting, partly used runs, the multiple-of-three rule and intraword underscores. The rule adds the lengths of the
    // whole runs, as the spec and the converters do; micromark adds what is left of them and leaves `**` here.
    ['***a***', '<em><strong>a</strong></em>'],
    ['***a**', '*<strong>a</strong>'],
    ['a***a*a*a', 'a*<em><em>a</em>a</em>a'],
    ['*a**b*', '<em>a**b</em>'],
    ['_a_b_', '<em>a_b</em>'],
    ['a_b_', 'a_b_'],
    // Code, escapes and a link's text hide their delimiters, and a link's text pairs its own between its brackets,
    // which count as punctuation: there `**` and `*` both can open and close, and their lengths add up to three.
    ['*a `b*` c*', '<em>a <code>b*</code> c</em>'],
    ['*a \\* b*', '<em>a * b</em>'],
    ['*[a*](https://example.org/) b*', '<em><a>a*</a> b</em>'],
    ['[**.*](https://example.org/)', '<a>**.*</a>'],
    // A delimiter inside a link, its address or title, or a raw tag or comment never pairs with one outside it, also
    // where the link's text holds brackets or the tag holds a `<`.
    ['[a [*] c](https://example.org/) b*c*', '<a>a [*] c</a> b<em>c</em>'],
    ['[x [1]](https://example.org/*) then b*c*', '<a>x [1]</a> then b<em>c</em>'],
    ['[a](https://example.org/ "t (*") b*c*', '<a>a</a> b<em>c</em>'],
    ['x <x t="<*">b*c*', 'x b<em>c</em>'],
    ['a <!-- <*> --> b*c*', 'a  b<em>c</em>'],
    // An emoji is a symbol, so it counts as punctuation beside a delimiter, as in CommonMark and the converters.
    ['😀_!_', '😀<em>!</em>'],
  ]) assert.equal(render(source), expected, source);
});

test('Markdown reads emphasis in work linear in its source, also with many openers that never close', async (context) => {
  // The parser cuts each token off the rest of its source with substring, which the engine makes as a slice in constant
  // time, so it is not charged as a copy. Stock marked scanned ahead from every opener and took seconds on these at
  // 9,000 characters. Emphasis nested ever deeper still costs more than linear work, as each level copies its text, and
  // a deep enough nesting ends in MARKDOWN_PARSER_FAILED as it did before; the depth limit bounds what renders, so that
  // is left out here. A unit with a space before a token other than text, such as `*a <i> `, cannot be counted so: the
  // parser's line-break rule, anchored at the space, is charged for each failed try as a scan of the rest of the text,
  // on main as here. Nor can `*a<i>b`, for the parser's String.prototype.slice when it masks a tag.
  await Promise.all([' *a _a', ' *a**', 'a*a', '**~~a~~*b*c**d ', '*a[b](https://e/)c', '*a`c`b', '[*a*](u)b', '\\*a*b'].map((unit) => assertLinearWork(JSON.stringify(unit), MARKDOWN_LEXER, (size) => [['lexMarkdown', unit.repeat(size)]], 300, {
    slices: ['String.prototype.substring'],
    log: (line) => context.diagnostic(line),
  })));
});

test('Markdown exports its documented bounds', () => {
  assert.deepEqual(
    { MARKDOWN_SOURCE_LIMIT, MARKDOWN_LINE_LIMIT, MARKDOWN_LINE_LENGTH_LIMIT, MARKDOWN_DEPTH_LIMIT, MARKDOWN_NODE_LIMIT },
    { MARKDOWN_SOURCE_LIMIT: 100_000, MARKDOWN_LINE_LIMIT: 10_000, MARKDOWN_LINE_LENGTH_LIMIT: 10_000, MARKDOWN_DEPTH_LIMIT: 32, MARKDOWN_NODE_LIMIT: 10_000 },
  );
});
test('Markdown returns its fallback for source, line count, and line length bounds', () => {
  const render = (source) => renderToStaticMarkup(React.createElement(Markdown, { source, invalidFallback: 'Blocked' }));
  const lines = (count, separator) => Array.from({ length: count }, () => 'x').join(separator);
  const rejected = (source, code) => {
    const html = render(source);
    assert.match(html, new RegExp(`data-muxui-markdown-error="${code}"`, 'u')); assert.match(html, />Blocked</u);
  };
  const accepted = (source) => {
    const html = render(source);
    assert.doesNotMatch(html, /data-muxui-markdown-error/u); assert.doesNotMatch(html, /Blocked/u);
  };

  rejected('x'.repeat(MARKDOWN_SOURCE_LIMIT + 1), 'MARKDOWN_SOURCE_LIMIT_EXCEEDED');

  // The line limit counts lines, so many short lines are rejected.
  accepted(lines(MARKDOWN_LINE_LIMIT, '\n'));
  rejected(lines(MARKDOWN_LINE_LIMIT + 1, '\n'), 'MARKDOWN_LINE_LIMIT_EXCEEDED');
  accepted(lines(MARKDOWN_LINE_LIMIT, '\r\n')); accepted(lines(MARKDOWN_LINE_LIMIT, '\r'));
  rejected(lines(MARKDOWN_LINE_LIMIT + 1, '\r\n'), 'MARKDOWN_LINE_LIMIT_EXCEEDED'); rejected(lines(MARKDOWN_LINE_LIMIT + 1, '\r'), 'MARKDOWN_LINE_LIMIT_EXCEEDED');
  // A trailing newline starts a final blank line, as in CodeBlock.
  accepted(`${lines(MARKDOWN_LINE_LIMIT - 1, '\n')}\n`);
  rejected(`${lines(MARKDOWN_LINE_LIMIT, '\n')}\n`, 'MARKDOWN_LINE_LIMIT_EXCEEDED');

  // The per-line character guard has its own limit and code.
  accepted('x'.repeat(MARKDOWN_LINE_LENGTH_LIMIT));
  rejected('x'.repeat(MARKDOWN_LINE_LENGTH_LIMIT + 1), 'MARKDOWN_LINE_LENGTH_LIMIT_EXCEEDED');
  rejected(`short\n${'x'.repeat(MARKDOWN_LINE_LENGTH_LIMIT + 1)}\nshort`, 'MARKDOWN_LINE_LENGTH_LIMIT_EXCEEDED');
});
test('Markdown preserves indented code as paragraph content while fencing creates code blocks', () => {
  const html = renderToStaticMarkup(React.createElement(Markdown, { source: '    indented code\n\n```js\nfenced code\n```' }));
  assert.match(html, /<p class="muxui-markdown__paragraph">indented code<\/p>/u);
  assert.match(html, /<pre class="muxui-markdown__code-block" data-muxui-language="js"><code class="muxui-markdown__code-block-content">fenced code<\/code><\/pre>/u);
});
test('Markdown keeps an ordered list start number other than 1', () => {
  const list = (source) => JSDOM.fragment(renderToStaticMarkup(React.createElement(Markdown, { source }))).querySelector('ol, ul');
  assert.equal(list('3. three\n4. four').getAttribute('start'), '3');
  assert.equal(list('0. zero').getAttribute('start'), '0');
  assert.equal(list('1. one').hasAttribute('start'), false);
  assert.equal(list('- item').hasAttribute('start'), false);
});
test('Markdown gives an image the plain text of its description as alt text', () => {
  const render = (source) => renderToStaticMarkup(React.createElement(Markdown, { source, invalidFallback: 'Blocked' }));
  const alt = (description, after = '') => JSDOM.fragment(render(`![${description}](https://example.test/x.png)${after}`)).querySelector('img').getAttribute('alt');
  // Backslash escapes resolve; a backslash before anything but ASCII punctuation stays.
  assert.equal(alt('a \\* b'), 'a * b');
  assert.equal(alt('a \\\\ b'), 'a \\ b');
  assert.equal(alt('\\"quoted\\" \\<tag\\> \\& \\_'), '"quoted" <tag> & _');
  assert.equal(alt('a \\b c'), 'a \\b c');
  assert.equal(alt('\\&amp;'), '&amp;');
  assert.equal(alt('\\[x\\]'), '[x]');
  // Emphasis, links and nested images give their text; code keeps every character.
  assert.equal(alt('foo *bar* __baz__'), 'foo bar baz');
  assert.equal(alt('foo [bar](https://example.test/) <https://example.test/?a&amp;b>'), 'foo bar https://example.test/?a&amp;b');
  assert.equal(alt('foo ![bar](https://example.test/y.png)'), 'foo bar');
  assert.equal(alt('a [b][r]', '\n\n[r]: https://example.test/'), 'a b');
  assert.equal(alt('a `b\\*c` `d\\]` &amp;'), 'a b\\*c d\\] &');
  // A reference image's description is read the same way.
  assert.equal(JSDOM.fragment(render('![foo *bar*][r] ![*baz*]\n\n[r]: https://example.test/x.png\n[*baz*]: https://example.test/y.png')).querySelectorAll('img')[1].getAttribute('alt'), 'baz');
  assert.equal(JSDOM.fragment(render('![foo *bar*][r]\n\n[r]: https://example.test/x.png')).querySelector('img').getAttribute('alt'), 'foo bar');
  // Text inside a dropped tag reads like other text, as it does outside images.
  assert.equal(alt('a <kbd>b</kbd>'), 'a <kbd>b</kbd>');
  // An unsafe image shows the same text in its place.
  assert.equal(JSDOM.fragment(render('![foo *bar*](javascript:x)')).querySelector('p').textContent, 'foo bar');
  // The description meets the same depth and node limits as any other content.
  const nested = (levels) => `${'**'.repeat(levels)}x${'**'.repeat(levels)}`;
  assert.doesNotMatch(render(`![${nested(30)}](https://example.test/x.png)`), /data-muxui-markdown-error/u);
  assert.match(render(`![${nested(MARKDOWN_DEPTH_LIMIT + 1)}](https://example.test/x.png)`), /data-muxui-markdown-error="MARKDOWN_DEPTH_LIMIT_EXCEEDED"/u);
  assert.match(render(`![${'*a*\n'.repeat(MARKDOWN_NODE_LIMIT / 2)}](https://example.test/x.png)`), /data-muxui-markdown-error="MARKDOWN_NODE_LIMIT_EXCEEDED"/u);
});
test('Markdown renders tight list items without paragraphs and keeps them in loose lists', () => {
  const render = (source) => JSDOM.fragment(renderToStaticMarkup(React.createElement(Markdown, { source })));
  const items = (source) => [...render(source).querySelectorAll('li')].map((item) => item.innerHTML);
  assert.deepEqual(items('- a\n- *b*'), ['a', '<em class="muxui-markdown__emphasis">b</em>']);
  assert.deepEqual(items('1. a\n2. b'), ['a', 'b']);
  assert.deepEqual(items('- a\n  - b\n- c'), ['a<ul class="muxui-markdown__list"><li class="muxui-markdown__list-item">b</li></ul>', 'b', 'c']);
  assert.deepEqual(items('- a\n- b\n\n- c'), ['<p class="muxui-markdown__paragraph">a</p>', '<p class="muxui-markdown__paragraph">b</p>', '<p class="muxui-markdown__paragraph">c</p>']);
  assert.deepEqual(items('- a\n  <!-- c -->\n  b'), ['a\nb']);
  assert.deepEqual(items('- a\n\n  b'), ['<p class="muxui-markdown__paragraph">a</p><p class="muxui-markdown__paragraph">b</p>']);
  // Blocks inside a tight item keep their own paragraphs.
  assert.deepEqual(items('- > q'), ['<blockquote class="muxui-markdown__blockquote"><p class="muxui-markdown__paragraph">q</p></blockquote>']);
});
test('Markdown shows apostrophes, quotes, ampersands and angle brackets as written, as text, including inside dropped tags', () => {
  const render = (source, baseUrl) => JSDOM.fragment(renderToStaticMarkup(React.createElement(Markdown, { source, baseUrl })));
  const text = (source, selector) => render(source).querySelector(selector).textContent;
  const links = (source) => [...render(source).querySelectorAll('a')].map((anchor) => [anchor.textContent, anchor.getAttribute('href')]);
  const written = `It's "quoted" & a < b > c`;
  // Text, headings, list items and table-like lines; a written &amp; is one ampersand.
  assert.equal(text(written, 'p'), written);
  assert.equal(text(`# ${written}`, 'h1'), written);
  assert.equal(text(`- ${written}`, 'li'), written);
  assert.equal(text(`| it's | a & b |`, 'p'), `| it's | a & b |`);
  assert.equal(text('Fish &amp; chips, &amp;lt;tag&amp;gt;', 'p'), 'Fish & chips, &lt;tag&gt;');
  assert.equal(text(String.raw`\& \<b\> \&amp;`, 'p'), '& <b> &amp;');
  // Code keeps every character, including a written &amp;.
  assert.equal(text('`Arc<Mutex<State>>` `it\'s "q" &amp;`', 'code'), 'Arc<Mutex<State>>');
  assert.equal(render('`Arc<Mutex<State>>` `it\'s "q" &amp;`').querySelectorAll('code')[1].textContent, `it's "q" &amp;`);
  assert.equal(text('```\nif (a < b && c > \'d\') return "&amp;";\n```', 'pre'), `if (a < b && c > 'd') return "&amp;";`);
  // Text inside a dropped inline tag reads like other text, as HTML shows it, even when the tag is nested or spans paragraphs.
  assert.equal(text('<kbd>A&amp;B</kbd>', 'p'), 'A&B');
  assert.equal(text('Press <kbd><kbd>Ctrl</kbd> &amp; K</kbd>.', 'p'), 'Press Ctrl & K.');
  assert.deepEqual([...render('x <kbd>A&amp;\n\n</kbd>\n\nFish &amp; chips').querySelectorAll('p')].map((paragraph) => paragraph.textContent), ['x A&', 'Fish & chips']);
  assert.equal(text(`<kbd>![A &amp; B's](javascript:x)</kbd>`, 'p'), `A & B's`);
  // Link text and image alt text are decoded; link, reference and image URLs are used as the parser gives them.
  assert.deepEqual(links(String.raw`[Q & A's "notes"](https://example.com/?a=1&b=2) [notes](https://example.com/notes?rev=1\&#39;draft) [r][ref]` + '\n\n[ref]: https://example.com/?a=1&amp;b=2'), [
    [`Q & A's "notes"`, 'https://example.com/?a=1&b=2'],
    ['notes', 'https://example.com/notes?rev=1&#39;draft'],
    ['r', 'https://example.com/?a=1&amp;b=2'],
  ]);
  const image = render(`![Q & A's "notes" <1>](https://example.com/x.png?a=1&amp;b=2)`).querySelector('img');
  assert.deepEqual([image.getAttribute('alt'), image.getAttribute('src')], [`Q & A's "notes" <1>`, 'https://example.com/x.png?a=1&amp;b=2']);
  assert.equal(text(`![Q & A's "notes"](javascript:x)`, 'p'), `Q & A's "notes"`);
  // An autolink shows and links to the spelling inside its angle brackets.
  assert.deepEqual(links('<https://example.com/?a=1&b=2> <https://example.com/?a=1&amp;b=2> <me@example.com> <mailto:me@example.com>'), [
    ['https://example.com/?a=1&b=2', 'https://example.com/?a=1&b=2'],
    ['https://example.com/?a=1&amp;b=2', 'https://example.com/?a=1&amp;b=2'],
    ['me@example.com', 'mailto:me@example.com'],
    ['mailto:me@example.com', 'mailto:me@example.com'],
  ]);
  // An autolink meets the same depth limit as any link.
  for (const quotes of [31, 32]) {
    assert.match(renderToStaticMarkup(React.createElement(Markdown, { source: `${'> '.repeat(quotes)}<https://example.test/>` })), /data-muxui-markdown-error="MARKDOWN_DEPTH_LIMIT_EXCEEDED"/u);
  }
  // Entity-obscured destinations stay blocked without baseUrl and resolve under it, never to a script or another site.
  const obscured = '[a](&#x6A;avascript:alert(1)) [b](java&amp;#115;cript:alert(1)) [c](&#x2F;&#x2F;evil.example/) [d](&#47;&#47;evil.example/) <javascript:alert(1)> ![e](&#x6A;avascript:alert(1)) ![f](&#x2F;&#x2F;evil.example/x.png)';
  assert.equal(render(obscured).querySelectorAll('a, img').length, 0);
  assert.deepEqual([...render(obscured, 'https://base.example/docs/').querySelectorAll('a, img')].map((node) => node.getAttribute('href') ?? node.getAttribute('src')), [
    'https://base.example/docs/&#x6A;avascript:alert(1)',
    'https://base.example/docs/java&amp;#115;cript:alert(1)',
    'https://base.example/docs/&#x2F;&#x2F;evil.example/',
    'https://base.example/docs/&#47;&#47;evil.example/',
    'https://base.example/docs/&#x6A;avascript:alert(1)',
    'https://base.example/docs/&#x2F;&#x2F;evil.example/x.png',
  ]);
  // Escaped markup stays text and never becomes an element.
  const html = renderToStaticMarkup(React.createElement(Markdown, { source: '&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt; `<b>`' }));
  assert.doesNotMatch(html, /<script|<img|<b>/u);
  assert.equal(JSDOM.fragment(html).querySelector('p').textContent, '<script>alert(1)</script> <img src=x onerror=alert(1)> <b>');
  // Numeric references in text show as their characters, inside a dropped tag too; other named references show as typed.
  assert.equal(text('&#60;', 'p'), '<');
  assert.equal(text('&#169;', 'p'), '©');
  assert.equal(text('&copy;', 'p'), '&copy;');
  assert.equal(text('&#38;lt;', 'p'), '&lt;');
  assert.equal(text('a & b &#65;', 'p'), 'a & b A');
  assert.equal(text('<kbd>&#60;</kbd> &#60;', 'p'), '< <');
  assert.equal(text('<kbd>&#0; &#38;lt; a & b &#x41;</kbd> &#0; &#38;lt; a & b &#x41;', 'p'), '� &lt; a & b A � &lt; a & b A');
  assert.equal(text('`&#60;`', 'code'), '&#60;');
  assert.equal(render('![a &#60; b &#x3E;](https://example.com/x.png)').querySelector('img').getAttribute('alt'), 'a < b >');
  const numericScript = renderToStaticMarkup(React.createElement(Markdown, { source: '&#x3C;script&#x3E;alert(1)&#x3C;/script&#x3E;' }));
  assert.doesNotMatch(numericScript, /<script/u);
  assert.equal(JSDOM.fragment(numericScript).querySelector('p').textContent, '<script>alert(1)</script>');
  // A link inside another link keeps the inner link and shows the outer one's brackets and destination as text.
  assert.deepEqual(links('[a [b](https://example.com/b) c](javascript:alert(1))'), [['b', 'https://example.com/b']]);
  assert.equal(text('[a [b](https://example.com/b) c](javascript:alert(1))', 'p'), '[a b c](javascript:alert(1))');
});
test('TextEditor only accepts the finite owned document grammar', () => {
  const input = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi', marks: [{ type: 'link', attrs: { href: 'javascript:bad' } }] }] }, { type: 'script', content: [] }] };
  const nestedList = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] }, { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Child' }] }] }] }] }] }] };
  assert.equal(isTextEditorDocument(input), false);
  assert.equal(isTextEditorDocument(nestedList), true);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'heading', attrs: { level: '1' } }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'heading', attrs: { level: true } }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 } }] }), true);
  const orderedList = { type: 'doc', content: [{ type: 'orderedList', attrs: { start: 3, type: 'a' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }] }] }] };
  assert.equal(isTextEditorDocument(orderedList), true);
  assert.equal(isTextEditorDocument({ ...orderedList, content: [{ ...orderedList.content[0], attrs: { type: 'decimal' } }] }), false);
  assert.equal(isTextEditorDocument({ ...orderedList, content: [{ ...orderedList.content[0], attrs: { type: null } }] }), false);
  assert.deepEqual(normalizeTextEditorDocument({ ...orderedList, content: [{ ...orderedList.content[0], attrs: { type: 'a' } }] }), { ...orderedList, content: [{ ...orderedList.content[0], attrs: { type: 'a' } }] });
  assert.deepEqual(normalizeTextEditorDocument({ ...orderedList, content: [{ ...orderedList.content[0], attrs: { start: 3, type: 'decimal' } }] }), { type: 'doc', content: [{ type: 'orderedList', attrs: { start: 3 }, content: orderedList.content[0].content }] });
  assert.deepEqual(normalizeTextEditorDocument({ ...orderedList, content: [{ ...orderedList.content[0], attrs: { start: 3, type: null } }] }), { type: 'doc', content: [{ type: 'orderedList', attrs: { start: 3 }, content: orderedList.content[0].content }] });
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'diagonal' } }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: null } }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi', marks: [{ type: 'highlight' }] }] }] }), false);
  const tiptapColor = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'Red', marks: [{ type: 'textStyle', attrs: { backgroundColor: null, color: '#FF0000', fontFamily: null, fontSize: null, lineHeight: null } }, { type: 'bold' }] }] }] };
  assert.deepEqual(normalizeTextEditorDocument(tiptapColor), { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Red', marks: [{ type: 'textStyle', attrs: { color: '#ff0000' } }, { type: 'bold' }] }] }] });
  assert.equal(isTextEditorDocument({ ...tiptapColor, content: [{ ...tiptapColor.content[0], attrs: undefined, content: [{ ...tiptapColor.content[0].content[0], marks: [{ type: 'textStyle', attrs: { color: '#ff0000', fontSize: null } }] }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'text', text: 'Root text' }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'paragraph' }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'paragraph' }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'codeBlock' }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'blockquote', content: [{ type: 'text', text: 'Quote' }] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'image', attrs: { src: 'https://example.com/image.png', alt: 42 } }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'bulletList', content: [] }] }), false);
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'blockquote', content: [] }] }), false);
  // A rule holds nothing: strict validation refuses children that normalization would drop, an empty list included.
  assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'horizontalRule' }] }), true);
  for (const content of [[{ type: 'text', text: 'x' }], [{ type: 'paragraph' }], []]) {
    assert.equal(isTextEditorDocument({ type: 'doc', content: [{ type: 'horizontalRule', content }] }), false, JSON.stringify(content));
    assert.deepEqual(normalizeTextEditorDocument({ type: 'doc', content: [{ type: 'horizontalRule', content }] }), { type: 'doc', content: [{ type: 'horizontalRule' }] });
  }
  assert.deepEqual(normalizeTextEditorDocument({ type: 'doc', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }), { type: 'doc', content: [{ type: 'paragraph' }] });
  assert.deepEqual(normalizeTextEditorDocument({ type: 'doc', content: [{ type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'const draft = true;' }] }] }), { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'const draft = true;' }] }] });
  assert.deepEqual(normalizeTextEditorDocument(input), { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }] });
  assert.doesNotThrow(() => renderToStaticMarkup(React.createElement(TextEditor, { defaultValue: input, disabled: true, toolbar: 'advanced' })));
});

test('TextEditor only accepts portable HTTP image URLs', () => {
  const documentWithImage = (src) => ({ type: 'doc', content: [{ type: 'image', attrs: { src } }] });
  assert.equal(isTextEditorDocument(documentWithImage('https://example.com/object-id')), true);
  assert.equal(isTextEditorDocument(documentWithImage('http://example.com/object-id')), true);
  assert.equal(isTextEditorDocument(documentWithImage('blob:https://example.com/object-id')), false);
  assert.equal(isTextEditorDocument(documentWithImage('data:image/png;base64,abc')), false);
  assert.equal(isTextEditorDocument(documentWithImage('file:///tmp/image.png')), false);
  assert.equal(isTextEditorDocument(documentWithImage('https://user:pass@example.com/object-id')), false);
});

// The pattern the mailto user-name check replaced, kept as the oracle for the linear check, with `[^]` where it had `.`:
// a line separator between the colon and the @ no longer hides a user name, as the normalized address escapes it.
const backtrackingMailtoUserName = /^mailto:[^/?#]*:[^]*@/iu;
const documentWithLink = (href) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href } }] }] }] });

test('TextEditor refuses a mailto link that names a user and password, as the earlier pattern did', () => {
  assert.equal(isTextEditorDocument(documentWithLink('mailto:me@example.com')), true);
  assert.equal(isTextEditorDocument(documentWithLink('mailto:user:pass@example.com')), false);
  assert.equal(isTextEditorDocument(documentWithLink('mailto:me@example.com?subject=a:b@c')), true);
  // Every address of up to five characters from the ones the rule reads, between two letters so none is trimmed.
  const alphabet = ['x', ':', '@', '/', '?', '#', ' ', ' '];
  let middles = [''];
  for (let length = 1; length <= 5; length += 1) {
    middles = middles.flatMap((middle) => alphabet.map((character) => middle + character));
    for (const middle of middles) {
      const href = `mailto:x${middle}x`;
      assert.equal(isTextEditorDocument(documentWithLink(href)), !backtrackingMailtoUserName.test(href), JSON.stringify(href));
    }
  }
});

// The editor's module, which the work counts below load in processes of their own.
const EDITOR = new URL('../src/text-editor/index.ts', import.meta.url);

test('TextEditor checks a long mailto address with linear work', async (context) => {
  // A quadratic check adds four times as much work from 4,000 to 8,000 colons as from 2,000 to 4,000; the earlier pattern
  // did not finish a megabyte within a minute.
  await assertLinearWork('mailto', EDITOR, (size) => {
    const href = `mailto:${':'.repeat(size)}`;
    return [['isTextEditorDocument', documentWithLink(href)], ['normalizeTextEditorDocument', documentWithLink(href)], ['isTextEditorDocument', documentWithLink(`${href}@example.com`)]];
  }, 2_000, { log: (line) => context.diagnostic(line) });
  const href = `mailto:${':'.repeat(1_000_000)}`;
  assert.equal(isTextEditorDocument(documentWithLink(href)), true);
  assert.deepEqual(normalizeTextEditorDocument(documentWithLink(href)), documentWithLink(href));
  // With an @ after them, the colons read as a user name and password, and the address is refused.
  assert.equal(isTextEditorDocument(documentWithLink(`${href}@example.com`)), false);
});
test('Resizable is server-renderable with separator ARIA bounds', () => {
  const html = renderToStaticMarkup(React.createElement(Resizable, { defaultSizes: { left: 40, right: 60 } }, React.createElement(ResizablePanel, { id: 'left', minSize: 20 }), React.createElement(ResizableHandle, { id: 'split', before: 'left', after: 'right', 'aria-label': 'Resize panes' }), React.createElement(ResizablePanel, { id: 'right', minSize: 20 })));
  assert.match(html, /role="separator"/u); assert.match(html, /aria-valuenow="40"/u);
});
test('closed Lightbox does not render content or call renderContent during SSR', () => {
  let calls = 0;
  const html = renderToStaticMarkup(React.createElement(Lightbox, { items: [{ key: 'one', label: 'One' }] }, React.createElement(LightboxTrigger, { itemKey: 'one' }, 'Open'), React.createElement(LightboxBackdrop, null, React.createElement(LightboxPopup, null, React.createElement(LightboxContent, { renderContent: () => { calls += 1; return 'content'; } })) )));
  assert.equal(calls, 0); assert.doesNotMatch(html, /muxui-lightbox__content/u); assert.match(html, /Open/u);
});

test('Markdown filters credential URLs, keeps safe images, and bounds inline token work', () => {
  const html = renderToStaticMarkup(React.createElement(Markdown, { source: '[bad](https://user:pass@example.com) ![bad](https://user:pass@example.com/x) [good](https://example.com) ![good](https://example.com/x)' }));
  assert.doesNotMatch(html, /user:pass/u);
  assert.match(html, /href="https:\/\/example.com"/u);
  assert.match(html, /src="https:\/\/example.com\/x"/u);
  const invalidBase = renderToStaticMarkup(React.createElement(Markdown, { source: '[relative](./guide)', baseUrl: 'https://user:pass@example.com/', invalidFallback: 'Blocked' }));
  assert.match(invalidBase, /MARKDOWN_INVALID_BASE_URL/u);
  const manyLinks = Array.from({ length: 5_001 }, () => '[x](http://x)\n').join('');
  const bounded = renderToStaticMarkup(React.createElement(Markdown, { source: manyLinks, invalidFallback: 'Blocked' }));
  assert.match(bounded, /MARKDOWN_NODE_LIMIT_EXCEEDED/u);
});

test('TextEditor preserves rich marks and controlled formatting actions when mounted', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const changes = [];
  const value = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'Draft', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: '#3b82f6', fontFamily: 'serif', fontSize: '18px' } }] }] }] };
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(TextEditor, { value, onChange: (next) => changes.push(next), toolbar: 'advanced', floating: true })));
    const editor = document.querySelector('.ProseMirror');
    assert.ok(editor);
    assert.ok(document.querySelector('.muxui-text-editor__toolbar--advanced.muxui-text-editor__toolbar--floating'));
    assert.match(editor.innerHTML, /font-size: 18px/u);
    const controlled = { ...value, content: [{ ...value.content[0], content: [{ ...value.content[0].content[0], marks: [{ type: 'textStyle', attrs: { color: '#3b82f6', fontFamily: 'serif', fontSize: '20px' } }] }] }] };
    await act(async () => root.render(React.createElement(TextEditor, { value: controlled, onChange: (next) => changes.push(next), toolbar: 'advanced', floating: true })));
    assert.match(document.querySelector('.ProseMirror').innerHTML, /font-size: 20px/u);
    assert.ok(document.querySelector('[aria-label="Font family"]'));
    assert.ok(document.querySelector('[aria-label="Text color"]'));
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

// An omitted defaultValue is normalized like any other, which copies the empty document. Handing the editor the shared constant itself
// would let a change to what normalizeTextEditorDocument(undefined) returns show up in an editor that mounts after it.
test('TextEditor never lends its editor the shared empty document when defaultValue is omitted', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const shared = normalizeTextEditorDocument(undefined);
  const original = shared.content[0];
  function Parent() {
    React.useLayoutEffect(() => {
      shared.content[0] = { type: 'paragraph', content: [{ type: 'text', text: 'LEAK' }] };
    }, []);
    return React.createElement(TextEditor, { 'aria-label': 'Draft', toolbar: false });
  }
  let editor;
  let destroyed;
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(Parent)));
    editor = document.querySelector('.ProseMirror').editor;
    destroyed = new Promise((resolve) => editor.on('destroy', resolve));
    assert.equal(document.querySelector('.ProseMirror').textContent, '');
    assert.deepEqual(normalizeTextEditorDocument(editor.getJSON()), { type: 'doc', content: [{ type: 'paragraph' }] });
  } finally {
    shared.content[0] = original;
    await act(async () => root?.unmount());
    // Tiptap destroys the editor after the unmount; the window it reads must still exist.
    if (editor && !editor.isDestroyed) await destroyed;
    restore();
    dom.window.close();
  }
});

test('TextEditor normalizes its enabled Tiptap output into a strict portable round trip', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const changes = [];
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(TextEditor, { onChange: (next) => changes.push(next), toolbar: 'advanced' })));
    const editor = document.querySelector('.ProseMirror').editor;
    await act(async () => editor.commands.setContent('<p>one<br>two <s>strike</s> <code>inline</code> <a href="https://example.com">link</a></p><hr><ol start="3" type="a"><li>item</li></ol><pre><code class="language-js">const x = 1</code></pre><img src="https://example.com/image.png" alt="Image"><img src="https://example.com/default-image.png">'));
    const portable = changes.at(-1);
    assert.deepEqual(portable, {
      type: 'doc', content: [
        { type: 'paragraph', content: [
          { type: 'text', text: 'one' }, { type: 'hardBreak' }, { type: 'text', text: 'two ' },
          { type: 'text', text: 'strike', marks: [{ type: 'strike' }] }, { type: 'text', text: ' ' },
          { type: 'text', text: 'inline', marks: [{ type: 'code' }] }, { type: 'text', text: ' ' },
          { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] },
        ] },
        { type: 'horizontalRule' },
        { type: 'orderedList', attrs: { start: 3, type: 'a' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }] },
        { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'const x = 1' }] },
        { type: 'image', attrs: { src: 'https://example.com/image.png', alt: 'Image' } },
        { type: 'image', attrs: { src: 'https://example.com/default-image.png' } },
        { type: 'paragraph' },
      ],
    });
    assert.equal(isTextEditorDocument(portable), true);
    await act(async () => root.render(React.createElement(TextEditor, { value: portable, onChange: (next) => changes.push(next), toolbar: 'advanced' })));
    assert.deepEqual(normalizeTextEditorDocument(document.querySelector('.ProseMirror').editor.getJSON()), portable);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('TextEditor reconciles controlled edits without requiring a parent rerender', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const value = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft' }] }] };
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(TextEditor, { value, onChange: () => {}, 'aria-label': 'Document editor', required: true })));
    const editor = document.querySelector('.ProseMirror');
    assert.equal(editor?.getAttribute('aria-label'), 'Document editor');
    assert.equal(document.querySelector('.muxui-text-editor')?.hasAttribute('aria-label'), false);
    assert.equal(editor?.getAttribute('aria-required'), 'true');
    await act(async () => { editor.editor.commands.insertContent(' Changed'); });
    assert.equal(editor.textContent, 'Draft');
    await act(async () => { editor.dispatchEvent(new window.CompositionEvent('compositionstart', { bubbles: true })); });
    await act(async () => { editor.editor.commands.insertContent(' composing'); });
    assert.match(editor.textContent, /composing/u);
    await act(async () => { editor.dispatchEvent(new window.CompositionEvent('compositionend', { bubbles: true })); });
    await act(async () => { await Promise.resolve(); });
    assert.equal(editor.textContent, 'Draft');
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

// Mounts a plain-text editor with a character limit; edits go through Tiptap commands, each its own undo step.
const limitDocument = (text) => ({ type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined }] });
async function mountLimitEditor({ limit, ...props }) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const root = createRoot(document.querySelector('#root'));
  const changes = [];
  const render = (next) => act(async () => root.render(React.createElement(TextEditor, {
    limit, toolbar: false, 'aria-label': 'Limited', onChange: (value) => changes.push(value.content[0].content?.[0].text ?? ''), ...props, ...next,
  })));
  await render();
  const pm = document.querySelector('.ProseMirror');
  const { editor } = pm;
  const edit = (command) => act(async () => {
    command(editor.commands);
    editor.view.dispatch(closeHistory(editor.state.tr));
  });
  return {
    changes,
    render,
    text: () => editor.getText(),
    html: () => editor.getHTML(),
    undoSteps: () => undoDepth(editor.state),
    hint: () => document.querySelector('.muxui-text-editor__hint').textContent,
    // Types at the end of the text, or removes the last `count` characters.
    insert: (characters) => edit((commands) => commands.insertContentAt(editor.state.doc.content.size - 1, characters)),
    remove: (count) => edit((commands) => commands.deleteRange({ from: editor.state.doc.content.size - 1 - count, to: editor.state.doc.content.size - 1 })),
    undo: () => act(async () => { editor.commands.undo(); }),
    // Plain text pasted at the caret, through ProseMirror's paste handler, so Tiptap's paste rules run.
    paste: (text) => act(async () => {
      const event = new window.Event('paste', { bubbles: true, cancelable: true });
      event.clipboardData = { types: ['text/plain'], getData: (type) => (type === 'text/plain' ? text : '') };
      pm.dispatchEvent(event);
    }),
    async close() {
      await act(async () => root.unmount());
      restore();
      dom.window.close();
    },
  };
}

test('TextEditor refuses an over-limit edit before it applies, so one Undo reverts the last real edit', async () => {
  const t = await mountLimitEditor({ limit: 5, defaultValue: limitDocument('abc') });
  try {
    assert.equal(t.hint(), '2 characters left');
    await t.insert('de');
    assert.equal(t.text(), 'abcde');
    assert.equal(t.hint(), '0 characters left');
    await t.insert('f');
    assert.equal(t.text(), 'abcde', 'the over-limit insert never applies');
    assert.deepEqual(t.changes, ['abcde'], 'and is not reported');
    await t.undo();
    assert.equal(t.text(), 'abc', 'one Undo reverts the insert before it, not the refused one');
    assert.equal(t.hint(), '2 characters left');
  } finally {
    await t.close();
  }
});

test('TextEditor lets an over-limit document be edited down but never longer', async () => {
  const t = await mountLimitEditor({ limit: 5, defaultValue: limitDocument('abcdefgh') });
  try {
    assert.equal(t.hint(), '0 characters left');
    await t.insert('x');
    assert.equal(t.text(), 'abcdefgh', 'an over-limit document does not grow');
    await t.remove(1);
    assert.equal(t.text(), 'abcdefg', 'an edit that shortens it applies while it is still over the limit');
    await t.insert('x');
    assert.equal(t.text(), 'abcdefg');
    await t.remove(2);
    assert.equal(t.text(), 'abcde');
    await t.undo();
    assert.equal(t.text(), 'abcdefg', 'Undo returns to the over-limit text it came from');
    await t.remove(3);
    assert.equal(t.text(), 'abcd');
    assert.equal(t.hint(), '1 character left');
    await t.insert('x');
    assert.equal(t.text(), 'abcdx', 'an edit that fits applies once the document is within the limit');
    assert.deepEqual(t.changes, ['abcdefg', 'abcde', 'abcdefg', 'abcd', 'abcdx']);
  } finally {
    await t.close();
  }
});

test('TextEditor accepts a paste that fits once its paste rules apply, and Undo reverts it in one step', async () => {
  const t = await mountLimitEditor({ limit: 3, defaultValue: limitDocument('') });
  try {
    await t.paste('**abc**');
    assert.equal(t.html(), '<p><strong>abc</strong></p>', 'the delimiters become bold, leaving three characters');
    assert.equal(t.changes.length, 1, 'onChange runs once');
    await t.undo();
    assert.equal(t.text(), '', 'one Undo reverts the whole paste');
    assert.equal(t.undoSteps(), 0);
  } finally {
    await t.close();
  }
});

test('TextEditor refuses a paste that stays over the limit without a history step or onChange', async () => {
  const t = await mountLimitEditor({ limit: 3, defaultValue: limitDocument('ab') });
  try {
    await t.paste('**abc**');
    assert.equal(t.text(), 'ab', 'bold abc would still be longer than the limit');
    await t.paste('abcdefgh');
    assert.equal(t.text(), 'ab');
    assert.deepEqual(t.changes, []);
    assert.equal(t.undoSteps(), 0);
  } finally {
    await t.close();
  }
});

test('TextEditor shows a controlled value longer than the limit as given', async () => {
  const t = await mountLimitEditor({ limit: 5, value: limitDocument('abc') });
  try {
    await t.render({ value: limitDocument('abcdefgh') });
    assert.equal(t.text(), 'abcdefgh');
    assert.deepEqual(t.changes, [], 'the parent set it, so onChange stays quiet');
  } finally {
    await t.close();
  }
});

test('TextEditor scopes link shortcuts to editable instances and preserves callback ownership', async () => {
  const dom = new JSDOM('<!doctype html><button id="outside">Outside</button><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  let requests = 0;
  let prompts = 0;
  try {
    window.prompt = () => { prompts += 1; return 'https://example.com'; };
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(React.Fragment, null,
      React.createElement(TextEditor, { id: 'editable-editor', 'aria-label': 'Editable editor', toolbar: false, onLinkRequest: () => { requests += 1; } }),
      React.createElement(TextEditor, { id: 'read-only-editor', 'aria-label': 'Read-only editor', toolbar: false, readOnly: true, onLinkRequest: () => { requests += 1; } }),
    )));
    const editable = document.querySelector('#editable-editor');
    const readOnly = document.querySelector('#read-only-editor');
    assert.ok(editable);
    assert.ok(readOnly);
    await act(async () => document.querySelector('#outside').dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })));
    assert.deepEqual({ requests, prompts }, { requests: 0, prompts: 0 });
    await act(async () => editable.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })));
    assert.deepEqual({ requests, prompts }, { requests: 1, prompts: 0 });
    await act(async () => readOnly.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })));
    assert.deepEqual({ requests, prompts }, { requests: 1, prompts: 0 });
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('TextEditor advanced controls expose the color dialog and durable image URL action', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  let editor;
  let editorDestroyed;
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(TextEditor, { label: 'Document', toolbar: 'advanced' })));
    editor = document.querySelector('.ProseMirror')?.editor;
    assert.ok(editor, 'advanced TextEditor mounts its owned Tiptap instance');
    editorDestroyed = new Promise((resolve) => editor.on('destroy', resolve));
    assert.equal(document.querySelectorAll('.muxui-text-editor__select').length, 2);
    assert.equal(document.querySelectorAll('input[type="file"][accept="image/*"]').length, 0);
    assert.equal(document.querySelectorAll('[aria-label="Insert image"]').length, 1);
    const colorTrigger = document.querySelector('[aria-label="Text color"]');
    await act(async () => colorTrigger.click());
    assert.equal(document.querySelectorAll('.muxui-text-editor__color-swatch').length, 16);
    assert.equal(document.querySelector('[role="dialog"][aria-label="Text color picker"]') !== null, true);
    const customColor = document.querySelector('.muxui-text-editor__custom-color-field input');
    assert.ok(customColor);
    assert.equal(customColor.type, 'text');
    await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  } finally {
    await act(async () => root?.unmount());
    if (editor && !editor.isDestroyed) await editorDestroyed;
    dom.window.close();
    restore();
  }
});

// ProseMirror reads Mod as Meta where the platform Node reports is Apple's, and as Ctrl elsewhere.
const modKey = /Mac|iP(hone|[oa]d)/u.test(globalThis.navigator?.platform ?? '') ? { metaKey: true } : { ctrlKey: true };

// Mounts a TextEditor, or `Component` around one, and returns its parts, with `at(text)`, the position where `text` starts.
async function mountEditor(props, Component = TextEditor) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  // jsdom has no layout, so give ProseMirror's coordinate lookups empty rectangles.
  dom.window.Range.prototype.getClientRects = () => [];
  dom.window.Range.prototype.getBoundingClientRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 });
  const root = createRoot(document.querySelector('#root'));
  const render = (next) => act(async () => root.render(React.createElement(Component, { 'aria-label': 'Draft', ...props, ...next })));
  await render();
  const pm = document.querySelector('.ProseMirror');
  const { editor } = pm;
  const destroyed = new Promise((resolve) => editor.on('destroy', resolve));
  return {
    pm, editor, render,
    at(text) {
      let position;
      editor.state.doc.descendants((node, pos) => {
        if (position === undefined && node.isText && node.text.includes(text)) position = pos + node.text.indexOf(text);
      });
      return position;
    },
    select: (from, to = from) => act(async () => { pm.focus(); editor.commands.setTextSelection({ from, to }); }),
    shortcut: (key, init = {}) => act(async () => pm.dispatchEvent(new KeyboardEvent('keydown', { key, ...modKey, ...init, bubbles: true, cancelable: true }))),
    async close() {
      await act(async () => root.unmount());
      // Tiptap destroys the editor after the unmount; the window it reads must still exist.
      if (!editor.isDestroyed) await destroyed;
      restore();
      dom.window.close();
    },
  };
}

test('TextEditor toolbar tools show the formatting at the selection as the selection and formatting change', async () => {
  const t = await mountEditor({ toolbar: 'advanced', defaultValue: { type: 'doc', content: [
    { type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'plain ' }, { type: 'text', text: 'loud', marks: [{ type: 'bold' }] }] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'styled', marks: [{ type: 'textStyle', attrs: { fontFamily: 'serif', fontSize: '18px' } }] }] },
  ] } });
  try {
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Formatting"]');
    const tool = (name) => toolbar.querySelector(`[aria-label="${name}"]`);
    const pressed = () => [...toolbar.querySelectorAll('[aria-pressed="true"]')].map((node) => node.getAttribute('aria-label'));
    const filled = () => [...toolbar.querySelectorAll('.muxui-text-editor__btn--active')].map((node) => node.getAttribute('aria-label'));
    const fonts = () => [tool('Font family').value, tool('Font size').value];

    await t.select(t.at('plain') + 2);
    assert.deepEqual(pressed(), ['Align center'], 'a caret in centered plain text');
    assert.deepEqual(fonts(), ['Inter', '16px']);
    await t.select(t.at('loud'), t.at('loud') + 4);
    assert.deepEqual(pressed(), ['Bold', 'Align center'], 'selecting bold text presses Bold');
    await t.shortcut('i');
    assert.deepEqual(pressed(), ['Bold', 'Italic', 'Align center'], 'the italic shortcut presses Italic');
    await act(async () => tool('Italic').click());
    assert.deepEqual(pressed(), ['Bold', 'Align center'], 'pressing Italic removes italic and releases it');
    await act(async () => tool('Underline').click());
    await act(async () => tool('Align right').click());
    assert.deepEqual(pressed(), ['Bold', 'Underline', 'Align right']);
    assert.deepEqual(filled(), pressed(), 'every pressed tool, and only those, has the active fill');
    await t.select(t.at('item') + 1);
    assert.deepEqual(pressed(), ['Bullet list'], 'a caret in a list item presses Bullet list');
    await act(async () => tool('Bullet list').click());
    assert.deepEqual(pressed(), [], 'pressing Bullet list lifts the item out of the list');
    await t.select(t.at('styled') + 2);
    assert.deepEqual(fonts(), ['serif', '18px'], 'the font selects show the font at the caret');
    await t.select(t.at('plain') + 2);
    assert.deepEqual(fonts(), ['Inter', '16px']);

    // Picking a value applies it and the select keeps showing it, over a range and at a caret.
    const pick = (name, value) => act(async () => {
      tool(name).value = value;
      tool(name).dispatchEvent(new Event('change', { bubbles: true }));
    });
    await t.select(t.at('plain'), t.at('plain') + 5);
    await pick('Font family', 'monospace');
    await pick('Font size', '24px');
    assert.deepEqual(fonts(), ['monospace', '24px']);
    assert.deepEqual(t.editor.state.doc.nodeAt(t.at('plain')).marks.map(({ type, attrs }) => [type.name, attrs.fontFamily, attrs.fontSize]), [['textStyle', 'monospace', '24px']]);
    await t.select(t.at('item') + 1);
    assert.deepEqual(fonts(), ['Inter', '16px']);
    await pick('Font family', 'cursive');
    assert.deepEqual(fonts(), ['cursive', '16px'], 'a font picked at a caret shows until the caret moves');
    assert.equal(t.editor.getAttributes('textStyle').fontFamily, 'cursive');
  } finally {
    await t.close();
  }
});

test('TextEditor bubble menu tools show the formatting of the selection as it changes', async () => {
  const t = await mountEditor({ toolbar: false, bubbleMenu: true, defaultValue: { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'plain ' }, { type: 'text', text: 'loud', marks: [{ type: 'bold' }] }] },
  ] } });
  try {
    const pressed = () => [...document.querySelectorAll('[aria-label="Selection formatting"] [aria-pressed="true"]')].map((node) => node.getAttribute('aria-label'));
    await t.select(t.at('plain'), t.at('plain') + 5);
    assert.deepEqual(pressed(), []);
    await t.shortcut('i');
    assert.deepEqual(pressed(), ['Italic'], 'the italic shortcut presses Italic');
    await t.select(t.at('loud'), t.at('loud') + 4);
    assert.deepEqual(pressed(), ['Bold'], 'a new selection shows its own formatting');
  } finally {
    await t.close();
  }
});

test('TextEditor content is a multiline textbox that names its placeholder while the document is empty and editable', async () => {
  const t = await mountEditor({ toolbar: false, placeholder: 'Write a note' });
  try {
    // The stylesheet draws the placeholder on the empty paragraph Tiptap's Placeholder marks.
    const drawn = () => t.pm.querySelector('p.is-editor-empty:first-child') !== null;
    assert.equal(t.pm.getAttribute('role'), 'textbox');
    assert.equal(t.pm.getAttribute('aria-multiline'), 'true', 'Enter starts a new paragraph, so the textbox is multiline');
    assert.equal(drawn(), true);
    assert.equal(t.pm.getAttribute('aria-placeholder'), 'Write a note', 'the empty editor names the placeholder it draws');
    await act(async () => { t.editor.commands.insertContent('Hi'); });
    assert.equal(drawn(), false);
    assert.equal(t.pm.hasAttribute('aria-placeholder'), false, 'text replaces the placeholder');
    await act(async () => { t.editor.commands.clearContent(true); });
    assert.equal(drawn(), true);
    assert.equal(t.pm.getAttribute('aria-placeholder'), 'Write a note', 'emptying the editor brings it back');
    await t.render({ readOnly: true });
    assert.equal(drawn(), false);
    assert.equal(t.pm.hasAttribute('aria-placeholder'), false, 'a read-only editor draws no placeholder');
    assert.equal(t.pm.getAttribute('aria-multiline'), 'true');
    await t.render({ readOnly: false });
    assert.equal(t.pm.getAttribute('aria-placeholder'), 'Write a note');
  } finally {
    await t.close();
  }
  const blank = await mountEditor({ toolbar: false });
  try {
    assert.equal(blank.pm.hasAttribute('aria-placeholder'), false, 'no placeholder, no attribute');
  } finally {
    await blank.close();
  }
});

test('TextEditor draws and names a placeholder changed after mount, the same text in both', async () => {
  const t = await mountEditor({ toolbar: false, placeholder: 'Write a note' });
  try {
    // The stylesheet draws the empty paragraph's data-placeholder.
    const shown = () => [t.pm.querySelector('p.is-editor-empty')?.getAttribute('data-placeholder'), t.pm.getAttribute('aria-placeholder')];
    assert.deepEqual(shown(), ['Write a note', 'Write a note']);
    await t.render({ placeholder: 'Write a reply' });
    assert.deepEqual(shown(), ['Write a reply', 'Write a reply'], 'a new placeholder replaces the drawn and the named one');
    await t.render({ placeholder: '' });
    assert.deepEqual(shown(), ['', null], 'an emptied placeholder draws and names nothing');
    await t.render({ placeholder: 'Write a note' });
    assert.deepEqual(shown(), ['Write a note', 'Write a note']);
  } finally {
    await t.close();
  }
});

test('TextEditor marks its formatting tools as toggles and the Generate with AI action as no toggle', async () => {
  const t = await mountEditor({ toolbar: 'advanced', onGenerate() {} });
  try {
    const tool = (name) => document.querySelector(`[role="toolbar"][aria-label="Formatting"] [aria-label="${name}"]`);
    assert.equal(tool('Bold').getAttribute('aria-pressed'), 'false');
    assert.equal(tool('Align left').getAttribute('aria-pressed'), 'false');
    assert.ok(tool('Generate with AI'));
    assert.equal(tool('Generate with AI').hasAttribute('aria-pressed'), false, 'an action is not pressed or released');
  } finally {
    await t.close();
  }
});

const text = (value, marks) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const paragraph = (...content) => ({ type: 'paragraph', ...(content.length ? { content } : {}) });
const linkMark = (href) => ({ type: 'link', attrs: { href } });

// mountEditor with the handle: `execute` returns what the command returned, and `json` is the portable document.
async function mountCommandEditor(props, Component) {
  const handle = React.createRef();
  const changes = [];
  const t = await mountEditor({ ref: handle, toolbar: false, onChange: (value) => changes.push(value), ...props }, Component);
  return {
    ...t,
    changes,
    handle,
    async execute(command) {
      let result;
      await act(async () => { result = handle.current.execute(command); });
      return result;
    },
    json: () => normalizeTextEditorDocument(t.editor.getJSON()),
    content: (index = 0) => normalizeTextEditorDocument(t.editor.getJSON()).content[index].content,
    selection: () => [t.editor.state.selection.from, t.editor.state.selection.to],
    undoSteps: () => undoDepth(t.editor.state),
    undo: () => act(async () => { t.editor.commands.undo(); }),
    redo: () => act(async () => { t.editor.commands.redo(); }),
    // Text typed at the caret the way the browser's input does: with the marks held for typing, or the caret's.
    type: (value) => act(async () => { t.editor.view.dispatch(t.editor.state.tr.insertText(value)); }),
    // The links in the editor's own document, before the portable document drops any the rule refuses.
    links() {
      const found = [];
      t.editor.state.doc.descendants((node) => {
        const link = node.marks.find((mark) => mark.type.name === 'link');
        if (link) found.push([node.text, link.attrs.href]);
      });
      return found;
    },
  };
}

test('TextEditor strike and inline code commands toggle over a range and at a caret', async () => {
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [paragraph(text('plain words'))] } });
  try {
    await t.select(t.at('plain'), t.at('plain') + 5);
    assert.equal(await t.execute({ type: 'strike' }), true);
    assert.deepEqual(t.content(), [text('plain', [{ type: 'strike' }]), text(' words')]);
    assert.equal(await t.execute({ type: 'strike' }), true);
    assert.deepEqual(t.content(), [text('plain words')], 'a second strike removes it');
    assert.equal(await t.execute({ type: 'code' }), true);
    assert.deepEqual(t.content(), [text('plain', [{ type: 'code' }]), text(' words')]);
    // At a caret the mark waits for the next typed text.
    await t.select(t.at('words') + 5);
    assert.equal(await t.execute({ type: 'strike' }), true);
    assert.deepEqual(t.content(), [text('plain', [{ type: 'code' }]), text(' words')], 'nothing changes until text is typed');
    assert.equal(await t.execute({ type: 'text', text: '!' }), true);
    assert.deepEqual(t.content().at(-1), text('!', [{ type: 'strike' }]));
    await t.render({ readOnly: true });
    assert.equal(await t.execute({ type: 'strike' }), false, 'a read-only editor refuses them');
    assert.equal(await t.execute({ type: 'code' }), false);
  } finally {
    await t.close();
  }
});

test('TextEditor heading and paragraph commands set the block and leave a block that already is one alone', async () => {
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [
    { type: 'heading', attrs: { level: 2 }, content: [text('Title')] },
    { type: 'blockquote', content: [paragraph(text('quoted'))] },
    { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('item'))] }] },
    { type: 'codeBlock', content: [text('code')] },
    // A last paragraph, so the editor appends none after the code block.
    paragraph(text('last')),
  ] } });
  try {
    const initial = t.json();
    await t.select(t.at('Title') + 2);
    assert.equal(await t.execute({ type: 'heading', level: 2 }), true, 'setting the current level succeeds');
    assert.deepEqual(t.json(), initial, 'and keeps the heading, where the editor shortcut would make it a paragraph');
    assert.deepEqual([t.changes.length, t.undoSteps()], [0, 0], 'reporting no change and adding no undo step');
    assert.equal(await t.execute({ type: 'heading', level: 4 }), true);
    assert.deepEqual(t.json().content[0], { type: 'heading', attrs: { level: 4 }, content: [text('Title')] });
    assert.equal(await t.execute({ type: 'paragraph' }), true);
    assert.deepEqual(t.json().content[0], paragraph(text('Title')));

    await t.select(t.at('quoted') + 1);
    assert.equal(await t.execute({ type: 'heading', level: 1 }), true);
    assert.deepEqual(t.json().content[1], { type: 'blockquote', content: [{ type: 'heading', attrs: { level: 1 }, content: [text('quoted')] }] }, 'a heading set in a quote stays in it');
    const quoted = t.json();
    assert.equal(await t.execute({ type: 'heading', level: 1 }), true);
    assert.deepEqual(t.json(), quoted, 'and setting it again leaves it there');

    await t.select(t.at('item') + 1);
    const listed = [t.json(), t.undoSteps()];
    assert.equal(await t.execute({ type: 'paragraph' }), true);
    assert.deepEqual([t.json(), t.undoSteps()], listed, 'a list item paragraph stays in its list');

    await t.select(t.at('code') + 1);
    assert.equal(await t.execute({ type: 'paragraph' }), true);
    assert.deepEqual(t.json().content[3], paragraph(text('code')), 'a code block becomes a paragraph');
    const before = t.json();
    assert.equal(await t.execute({ type: 'heading', level: 7 }), false, 'a level outside 1 to 6 is refused');
    assert.equal(await t.execute({ type: 'heading', level: 2.5 }), false);
    assert.deepEqual(t.json(), before);
    await t.render({ disabled: true });
    assert.equal(await t.execute({ type: 'heading', level: 3 }), false, 'a disabled editor refuses them');
    assert.equal(await t.execute({ type: 'paragraph' }), false);
  } finally {
    await t.close();
  }
});

test('TextEditor inserts plain text as typing does, and a horizontal rule', async () => {
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [
    paragraph(text('one '), text('loud', [{ type: 'bold' }])),
    { type: 'codeBlock', content: [text('let a')] },
  ] } });
  try {
    await t.select(t.at('loud') + 2);
    assert.equal(await t.execute({ type: 'text', text: 'XY' }), true);
    assert.deepEqual(t.content(), [text('one '), text('loXYud', [{ type: 'bold' }])], 'it takes the marks typed text would');
    assert.deepEqual(t.selection(), [t.at('loXYud') + 4, t.at('loXYud') + 4], 'and leaves the caret after it');
    await t.undo();
    assert.deepEqual(t.content(), [text('one '), text('loud', [{ type: 'bold' }])], 'one undo step takes it away');

    await t.select(t.at('one'), t.at('one') + 3);
    assert.equal(await t.execute({ type: 'text', text: 'a\nb' }), true);
    assert.deepEqual(t.content(), [text('a'), { type: 'hardBreak' }, text('b '), text('loud', [{ type: 'bold' }])], 'it replaces the selection, a line break becoming a hard break');
    await t.select(t.at('let a') + 5);
    assert.equal(await t.execute({ type: 'text', text: '\r\nlet b' }), true);
    assert.deepEqual(t.json().content[1], { type: 'codeBlock', content: [text('let a\nlet b')] }, 'a code block keeps the line break as text');
    assert.equal(await t.execute({ type: 'text', text: '' }), false, 'empty text inserts nothing');
    assert.equal(await t.execute({ type: 'text', text: 42 }), false);

    await t.select(t.at('loud') + 4);
    assert.equal(await t.execute({ type: 'horizontalRule' }), true);
    assert.deepEqual(t.json().content.slice(0, 2).map(({ type }) => type), ['paragraph', 'horizontalRule'], 'the rule follows the block it was inserted at');
  } finally {
    await t.close();
  }
});

// "see " + "docs" linked to a, "more" linked to b, " end"; then inline code, then a code block and a last paragraph, so the
// editor appends no paragraph of its own after the code block.
const linkedDocument = { type: 'doc', content: [
  paragraph(text('see '), text('docs', [linkMark('https://a.example/')]), text('more', [linkMark('https://b.example/')]), text(' end')),
  paragraph(text('mono', [{ type: 'code' }]), text(' tail')),
  { type: 'codeBlock', content: [text('block')] },
  paragraph(text('last')),
] };
const [linkA, linkB, linkC] = ['https://a.example/', 'https://b.example/', 'https://c.example/'];
async function withEditor(defaultValue, steps) {
  const t = await mountCommandEditor({ defaultValue });
  try {
    await steps(t);
  } finally {
    await t.close();
  }
}
const withLinkedEditor = (steps) => withEditor(linkedDocument, steps);

test('TextEditor link and unlink act on the whole link at a caret in one, the link the next typed text would take', async () => {
  // Inside a link, link gives all of it the new address and leaves the caret where it was.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs') + 2);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example' }), true);
    assert.deepEqual(t.content(), [text('see '), text('docs', [linkMark(linkC)]), text('more', [linkMark(linkB)]), text(' end')]);
    assert.deepEqual(t.selection(), [t.at('docs') + 2, t.at('docs') + 2]);
  });
  // Inside a link, unlink removes all of it.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('more') + 2);
    assert.equal(await t.execute({ type: 'unlink' }), true);
    assert.deepEqual(t.content(), [text('see '), text('docs', [linkMark(linkA)]), text('more end')]);
  });
  // At the end of a link the caret is in it, as typed text there would extend it, even with another link straight after.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('more'));
    assert.equal(await t.execute({ type: 'unlink' }), true);
    assert.deepEqual(t.content(), [text('see docs'), text('more', [linkMark(linkB)]), text(' end')]);
  });
  // At the start of a link the caret is outside it, so nothing is unlinked there.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'unlink' }), true);
    assert.deepEqual(t.content(), linkedDocument.content[0].content);
  });
  // Over a range, unlink removes the link from the selected text only, as before.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs') + 1, t.at('docs') + 3);
    await t.execute({ type: 'unlink' });
    assert.deepEqual(t.content().slice(0, 4), [text('see '), text('d', [linkMark(linkA)]), text('oc'), text('s', [linkMark(linkA)])]);
  });
});

test('TextEditor link with text inserts or replaces the link text, linked, and typing after it is not linked', async () => {
  // At a caret outside a link the text is inserted with the marks typed text would take.
  await withLinkedEditor(async (t) => {
    await t.select(t.at(' end') + 4);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: ' guide' }), true);
    assert.deepEqual(t.content().slice(-2), [text(' end'), text(' guide', [linkMark(linkC)])]);
    assert.deepEqual(t.selection(), [t.at(' guide') + 6, t.at(' guide') + 6], 'the caret follows the link');
    assert.equal(await t.execute({ type: 'text', text: '!' }), true);
    assert.deepEqual(t.content().at(-1), text('!'), 'the next typed text is not linked');
  });
  // In a link, the text replaces all of it, and so does a selection.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('more') + 1);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'other' }), true);
    assert.deepEqual(t.content(), [text('see '), text('docs', [linkMark(linkA)]), text('other', [linkMark(linkC)]), text(' end')]);
    await t.select(t.at('see'), t.at('see') + 3);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'look\nhere' }), true);
    assert.deepEqual(t.content()[0], text('look here', [linkMark(linkC)]), 'a line break in the text becomes a space');
  });
  // One undo step takes an inserted link away, its text and address together.
  await withLinkedEditor(async (t) => {
    const before = t.json();
    await t.select(t.at(' tail') + 5);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: ' here' }), true);
    await t.undo();
    assert.deepEqual(t.json(), before);
  });
  // Without text, a caret outside a link keeps the link for the next typed text, as before.
  await withLinkedEditor(async (t) => {
    await t.select(t.at(' end') + 4);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example' }), true);
    assert.deepEqual(t.content(), linkedDocument.content[0].content, 'nothing is inserted');
    await t.execute({ type: 'text', text: 'x' });
    assert.deepEqual(t.content().at(-1), text('x', [linkMark(linkC)]));
  });
  // Nothing is linked in inline code or a code block, for a refused address, or for empty text.
  await withLinkedEditor(async (t) => {
    const before = t.json();
    await t.select(t.at('mono') + 2);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'x' }), false, 'inline code takes no link');
    await t.select(t.at('block') + 1, t.at('block') + 3);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example' }), false, 'nor does a code block');
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'x' }), false);
    await t.select(t.at(' tail') + 2);
    assert.equal(await t.execute({ type: 'link', href: 'javascript:alert(1)', text: 'x' }), false, 'a refused address');
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: '' }), false, 'empty text');
    assert.deepEqual(t.json(), before);
  });
});

test('TextEditor commands that the character limit refuses return false and change nothing', async () => {
  const t = await mountCommandEditor({ limit: 5, defaultValue: { type: 'doc', content: [paragraph(text('abcd'))] } });
  try {
    const before = t.json();
    await t.select(t.at('abcd') + 4);
    assert.equal(await t.execute({ type: 'text', text: 'xy' }), false, 'text past the limit');
    assert.equal(await t.execute({ type: 'link', href: 'https://example.com', text: 'xy' }), false, 'a link whose text passes it');
    assert.equal(await t.execute({ type: 'horizontalRule' }), false, 'a rule, whose block break counts two characters');
    assert.equal(await t.execute({ type: 'image', src: 'https://example.com/a.png' }), false, 'an image, which the limit refused while the command still reported true');
    assert.deepEqual([t.json(), t.changes], [before, []]);
    assert.equal(await t.execute({ type: 'text', text: 'x' }), true, 'text that fits applies');
  } finally {
    await t.close();
  }
});

// A paragraph that starts with a link, where ProseMirror gives a caret at its start the marks of the text after it.
const leadingLink = { type: 'doc', content: [paragraph(text('lead', [linkMark(linkA)]), text(' rest')), paragraph(text('last'))] };

test('TextEditor reports a caret at the start of a link that starts a paragraph as outside the link', async () => {
  const reports = [];
  const t = await mountCommandEditor({ defaultValue: leadingLink, onFormattingChange: (formatting) => reports.push(formatting) });
  try {
    assert.equal(reports.at(-1).link, null, 'the first caret, at the start of the link, is outside it');
    await t.select(t.at('lead') + 2);
    await t.select(t.at('lead'));
    assert.equal(reports.at(-1).link, null, 'and so is a caret moved there');
  } finally {
    await t.close();
  }
});

test('TextEditor link and unlink at the start of a link that starts a paragraph leave that link alone', async () => {
  await withEditor(leadingLink, async (t) => {
    await t.select(t.at('lead'));
    assert.equal(await t.execute({ type: 'unlink' }), true);
    assert.deepEqual(t.content(), leadingLink.content[0].content, 'unlink there leaves the link');
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'new ' }), true);
    assert.deepEqual(t.content(), [text('new ', [linkMark(linkC)]), text('lead', [linkMark(linkA)]), text(' rest')], 'a label goes before the link and leaves its text');
  });
});

test('TextEditor typing at the start of a link that starts a paragraph does not extend the link', async () => {
  await withEditor(leadingLink, async (t) => {
    await t.select(t.at('lead'));
    await t.type('x');
    assert.deepEqual(t.content()[0], text('x'), 'text typed there does not take the link');
  });
  // A mark command run there first holds the marks for typing without the link too.
  await withEditor(leadingLink, async (t) => {
    assert.deepEqual(t.selection(), [t.at('lead'), t.at('lead')], 'the caret starts there');
    assert.equal(await t.execute({ type: 'italic' }), true);
    await t.type('x');
    assert.deepEqual(t.content()[0], text('x', [{ type: 'italic' }]), 'text typed after italic there takes italic, not the link');
  });
});

test('TextEditor keeps a command that leaves the document as it was out of the undo steps of the typing around it', async () => {
  const centered = { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('abcd')] }] };
  await withEditor(centered, async (t) => {
    await t.select(t.at('abcd') + 2);
    await t.type('x');
    // Align to the alignment the paragraph has, and unlink where there is no link: neither changes the document.
    await t.execute({ type: 'align', value: 'center' });
    await t.execute({ type: 'unlink' });
    await t.type('y');
    assert.equal(t.undoSteps(), 1, 'the typing stays one undo step');
    await t.undo();
    assert.deepEqual(t.content(), [text('abcd')]);
  });
});

test('TextEditor makes each accepted command its own undo and redo step, apart from the typing after it', async () => {
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [paragraph(text('ab'))] } });
  try {
    await t.select(t.at('ab') + 2);
    await t.execute({ type: 'text', text: 'X' });
    await t.execute({ type: 'text', text: 'Y' });
    await t.type('z');
    assert.equal(t.undoSteps(), 3, 'two commands and the typing');
    await t.undo();
    assert.deepEqual(t.content(), [text('abXY')], 'undo takes the typing alone');
    await t.undo();
    assert.deepEqual(t.content(), [text('abX')], 'then the last command alone');
    await t.redo();
    assert.deepEqual(t.content(), [text('abXY')], 'and redo brings that command back alone');
  } finally {
    await t.close();
  }
});

test('TextEditor heading at the current level of a one-heading document dispatches nothing', async () => {
  // Setting the level again does not let the editor append a paragraph after the heading.
  await withEditor({ type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [text('Title')] }] }, async (t) => {
    const before = [t.json(), t.changes.length, t.undoSteps()];
    assert.equal(await t.execute({ type: 'heading', level: 2 }), true);
    assert.deepEqual([t.json(), t.changes.length, t.undoSteps()], before);
  });
});

test('TextEditor paragraph over paragraphs in list items dispatches nothing, so they keep their alignment', async () => {
  const centered = (value) => ({ type: 'listItem', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text(value)] }] });
  await withEditor({ type: 'doc', content: [{ type: 'bulletList', content: [centered('one'), centered('two')] }, paragraph(text('last'))] }, async (t) => {
    await t.select(t.at('one') + 1, t.at('two') + 1);
    const before = [t.json(), t.changes.length, t.undoSteps()];
    assert.equal(await t.execute({ type: 'paragraph' }), true);
    assert.deepEqual([t.json(), t.changes.length, t.undoSteps()], before);
  });
});

test('TextEditor link with text replaces a whole-document selection with the link', async () => {
  for (const content of [[paragraph(text('only words'))], [paragraph(text('one')), { type: 'heading', attrs: { level: 2 }, content: [text('two')] }, paragraph(text('three'))]]) {
    const t = await mountCommandEditor({ defaultValue: { type: 'doc', content } });
    try {
      await act(async () => { t.pm.focus(); t.editor.commands.selectAll(); });
      assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: 'all new' }), true, `after Select All in ${content.length} blocks`);
      assert.deepEqual(t.json().content, [paragraph(text('all new', [linkMark(linkC)]))]);
    } finally {
      await t.close();
    }
  }
});

// A link, a bold word, and a last paragraph; `marksOf` names the marks of the text node that is exactly `value`.
const markedDocument = { type: 'doc', content: [paragraph(text('see '), text('docs', [linkMark(linkA)]), text(' end')), paragraph(text('loud', [{ type: 'bold' }])), paragraph(text('last'))] };
const marksOf = (t, value) => t.json().content.flatMap(({ content = [] }) => content).find((node) => node.text === value)?.marks?.map(({ type }) => type).sort();

test('TextEditor link at a caret in a link keeps a mark switched on there for the next typed text', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs') + 2);
    await t.shortcut('b');
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example' }), true);
    await t.type('x');
    assert.deepEqual(marksOf(t, 'x'), ['bold', 'link'], 'a new address keeps the bold switched on at the caret');
  });
});

test('TextEditor unlink at a caret keeps a mark switched on there for the next typed text', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs') + 2);
    await t.shortcut('b');
    assert.equal(await t.execute({ type: 'unlink' }), true);
    await t.type('x');
    assert.deepEqual(marksOf(t, 'x'), ['bold'], 'unlink keeps it too');
  });
});

test('TextEditor text ending in a line break keeps its marks for the next typed text', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('loud') + 4);
    assert.equal(await t.execute({ type: 'text', text: '!\n' }), true);
    await t.type('y');
    assert.deepEqual(marksOf(t, 'y'), ['bold'], 'text after a trailing line break stays bold');
  });
});

test('TextEditor link with text, undone and redone, leaves the next typed text unlinked as it did at first', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at(' end') + 4);
    assert.equal(await t.execute({ type: 'link', href: 'https://c.example', text: ' guide' }), true);
    await t.undo();
    await t.redo();
    await t.type('!');
    assert.deepEqual(t.content().at(-1), text('!'), 'after a redo of the label, typed text is not linked');
  });
  // A label just before a link to the same address joins that link, so the caret after it is inside one link.
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    await t.undo();
    await t.redo();
    await t.type('!');
    assert.deepEqual(t.content(), [text('see '), text('new', [linkMark(linkA)]), text('!'), text('docs', [linkMark(linkA)]), text('more', [linkMark(linkB)]), text(' end')], 'after a redo of a label that joined a link, typed text is not linked');
  });
});

test('TextEditor link with text in place of a whole link, undone, leaves typing at the restored link end extending it', async () => {
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs') + 4);
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'guide' }), true);
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content().slice(0, 2), [text('see '), text('docs!', [linkMark(linkA)])], 'typed text joins the restored link, as before the label');
  });
});

// The first paragraph of markedDocument after a label that joined the link to the same address, with `!` typed straight after it.
const typedAfterLabel = [text('see '), text('new', [linkMark(linkA)]), text('!'), text('docs', [linkMark(linkA)]), text(' end')];
// Or with `!` typed as any caret inside that one link types: into the link.
const typedInOneLink = (content) => content.length === 3 && content[1].text.includes('!') && content[1].marks?.[0]?.type === 'link';

test('TextEditor link with text, through undo and redo steps in a row, leaves the next typed text after the label unlinked', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    const label = t.selection()[0];
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    // The alignment and the label undone, both redone, then the alignment undone again, back to the caret after the label.
    for (const step of ['undo', 'undo', 'redo', 'redo', 'undo']) await t[step]();
    assert.deepEqual(t.selection(), [label, label]);
    await t.type('!');
    assert.deepEqual(t.content(), typedAfterLabel);
  });
});

test('TextEditor link with text, then a deletion from the caret after it undone, leaves the next typed text unlinked', async () => {
  // Backspace and Delete at that caret, and a deletion across it, each also followed by a command that leaves the document as
  // it was, which the undo maps the caret through.
  for (const [key, offset, size] of [['Backspace', -1, 1], ['Delete', 0, 1], ['A deletion across it', -1, 2]]) {
    for (const between of [false, true]) {
      await withEditor(markedDocument, async (t) => {
        await t.select(t.at('docs'));
        assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
        const label = t.selection()[0];
        await act(async () => { t.editor.view.dispatch(t.editor.state.tr.delete(label + offset, label + offset + size)); });
        if (between) {
          await t.select(t.at('last'), t.at('last') + 4);
          assert.equal(await t.execute({ type: 'text', text: 'last' }), true);
        }
        await t.undo();
        await t.type('!');
        assert.deepEqual(t.content(), typedAfterLabel, `${key}${between ? ' and a command that changed nothing' : ''}`);
      });
    }
  }
});

test('TextEditor undo and redo past a command that left the document as it was keep the caret after a label holding its marks', async () => {
  // Text replaced by the same text elsewhere, or ending or starting at the caret after the label, leaves that caret in place.
  const sameText = {
    elsewhere: (t) => [t.at('last'), t.at('last') + 4, 'last'],
    'ending at the caret': (t, label) => [label - 3, label, 'new'],
    'starting at the caret': (t, label) => [label, label + 4, 'docs'],
  };
  for (const [name, range] of Object.entries(sameText)) {
    await withEditor(markedDocument, async (t) => {
      await t.select(t.at('docs'));
      assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
      const label = t.selection()[0];
      assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
      const [from, to, value] = range(t, label);
      await t.select(from, to);
      assert.equal(await t.execute({ type: 'text', text: value }), true);
      assert.deepEqual(t.content(), [text('see '), text('newdocs', [linkMark(linkA)]), text(' end')], `${name}: the document is as it was`);
      await t.undo();
      await t.type('!');
      assert.deepEqual(t.content(), typedAfterLabel, name);
    });
  }
  // Typing from that caret as the undo step, which puts text exactly at it, then text replaced by the same text elsewhere.
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    await t.type('x');
    await t.select(t.at('last'), t.at('last') + 4);
    assert.equal(await t.execute({ type: 'text', text: 'last' }), true);
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content(), typedAfterLabel, 'after typing is undone');
  });
  // A redo too: the label undone, text replaced by the same text elsewhere, then the label redone.
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    await t.undo();
    await t.select(t.at('last'), t.at('last') + 4);
    assert.equal(await t.execute({ type: 'text', text: 'last' }), true);
    await t.redo();
    await t.type('!');
    assert.deepEqual(t.content(), typedAfterLabel, 'after the redo');
  });
});

test('TextEditor undo after a command that left the document as it was holds no label marks away from the label', async () => {
  await withEditor(markedDocument, async (t) => {
    // A label just before a link to the same address joins it, and the caret after the label holds the marks without it.
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    const label = t.selection()[0];
    // An undo step that starts at that caret, and then text replaced by the same text, which stays out of history.
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    await t.select(label - 2, label + 2);
    assert.equal(await t.execute({ type: 'text', text: 'ewdo' }), true);
    assert.deepEqual(t.content(), [text('see '), text('newdocs', [linkMark(linkA)]), text(' end')], 'the document is as it was');
    await t.undo();
    await t.type('!');
    assert.ok(typedInOneLink(t.content()) || isDeepStrictEqual(t.content(), typedAfterLabel), `typed text splits the link away from the label: ${JSON.stringify(t.content())}`);
  });
});

test('TextEditor undo of a paste at the caret after a label, past a command that left the document as it was, holds no label marks away from it', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    const label = t.selection()[0];
    // Linked text pasted at that caret, an undo step that starts there, then text across the label's end replaced by the
    // same text, which stays out of history. The undo then takes back only part of the paste.
    await act(async () => { t.editor.view.pasteHTML(`<a href="${linkA}">do</a>`, new window.Event('paste')); });
    assert.deepEqual(t.content(), [text('see '), text('newdodocs', [linkMark(linkA)]), text(' end')], 'the paste joins the link');
    await t.select(label - 1, label + 1);
    assert.equal(await t.execute({ type: 'text', text: 'wd' }), true);
    assert.deepEqual(t.content(), [text('see '), text('newdodocs', [linkMark(linkA)]), text(' end')], 'the document is as it was');
    await t.undo();
    await t.type('!');
    // Either the caret after the label comes back with its marks, or a caret elsewhere types as any caret there does.
    const atLabel = [text('see '), text('new', [linkMark(linkA)]), text('!'), text('ddocs', [linkMark(linkA)]), text(' end')];
    assert.ok(typedInOneLink(t.content()) || isDeepStrictEqual(t.content(), atLabel), `typed text splits the link away from the label: ${JSON.stringify(t.content())}`);
  });
});

// One scripted transaction that stays out of history, and `move`, which deletes `from`–`to` and then puts the same content
// back at `at` in the document after the deletion.
const outOfHistory = (t, change) => act(async () => {
  const { tr } = t.editor.state;
  change(tr);
  t.editor.view.dispatch(tr.setMeta('addToHistory', false));
});
const move = (tr, from, to, at) => {
  const { content } = tr.doc.slice(from, to);
  tr.delete(from, to).insert(at, content);
};

test('TextEditor undo past text moved across the caret after a label holds no label marks away from the label', async () => {
  // The label `ba` joins `nana`, and the pair `an` across the caret moves past the same pair after it.
  await withEditor({ type: 'doc', content: [paragraph(text('see '), text('nana', [linkMark(linkA)]), text(' end'))] }, async (t) => {
    await t.select(t.at('nana'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'ba' }), true);
    const label = t.selection()[0];
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    await outOfHistory(t, (tr) => move(tr, label - 1, label + 1, label + 1));
    assert.deepEqual(t.content(), [text('see '), text('banana', [linkMark(linkA)]), text(' end')], 'the document is as it was');
    await t.undo();
    await t.type('!');
    assert.ok(typedInOneLink(t.content()), `typed text splits the link away from the label: ${JSON.stringify(t.content())}`);
  });
});

// A known limit: the last character of a label deleted and put back, here a letter, a character two UTF-16 code units long,
// and that character in a label at the end of the document. The caret is back after the label, but the step touched it,
// so it comes back plain and types into the link the label joined, or extends the label's own link, without splitting one.
const linkedA = (value) => text(value, [linkMark(linkA)]);
for (const [name, document, label, typed] of [
  ['a letter', markedDocument, 'new', [text('see '), linkedA('new!docs'), text(' end')]],
  ['a long character', markedDocument, '𠮷', [text('see '), linkedA('𠮷!docs'), text(' end')]],
  ['a long character at the end', { type: 'doc', content: [paragraph(text('see'))] }, '𠮷', [text('see'), linkedA('𠮷!')]],
]) {
  test(`TextEditor undo past the last character of a label deleted and put back brings the caret back plain: ${name}`, async () => {
    await withEditor(document, async (t) => {
      await t.select(t.at('docs') ?? t.at('see') + 3);
      assert.equal(await t.execute({ type: 'link', href: linkA, text: label }), true);
      const caret = t.selection()[0];
      const before = t.json();
      assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
      const last = caret - [...label].at(-1).length;
      await outOfHistory(t, (tr) => move(tr, last, caret, last));
      await t.undo();
      assert.deepEqual(t.json(), before, 'the document is as it was');
      await t.type('!');
      assert.deepEqual(t.content(), typed);
    });
  });
}

test('TextEditor undo past the first letter of a label, or the space before it, deleted and put back keeps the caret after it holding its marks', async () => {
  for (const [name, offset] of [['the first letter', 3], ['the space before it', 4]]) {
    await withEditor(markedDocument, async (t) => {
      await t.select(t.at('docs'));
      assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
      const label = t.selection()[0];
      assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
      await outOfHistory(t, (tr) => move(tr, label - offset, label - offset + 1, label - offset));
      await t.undo();
      await t.type('!');
      assert.deepEqual(t.content(), typedAfterLabel, name);
    });
  }
});

// Linked text pasted at the caret after a label, then letters around the label's end put back, so the undo takes back only
// part of the paste and the caret comes back one letter past the label: there it types as any caret in that link does.
for (const [name, change] of Object.entries({
  'both letters deleted and put back': (tr, label) => { move(tr, label - 1, label, label - 1); move(tr, label, label + 1, label); },
  'the label letter replaced by itself': (tr, label) => { tr.replace(label - 1, label, tr.doc.slice(label - 1, label)); move(tr, label, label + 1, label); },
})) {
  test(`TextEditor undo of a paste after a label, past ${name}, holds no label marks away from the label`, async () => {
    await withEditor(markedDocument, async (t) => {
      await t.select(t.at('docs'));
      assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
      const label = t.selection()[0];
      await act(async () => { t.editor.view.pasteHTML(`<a href="${linkA}">do</a>`, new window.Event('paste')); });
      await outOfHistory(t, (tr) => change(tr, label));
      assert.deepEqual(t.content(), [text('see '), text('newdodocs', [linkMark(linkA)]), text(' end')], 'the document is as it was');
      await t.undo();
      assert.deepEqual(t.selection(), [label + 1, label + 1]);
      await t.type('!');
      assert.deepEqual(t.content(), [text('see '), text('newd!docs', [linkMark(linkA)]), text(' end')]);
    });
  });
}

test('TextEditor undo of a paste after a label that repeats it, past the label moved after the paste, holds no label marks away from it', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'do' }), true);
    const label = t.selection()[0];
    await act(async () => { t.editor.view.pasteHTML(`<a href="${linkA}">do</a>`, new window.Event('paste')); });
    await outOfHistory(t, (tr) => move(tr, label, label + 2, label - 2));
    assert.deepEqual(t.content(), [text('see '), text('dododocs', [linkMark(linkA)]), text(' end')], 'the document is as it was');
    await t.undo();
    await t.type('!');
    assert.ok(typedInOneLink(t.content()), `typed text splits the link away from the label: ${JSON.stringify(t.content())}`);
  });
});

test('TextEditor undo past a mark put on the first letter of a label keeps the caret after it holding its marks', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    const label = t.selection()[0];
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    await outOfHistory(t, (tr) => tr.addMark(label - 3, label - 2, tr.doc.type.schema.marks.bold.create()));
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content(), [text('see '), text('n', [linkMark(linkA), { type: 'bold' }]), text('ew', [linkMark(linkA)]), text('!'), text('docs', [linkMark(linkA)]), text(' end')]);
  });
});

test('TextEditor undo past a whole label deleted and a letter of the link after it put in its place holds no label marks', async () => {
  await withEditor(markedDocument, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'ab' }), true);
    const label = t.selection()[0];
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    await outOfHistory(t, (tr) => { const { content } = tr.doc.slice(label, label + 1); tr.delete(label - 2, label).insert(label - 2, content); });
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content(), [text('see '), text('d!docs', [linkMark(linkA)]), text(' end')]);
  });
});

test('TextEditor undo past the last letter of a bold label replaced by an unmarked line break holds no bold after it', async () => {
  const bold = { type: 'bold' };
  await withEditor({ type: 'doc', content: [paragraph(text('see ', [bold]), text('docs', [linkMark(linkA)]))] }, async (t) => {
    await t.select(t.at('docs'));
    assert.equal(await t.execute({ type: 'link', href: linkA, text: 'new' }), true);
    const label = t.selection()[0];
    assert.equal(await t.execute({ type: 'align', value: 'center' }), true);
    await outOfHistory(t, (tr) => tr.delete(label - 1, label).insert(label - 1, tr.doc.type.schema.nodes.hardBreak.create()));
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content().find((node) => node.text?.includes('!')), text('!'));
  });
});


// The owner of a controlled editor: it keeps each value the editor reports, and `owner.current(value)` sets one of its own.
function ControlledOwner({ initialValue, owner, onChange, ...props }) {
  const [value, setValue] = React.useState(initialValue);
  owner.current = setValue;
  return React.createElement(TextEditor, { ...props, value, onChange: (next) => { setValue(next); onChange?.(next); } });
}

test('TextEditor link with text, then a new controlled value undone, leaves the next typed text unlinked', async () => {
  const owner = { current: null };
  const t = await mountCommandEditor({ initialValue: { type: 'doc', content: [paragraph(text('abcd'))] }, owner }, ControlledOwner);
  try {
    await t.select(t.at('abcd') + 2);
    assert.equal(await t.execute({ type: 'link', href: linkC, text: 'new' }), true);
    await act(async () => owner.current({ type: 'doc', content: [paragraph(text('other'))] }));
    assert.deepEqual(t.content(), [text('other')], 'the owner replaced the document');
    await t.undo();
    await t.type('!');
    assert.deepEqual(t.content(), [text('ab'), text('new', [linkMark(linkC)]), text('!cd')], 'typed text after the label is not linked');
  } finally {
    await t.close();
  }
});

test('TextEditor link with text in place of a whole link keeps the marks held at the caret', async () => {
  await withLinkedEditor(async (t) => {
    await t.select(t.at('docs') + 2);
    assert.equal(await t.execute({ type: 'bold' }), true, 'bold is held at the caret in the link');
    assert.equal(await t.execute({ type: 'link', href: linkC, text: 'new' }), true);
    await t.type('!');
    assert.deepEqual(t.content().slice(1, 3).map((node) => [node.text, (node.marks ?? []).map((mark) => mark.type)]), [['new', ['link', 'bold']], ['!', ['bold']]], 'the label and the text typed after it are bold');
  });
});

// Bold text then inline code, a code block, and a last paragraph.
const codeDocument = { type: 'doc', content: [
  paragraph(text('loud', [{ type: 'bold' }]), text('mono', [{ type: 'code' }])),
  { type: 'codeBlock', content: [text('block')] },
  paragraph(text('last')),
] };
const noMarks = { bold: false, italic: false, underline: false, strike: false, code: false };

test('TextEditor refuses a mark where it cannot go, and reports none active there', async () => {
  const reports = [];
  const t = await mountCommandEditor({ defaultValue: codeDocument, onFormattingChange: (formatting) => reports.push(formatting) });
  try {
    await t.select(t.at('block') + 2);
    for (const command of [{ type: 'strike' }, { type: 'bold' }, { type: 'link', href: 'https://c.example' }]) {
      assert.equal(await t.execute(command), false, `${command.type} at a caret in a code block`);
    }
    assert.deepEqual([reports.at(-1).marks, reports.at(-1).link], [noMarks, null], 'and nothing reports active there');
    await t.select(t.at('block') + 1, t.at('block') + 3);
    assert.equal(await t.execute({ type: 'bold' }), false, 'nor over text in a code block');
    await t.select(t.at('mono'), t.at('mono') + 4);
    assert.equal(await t.execute({ type: 'bold' }), false, 'nor over inline code, which takes no other mark');
  } finally {
    await t.close();
  }
});

test('TextEditor switches a mark over a range as its shortcut does, on and then off beside inline code', async () => {
  const beside = { type: 'doc', content: [paragraph(text('plain'), text('mono', [{ type: 'code' }]))] };
  const runs = [];
  for (const send of [(t) => t.execute({ type: 'bold' }), (t) => act(async () => { t.editor.commands.toggleBold(); })]) {
    await withEditor(beside, async (t) => {
      await t.select(t.at('plain'), t.at('mono') + 4);
      const contents = [];
      for (let index = 0; index < 2; index += 1) {
        await send(t);
        contents.push(t.content());
      }
      runs.push(contents);
    });
  }
  assert.deepEqual(runs[0], [[text('plain', [{ type: 'bold' }]), text('mono', [{ type: 'code' }])], [text('plain'), text('mono', [{ type: 'code' }])]], 'bold goes on, then comes off');
  assert.deepEqual(runs[1], runs[0], 'as the bold shortcut switches it');
  // Over bold text and inline code the formatting shows bold off, as not all the text has it, yet bold comes off, as the
  // shortcut and the toolbar take it off there.
  await withEditor(codeDocument, async (t) => {
    await t.select(t.at('loud'), t.at('mono') + 4);
    assert.equal(await t.execute({ type: 'bold' }), true);
    assert.deepEqual(t.content(), [text('loud'), text('mono', [{ type: 'code' }])]);
  });
});

test('TextEditor toolbar shows no mark pressed in a code block, whatever a shortcut or a click holds there', async () => {
  const reports = [];
  const t = await mountEditor({ toolbar: 'advanced', defaultValue: codeDocument, onFormattingChange: (formatting) => reports.push(formatting) });
  try {
    const toolbar = document.querySelector('[role="toolbar"][aria-label="Formatting"]');
    const pressed = () => [...toolbar.querySelectorAll('[aria-pressed="true"]')].map((node) => node.getAttribute('aria-label'));
    // Bold, italic, underline, strike, and inline code: each mark a shortcut holds, and the code block refuses. A fresh caret
    // holds none, and inline code drops every other mark held, so each shortcut runs on its own.
    for (const [key, init, mark] of [['b', {}, 'bold'], ['i', {}, 'italic'], ['u', {}, 'underline'], ['s', { shiftKey: true }, 'strike'], ['e', {}, 'code']]) {
      await t.select(t.at('block') + 2);
      await t.shortcut(key, init);
      assert.deepEqual(t.editor.state.storedMarks?.map(({ type }) => type.name), [mark], `the ${mark} shortcut holds ${mark} there`);
      assert.deepEqual([pressed(), reports.at(-1).marks], [[], noMarks], `and no tool or report shows ${mark}`);
      const tool = { bold: 'Bold', italic: 'Italic', underline: 'Underline' }[mark];
      if (tool) {
        await act(async () => toolbar.querySelector(`[aria-label="${tool}"]`).click());
        assert.deepEqual(pressed(), [], `nor after a click on ${tool}`);
      }
    }
  } finally {
    await t.close();
  }
});

test('TextEditor reports a mark over a range only where all the selected text has it', async () => {
  const reports = [];
  const t = await mountCommandEditor({ defaultValue: codeDocument, onFormattingChange: (formatting) => reports.push(formatting) });
  try {
    await t.select(t.at('loud'), t.at('mono') + 4);
    assert.deepEqual(reports.at(-1).marks, noMarks, 'bold text and inline code together are neither all bold nor all code');
    await t.select(t.at('loud'), t.at('loud') + 4);
    assert.equal(reports.at(-1).marks.bold, true);
  } finally {
    await t.close();
  }
});

test('TextEditor reports a change that the callback of its first formatting report makes', async () => {
  const handle = React.createRef();
  const bold = [];
  const t = await mountEditor({ ref: handle, toolbar: false, onFormattingChange: (formatting) => {
    bold.push(formatting.marks.bold);
    if (bold.length === 1) handle.current.execute({ type: 'bold' });
  } });
  try {
    assert.deepEqual(bold, [false, true], 'a command run in the first report is reported too');
  } finally {
    await t.close();
  }
});

test('TextEditor gives a formatting callback added after mount the formatting at once', async () => {
  const late = [];
  const t = await mountEditor({ toolbar: false });
  try {
    await t.render({ onFormattingChange: (formatting) => late.push(formatting) });
    assert.equal(late.length, 1, 'a callback added after mount gets the formatting at once');
    await t.render({ onFormattingChange: undefined });
    await t.render({ onFormattingChange: (formatting) => late.push(formatting) });
    assert.equal(late.length, 2, 'and so does one added again');
  } finally {
    await t.close();
  }
});

test('TextEditor links an address in inserted text only by the rule its commands apply', async () => {
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [paragraph(text('start'))] } });
  try {
    await t.select(t.at('start') + 5);
    for (const address of ['ftp://files.example.com', 'https://user:secret@example.com', 'tel:+15550100']) {
      await t.execute({ type: 'text', text: ` ${address} ` });
    }
    assert.deepEqual(t.links(), [], 'no automatic link the link command would refuse');
    for (const address of ['https://example.com', 'www.example.com', 'team@example.com', '192.168.0.1']) {
      await t.execute({ type: 'text', text: `${address} ` });
    }
    assert.deepEqual(t.links(), [
      ['https://example.com', 'https://example.com/'],
      ['www.example.com', 'http://www.example.com/'],
      ['team@example.com', 'mailto:team@example.com'],
    ], 'addresses the rule accepts still link, in the form the rule gives them, with or without a scheme, and a bare IPv4 address does not');
  } finally {
    await t.close();
  }
});

// A heading, a list inside a list inside a quote, and a code block after a paragraph with bold and a link.
const formattingDocument = { type: 'doc', content: [
  paragraph(text('plain '), text('loud', [{ type: 'bold' }]), text(' '), text('site', [linkMark('https://a.example/')])),
  { type: 'heading', attrs: { level: 2 }, content: [text('Title')] },
  { type: 'blockquote', content: [{ type: 'bulletList', content: [{ type: 'listItem', content: [
    paragraph(text('outer')),
    { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('inner'))] }] },
  ] }] }] },
  { type: 'codeBlock', content: [text('code')] },
] };

test('TextEditor reports the formatting at the selection when it is ready and whenever a move or an edit changes it', async () => {
  const reports = [];
  const t = await mountCommandEditor({ defaultValue: formattingDocument, onFormattingChange: (formatting) => reports.push(formatting) });
  try {
    const rest = { empty: true, marks: { bold: false, italic: false, underline: false, strike: false, code: false }, link: null, block: 'paragraph', headingLevel: null, list: null, quote: false };
    const latest = () => reports.at(-1);
    const shape = () => [latest().block, latest().headingLevel, latest().list, latest().quote];
    assert.deepEqual(reports, [rest], 'one report once the editor is ready, for the caret at the start');
    await t.select(t.at('loud') + 2);
    assert.deepEqual(latest(), { ...rest, marks: { ...rest.marks, bold: true } }, 'a move of the caret alone reports');
    await t.select(t.at('loud'), t.at('loud') + 4);
    assert.deepEqual(latest(), { ...rest, empty: false, marks: { ...rest.marks, bold: true } });
    await t.select(t.at('site') + 2);
    assert.equal(latest().link, 'https://a.example/');
    await t.select(t.at('site'), t.at('site') + 4);
    assert.equal(latest().link, 'https://a.example/', 'a range all in one link');
    await t.select(t.at('loud'), t.at('site') + 4);
    assert.equal(latest().link, null, 'a range partly linked');
    await t.select(t.at('Title') + 1);
    assert.deepEqual(shape(), ['heading', 2, null, false]);
    await t.select(t.at('inner') + 1);
    assert.deepEqual(shape(), ['paragraph', null, 'orderedList', true], 'the nearest list, and the quote around it');
    await t.select(t.at('outer') + 1);
    assert.deepEqual(shape(), ['paragraph', null, 'bulletList', true]);
    await t.select(t.at('outer') + 1, t.at('inner') + 1);
    assert.deepEqual(shape(), ['paragraph', null, 'bulletList', true], 'the nearest list that holds all the range');
    await t.select(t.at('Title') + 1, t.at('outer') + 1);
    assert.deepEqual(shape(), [null, null, null, false], 'a range over two kinds of block and no shared list');
    await t.select(t.at('Title'), t.at('outer'));
    assert.deepEqual(shape(), ['heading', 2, null, false], 'a range that only reaches the start of the next block, as a triple click selects');
    await t.select(t.at('code') + 1);
    assert.equal(latest().block, 'codeBlock');
    await t.select(t.at('plain') + 2);
    await t.shortcut('i');
    assert.equal(latest().marks.italic, true, 'a mark held for typing reports without an edit');
    const count = reports.length;
    await t.execute({ type: 'text', text: 'ab' });
    assert.equal(reports.length, count, 'an edit that keeps the formatting reports nothing');
    for (const report of reports) {
      assert.ok(Object.isFrozen(report) && Object.isFrozen(report.marks));
      assert.deepEqual(JSON.parse(JSON.stringify(report)), report, 'a report holds plain values only');
    }
  } finally {
    await t.close();
  }
});

test('TextEditor is ready once its editable content is in the page, focuses it without scrolling when asked, and focuses at once on request', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  const root = createRoot(document.querySelector('#root'));
  const events = [];
  const handle = React.createRef();
  const content = () => document.querySelector('.ProseMirror');
  const element = (props) => React.createElement(React.StrictMode, null, React.createElement(TextEditor, {
    ref: handle,
    'aria-label': 'Reply',
    toolbar: false,
    autoFocus: true,
    onFormattingChange: () => events.push('formatting'),
    onReady: () => events.push({ connected: content()?.isConnected, focused: document.activeElement === content() }),
    ...props,
  }));
  let editor;
  let destroyed;
  try {
    await act(async () => root.render(element()));
    editor = content().editor;
    destroyed = new Promise((resolve) => editor.on('destroy', resolve));
    assert.deepEqual(events, ['formatting', { connected: true, focused: true }], 'the formatting, then ready once in strict mode, with the content in the page and focused');
    await act(async () => root.render(element({ placeholder: 'Write a reply' })));
    assert.equal(events.length, 2, 'a later render is not ready again');
    content().blur();
    handle.current.focus({ preventScroll: true });
    assert.equal(document.activeElement, content(), 'focus without scrolling lands at once');
    content().blur();
    handle.current.focus();
    assert.notEqual(document.activeElement, content(), 'the default focus waits a frame');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    assert.equal(document.activeElement, content());
  } finally {
    await act(async () => root.unmount());
    if (editor && !editor.isDestroyed) await destroyed;
    restore();
    dom.window.close();
  }
  let ready = 0;
  const readOnly = await mountEditor({ toolbar: false, readOnly: true, autoFocus: true, onReady: () => { ready += 1; } });
  try {
    assert.equal(ready, 1, 'a read-only editor is ready too');
    assert.notEqual(document.activeElement, readOnly.pm, 'but takes no focus');
  } finally {
    await readOnly.close();
  }
});

test('TextEditor hands its row counts to the stylesheet on the server, rounded down, ignored below 1, and the cap never under the least', () => {
  // The root's modifier classes and inline style, with the caller's own style kept after the row counts.
  const html = (props) => renderToStaticMarkup(React.createElement(TextEditor, { 'aria-label': 'Note', toolbar: false, style: { color: 'red' }, ...props }));
  const root = (props) => {
    const [, classes, style] = /^<div class="([^"]*)" style="([^"]*)"/u.exec(html(props)) ?? [];
    return [classes?.split(' ').filter((name) => name !== 'muxui-text-editor'), style];
  };
  assert.deepEqual(root({ minRows: 3 }), [['muxui-text-editor--min-rows'], '--muxui-text-editor-min-rows:3;color:red']);
  assert.deepEqual(root({ maxRows: 2.9 }), [['muxui-text-editor--max-rows'], '--muxui-text-editor-max-rows:2;color:red'], 'a fraction is rounded down');
  assert.deepEqual(root({ minRows: 4, maxRows: 2 }), [['muxui-text-editor--min-rows', 'muxui-text-editor--max-rows'], '--muxui-text-editor-min-rows:4;--muxui-text-editor-max-rows:4;color:red'], 'the cap is raised to the least height');
  for (const props of [{ minRows: 0, maxRows: Number.NaN }, { minRows: Number.POSITIVE_INFINITY, maxRows: -2 }, {}]) {
    assert.deepEqual(root(props), [[], 'color:red'], `no rows for ${JSON.stringify(props)}`);
  }
  assert.doesNotMatch(html({ autoFocus: true }), /autofocus/iu, 'autoFocus belongs to the editable content, not the root');
});

test('normalizeTextEditorUrl applies the rule that the link and image commands enforce', async () => {
  const cases = [
    // value, as a link, as an image
    ['https://example.com', 'https://example.com/', 'https://example.com/'],
    ['http://example.com/a b', 'http://example.com/a%20b', 'http://example.com/a%20b'],
    ['mailto:team@example.com', 'mailto:team@example.com', null],
    [' https://example.com', null, null],
    ['https://example.com\n', null, null],
    ['https://example.com/a\u0085b', null, null],
    ['https://example.com/\u009f', null, null],
    ['https://user:secret@example.com', null, null],
    ['mailto:user:secret@example.com', null, null],
    // A line separator between the colon and the @ is escaped in the normalized address, which then names a user, so the
    // rule refuses it at once rather than keeping it once.
    ['mailto:a:\u2028b@example.com', null, null],
    ['mailto:a:\u2029@example.com', null, null],
    ['mailto:a\u2028b@example.com', 'mailto:a%E2%80%A8b@example.com', null],
    ['javascript:alert(1)', null, null],
    ['data:image/png;base64,AAAA', null, null],
    ['example.com', null, null],
    ['', null, null],
  ];
  const t = await mountCommandEditor({ defaultValue: { type: 'doc', content: [paragraph(text('word'))] } });
  try {
    for (const [value, link, image] of cases) {
      const label = JSON.stringify(value);
      assert.equal(normalizeTextEditorUrl(value, 'link'), link, `${label} as a link`);
      assert.equal(normalizeTextEditorUrl(value, 'image'), image, `${label} as an image`);
      await t.select(t.at('word'), t.at('word') + 4);
      assert.equal(await t.execute({ type: 'link', href: value }), link !== null, `the link command agrees on ${label}`);
      if (link !== null) assert.deepEqual(t.content()[0], text('word', [linkMark(link)]));
      // At a caret after the word, so an image goes in after it rather than in its place.
      await t.select(t.at('word') + 4);
      assert.equal(await t.execute({ type: 'image', src: value }), image !== null, `the image command agrees on ${label}`);
      // Each image goes in straight after the paragraph, ahead of the ones before it.
      if (image !== null) assert.deepEqual(t.json().content[1], { type: 'image', attrs: { src: image } });
      // What the rule keeps, it keeps as it is.
      for (const [kind, kept] of [['link', link], ['image', image]]) if (kept !== null) assert.equal(normalizeTextEditorUrl(kept, kind), kept, `${label} as a ${kind} normalizes once`);
    }
    assert.equal(normalizeTextEditorUrl('https://example.com', 'video'), null, 'an unknown kind');
  } finally {
    await t.close();
  }
});

test('TextEditor reports no change for the paragraph it adds after a final block, and holds a controlled value without it as it is', async () => {
  const codeOnly = { type: 'doc', content: [{ type: 'codeBlock', content: [text('x')] }] };
  const withParagraph = (...content) => ({ type: 'doc', content: [codeOnly.content[0], paragraph(...content)] });
  const counting = (t) => {
    const resets = [];
    t.editor.on('transaction', ({ transaction }) => { if (transaction.getMeta('muxuiExternalValue')) resets.push(transaction); });
    return resets;
  };
  // The first transaction, even one that changes nothing, adds an empty paragraph after a final block that is not one.
  const t = await mountCommandEditor({ defaultValue: codeOnly });
  try {
    await act(async () => { t.pm.focus(); t.editor.view.dispatch(t.editor.state.tr); });
    assert.deepEqual(t.json(), withParagraph());
    assert.deepEqual(t.changes, [], 'the editor\'s own paragraph is no edit');
    await t.select(t.editor.state.doc.content.size - 1);
    await t.type('y');
    assert.deepEqual(t.changes, [withParagraph(text('y'))], 'typing in it is');
  } finally {
    await t.close();
  }
  function Kept(props) {
    return React.createElement(TextEditor, { ...props, value: codeOnly });
  }
  const kept = await mountCommandEditor({}, Kept);
  try {
    const resets = counting(kept);
    await act(async () => { kept.pm.focus(); kept.editor.view.dispatch(kept.editor.state.tr); });
    await kept.select(kept.editor.state.doc.content.size - 1);
    const caret = kept.selection();
    await kept.render();
    await kept.render();
    assert.deepEqual(kept.changes, []);
    assert.deepEqual(resets, [], 'a value without the paragraph is the editor\'s own');
    assert.deepEqual(kept.selection(), caret, 'the caret stays in the paragraph');
    assert.equal(kept.undoSteps(), 0);
  } finally {
    await kept.close();
  }
});

test('normalizeTextEditorUrl looks for a user name in a mailto address with linear work', async (context) => {
  await assertLinearWork('mailto', EDITOR, (size) => {
    const href = `mailto:${':'.repeat(size)}`;
    return [['normalizeTextEditorUrl', href, 'link'], ['normalizeTextEditorUrl', `${href}@example.com`, 'link']];
  }, 2_000, { log: (line) => context.diagnostic(line) });
  const href = `mailto:${':'.repeat(1_000_000)}`;
  assert.equal(normalizeTextEditorUrl(href, 'link'), href);
  // With an @ after them, the colons read as a user name and password, and the address is refused.
  assert.equal(normalizeTextEditorUrl(`${href}@example.com`, 'link'), null);
});

// Mounts a TextEditor with a selection bar in its own jsdom. The editor text is
// "Hello brave new world"; "brave" is bold and spans positions 7 to 12.
const selectionDocument = { type: 'doc', content: [{ type: 'paragraph', content: [
  { type: 'text', text: 'Hello ' }, { type: 'text', text: 'brave', marks: [{ type: 'bold' }] }, { type: 'text', text: ' new world' },
] }] };
const selectionActionList = [
  { id: 'improve', label: 'Improve', pendingLabel: 'Improving…' },
  { id: 'explain', label: 'Explain' },
  { id: 'shorten', label: 'Shorten', overflow: true },
];

// `scope` is the attribute text of a Mux runtime scope around the editor; jsdom has no user-agent
// direction rule, so a scoped RTL editor gets the one the browser applies.
async function mountSelectionEditor({ onSelectionRequest, scope = '', ...props } = {}) {
  const dom = new JSDOM(`<!doctype html><style>[dir="rtl"] .ProseMirror, [dir="rtl"].muxui-text-editor__selection-actions { direction: rtl; }</style><button id="outside">Outside</button><div id="root" ${scope}></div>`, { url: 'http://localhost/' });
  const restore = installDom(dom, { layoutStubs: true });
  // jsdom has no layout, so give ProseMirror's coordinate lookups empty rectangles.
  const emptyRect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 });
  dom.window.Range.prototype.getClientRects = () => [];
  dom.window.Range.prototype.getBoundingClientRect = emptyRect;
  const root = createRoot(document.querySelector('#root'));
  const session = { actions: undefined };
  // Every handler, including one passed to a later render, records the controller it receives;
  // passing `onSelectionRequest: undefined` to a render removes the callback.
  const render = (next = {}) => {
    const handler = Object.hasOwn(next, 'onSelectionRequest') ? next.onSelectionRequest : onSelectionRequest;
    const removed = Object.hasOwn(next, 'onSelectionRequest') && handler === undefined;
    return act(async () => root.render(React.createElement(TextEditor, {
      'aria-label': 'Draft',
      defaultValue: selectionDocument,
      selectionActions: selectionActionList,
      ...props,
      ...next,
      onSelectionRequest: removed ? undefined : (request, actions) => {
        session.actions = actions;
        return handler?.(request, actions);
      },
    })));
  };
  await render();
  const pm = document.querySelector('.ProseMirror');
  const { editor } = pm;
  const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
  const bar = () => document.querySelector('[role="toolbar"][aria-label="Selection actions"]');
  const control = (name) => [...(bar()?.querySelectorAll('button, input') ?? [])].find((node) => (node.getAttribute('aria-label') ?? node.textContent.trim()) === name);
  const names = () => [...(bar()?.querySelectorAll('button, input') ?? [])].map((node) => node.getAttribute('aria-label') ?? node.textContent.trim());
  // React loads before jsdom, so it never sees native input events and reads the value on keyup instead.
  const type = (input, value) => act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.KeyboardEvent('keyup', { key: 'a', bubbles: true }));
  });
  return {
    editor, pm, render, flush, bar, control, names, type, session,
    json: () => JSON.stringify(editor.getJSON()),
    blocks: () => normalizeTextEditorDocument(editor.getJSON()).content,
    text: () => editor.getText(),
    status: () => document.querySelector('[role="status"]')?.textContent ?? '',
    async select(from, to) {
      await act(async () => { pm.focus(); editor.commands.setTextSelection({ from, to }); });
      await flush();
    },
    click: (name) => act(async () => control(name).click()),
    // Calls a request controller method the way a caller would, then lets React render the result.
    async apply(method, content) {
      let result;
      await act(async () => { result = session.actions[method](content); });
      return result;
    },
    key: (target, key, init) => act(async () => target.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))),
    async close() {
      await act(async () => root.unmount());
      await new Promise((resolve) => setTimeout(resolve, 10));
      restore();
    },
  };
}

test('TextEditor selection actions follow a nonempty selection without taking focus', async () => {
  const t = await mountSelectionEditor();
  try {
    assert.ok(t.bar() === null, 'no selection, no bar');
    await t.select(7, 12);
    assert.ok(t.bar());
    assert.ok(document.activeElement === t.pm, 'the bar never takes focus');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle');
    assert.deepEqual(t.names(), ['Describe edits', 'Improve', 'Explain', 'More actions']);
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'the editor paints its own selection while focused');
    for (const svg of t.bar().querySelectorAll('svg')) {
      assert.equal(svg.getAttribute('aria-hidden'), 'true');
      assert.equal(svg.getAttribute('focusable'), 'false');
    }
    await act(async () => t.editor.commands.setTextSelection(9));
    await t.flush();
    assert.ok(t.bar() === null, 'a caret hides the bar');
    await t.select(7, 12);
    await act(async () => document.querySelector('#outside').focus());
    await t.flush();
    assert.ok(t.bar() === null, 'focus outside the editor hides the bar');
    await t.select(7, 12);
    await t.render({ selectionInstruction: false });
    assert.deepEqual(t.names(), ['Improve', 'Explain', 'More actions'], 'selectionInstruction hides the field');
    await t.render({ selectionInstruction: false, selectionActions: [] });
    assert.ok(t.bar() === null, 'a bar with nothing to offer stays hidden');
    await t.render({ selectionInstruction: false });
    await t.render({ readOnly: true });
    assert.ok(t.bar() === null, 'read-only hides the bar');
    await t.render({ readOnly: false, disabled: true });
    assert.ok(t.bar() === null, 'disabled hides the bar');
    await t.render({ disabled: false });
    await t.select(7, 12);
    assert.ok(t.bar());
    await t.render({ onSelectionRequest: undefined });
    assert.ok(t.bar() === null, 'the bar is enabled by onSelectionRequest');
  } finally {
    await t.close();
  }
});

test('TextEditor selection actions send action and instruction requests with a snapshot of the selection', async () => {
  const requests = [];
  const t = await mountSelectionEditor({ onSelectionRequest: (request, actions) => { requests.push({ request, ...actions.selection }); } });
  try {
    await t.select(7, 16);
    await t.click('Improve');
    assert.deepEqual(requests.at(-1).request, { type: 'action', id: 'improve' });
    assert.equal(requests.at(-1).text, 'brave new');
    assert.deepEqual(requests.at(-1).document, { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'brave', marks: [{ type: 'bold' }] }, { type: 'text', text: ' new' },
    ] }] });

    await t.click('More actions');
    assert.equal(t.control('Show fewer actions').getAttribute('aria-expanded'), 'true');
    assert.deepEqual(t.names(), ['Improve', 'Explain', 'Shorten', 'Show fewer actions'], 'overflow actions replace the field inline');
    await t.click('Shorten');
    assert.deepEqual(requests.at(-1).request, { type: 'action', id: 'shorten' });
    assert.equal(t.control('More actions').getAttribute('aria-expanded'), 'false', 'sending collapses the bar');

    const field = t.control('Describe edits');
    await t.type(field, '  tighten this  ');
    assert.deepEqual(t.names(), ['Describe edits', 'Send'], 'typing replaces the actions with Send');
    const count = requests.length;
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) await t.key(field, 'Enter', init);
    assert.equal(requests.length, count, 'an IME confirmation does not send');
    await t.type(field, '   ');
    await t.key(field, 'Enter');
    assert.equal(requests.length, count, 'blank text does not send');
    await t.type(field, '  tighten this  ');
    await t.key(field, 'Enter');
    assert.deepEqual(requests.at(-1).request, { type: 'instruction', text: 'tighten this' });
    assert.equal(t.control('Describe edits').value, '');
    await t.type(t.control('Describe edits'), 'again');
    await t.click('Send');
    assert.deepEqual(requests.at(-1).request, { type: 'instruction', text: 'again' });
  } finally {
    await t.close();
  }
});

test('TextEditor selection review keeps, discards, and retries an applied edit', async () => {
  const requests = [];
  const t = await mountSelectionEditor({ onSelectionRequest: (request) => { requests.push(request); } });
  try {
    const original = t.json();
    await t.select(7, 12);
    await t.click('Improve');
    assert.equal(await t.apply('replace', 'plucky'), true);
    await t.flush();
    assert.equal(t.text(), 'Hello plucky new world');
    assert.deepEqual(t.blocks()[0].content[1], { type: 'text', text: 'plucky', marks: [{ type: 'bold' }] }, 'a string takes the marks at the start of the selection');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'review');
    assert.deepEqual(t.names(), ['Keep', 'Discard', 'Try again']);
    assert.equal(document.querySelector('.muxui-text-editor__selection-range')?.textContent, 'plucky', 'the new content stays highlighted');
    assert.equal(t.status(), 'Edit ready to review');
    for (const svg of t.bar().querySelectorAll('svg')) assert.equal(svg.getAttribute('aria-hidden'), 'true');

    await t.click('Discard');
    assert.equal(t.json(), original, 'discard restores the original content exactly');
    assert.deepEqual([t.editor.state.selection.from, t.editor.state.selection.to], [7, 12], 'discard reselects the original range');
    assert.equal(t.editor.can().undo(), false, 'discard leaves no extra undo step');
    assert.equal(t.editor.can().redo(), true, 'discard acts like undo');
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'expected nothing');
    assert.deepEqual(t.names(), ['Describe edits', 'Improve', 'Explain', 'More actions']);
    assert.equal(t.session.actions.signal.aborted, true, 'ending a request aborts its signal');

    await t.click('Improve');
    await t.apply('replace', 'plucky');
    await t.flush();
    await t.click('Try again');
    assert.equal(t.json(), original, 'try again restores the original first');
    assert.deepEqual(requests.slice(-2), [{ type: 'action', id: 'improve' }, { type: 'action', id: 'improve' }], 'try again sends the same request');
    assert.equal(t.session.actions.selection.text, 'brave');
    assert.equal(await t.apply('replace', 'spry'), true);
    await t.flush();
    await t.click('Keep');
    assert.equal(t.text(), 'Hello spry new world');
    assert.ok(t.bar() === null, 'keep closes the bar, though the kept text stays selected');
    assert.equal(t.session.actions.signal.aborted, true);
    await act(async () => t.editor.commands.undo());
    assert.equal(t.json(), original, 'a kept edit undoes in one step');
  } finally {
    await t.close();
  }
});

test('TextEditor selection edits replace or insert strings and documents', async () => {
  const t = await mountSelectionEditor();
  const paragraph = (...content) => ({ type: 'paragraph', content });
  const doc = (...content) => ({ type: 'doc', content });
  const start = async () => {
    await t.select(7, 12);
    await t.click('Improve');
  };
  try {
    const original = t.json();
    await start();
    assert.equal(await t.apply('replace', doc(paragraph({ type: 'text', text: 'sturdy', marks: [{ type: 'italic' }] }))), true);
    assert.deepEqual(t.blocks(), [paragraph(
      { type: 'text', text: 'Hello ' }, { type: 'text', text: 'sturdy', marks: [{ type: 'italic' }] }, { type: 'text', text: ' new world' },
    )], 'a document keeps its own formatting and merges inline');
    assert.equal(await t.apply('replace', 'again'), false, 'only the first edit of a request applies');
    await t.click('Discard');
    assert.equal(t.json(), original);

    await start();
    assert.equal(await t.apply('replace', doc(paragraph({ type: 'text', text: 'one' }), paragraph({ type: 'text', text: 'two' }))), true);
    assert.deepEqual(t.blocks().map((block) => block.content.map((node) => node.text).join('')), ['Hello one', 'two new world']);
    await t.click('Discard');

    await start();
    assert.equal(await t.apply('replace', 'a\nb'), true);
    assert.deepEqual(t.blocks()[0].content.map((node) => node.type), ['text', 'text', 'hardBreak', 'text', 'text']);
    await t.click('Discard');

    await start();
    assert.equal(await t.apply('insertAfter', '!'), true);
    assert.equal(t.text(), 'Hello brave! new world', 'a string goes right after the selection');
    assert.equal(document.querySelector('.muxui-text-editor__selection-range')?.textContent, '!');
    assert.deepEqual([t.editor.state.selection.from, t.editor.state.selection.to], [7, 12], 'insertAfter leaves the selection in place');
    await t.click('Discard');
    assert.equal(t.json(), original);

    await start();
    assert.equal(await t.apply('insertAfter', doc(paragraph({ type: 'text', text: 'Added' }))), true);
    assert.deepEqual(t.blocks().map((block) => block.content.map((node) => node.text).join('')), ['Hello brave new world', 'Added'], 'a document goes after the block');
    await t.click('Discard');
    assert.equal(t.json(), original);

    await start();
    for (const invalid of [42, null, undefined, { type: 'paragraph' }]) assert.equal(await t.apply('replace', invalid), false);
    assert.equal(t.json(), original);
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle');
  } finally {
    await t.close();
  }
});

test('TextEditor selection edits are refused once stale, aborted, over the limit, or not editable', async () => {
  let changes = 0;
  const t = await mountSelectionEditor({ limit: 25, onChange: () => { changes += 1; }, onSelectionRequest: () => new Promise(() => {}) });
  try {
    const original = t.json();
    await t.select(7, 12);
    await t.click('Improve');
    const baseline = changes;
    assert.equal(await t.apply('replace', 'x'.repeat(10)), false, 'an edit over the limit is refused');
    assert.equal(t.json(), original);
    assert.equal(changes, baseline, 'a refused edit is never applied and reverted');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'pending', 'no review state is entered');

    await act(async () => t.editor.commands.insertContentAt(1, '>>'));
    assert.equal(t.session.actions.signal.aborted, false, 'an edit outside the range keeps the request');
    assert.equal(await t.apply('replace', 'Q'), true);
    assert.equal(t.text(), '>>Hello Q new world', 'the range follows edits made before it');
    await t.click('Discard');
    assert.equal(t.text(), '>>Hello brave new world');

    await t.select(9, 14);
    await t.click('Improve');
    await act(async () => t.editor.commands.insertContentAt(11, 'X'));
    assert.equal(t.session.actions.signal.aborted, true, 'an edit inside the range makes the request stale');
    assert.equal(await t.apply('replace', 'Q'), false);
    await t.select(9, 14);
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle', 'a stale request leaves no pending bar');

    await t.click('Improve');
    await t.render({ readOnly: true });
    assert.equal(t.session.actions.signal.aborted, true, 'read-only ends the request');
    assert.equal(await t.apply('replace', 'Q'), false);
    assert.ok(t.bar() === null, 'expected nothing');
    await t.render({ readOnly: false });

    // A controlled value that changes under the request makes it stale.
    const changed = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello there new world' }] }] };
    await t.render({ value: selectionDocument, defaultValue: undefined });
    await t.select(7, 12);
    await t.click('Improve');
    assert.equal(t.session.actions.signal.aborted, false);
    await t.render({ value: changed, defaultValue: undefined });
    assert.equal(t.session.actions.signal.aborted, true, 'a controlled value change makes the request stale');
    assert.equal(await t.apply('replace', 'Q'), false);
    assert.equal(t.text(), 'Hello there new world');
    await t.render({ value: undefined, defaultValue: changed });

    await t.select(9, 14);
    await t.click('Improve');
    await t.key(t.pm, 'Escape');
    assert.equal(t.session.actions.signal.aborted, true, 'Escape aborts the request');
    assert.equal(await t.apply('replace', 'Q'), false);
    await t.select(9, 14);
    await t.click('Improve');
    const closing = t.session.actions;
    await act(async () => closing.close());
    await t.flush();
    assert.equal(closing.signal.aborted, true);
    assert.ok(t.bar() === null, 'close() hides the bar until the selection changes');
    await t.select(9, 14);
    assert.ok(t.bar() === null, 'the same selection keeps it hidden');
    await t.select(1, 5);
    assert.ok(t.bar(), 'a new selection shows it again');
  } finally {
    await t.close();
  }
});

test('TextEditor selection requests show pending, cancel through the signal, and report failures', async () => {
  const pending = [];
  const t = await mountSelectionEditor({ onSelectionRequest: (request, actions) => new Promise((resolve, reject) => { pending.push({ request, actions, resolve, reject }); }) });
  try {
    await t.select(7, 12);
    await t.click('Improve');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'pending');
    assert.equal(t.bar().getAttribute('aria-busy'), 'true');
    assert.equal(t.bar().textContent, 'Improving…Cancel', 'an action can name its pending text');
    assert.equal(t.status(), 'Improving…', 'a polite live region announces the pending state');
    assert.equal(document.querySelector('[role="status"]').getAttribute('aria-live'), 'polite');

    await t.click('Cancel');
    assert.equal(pending[0].actions.signal.aborted, true);
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle');
    assert.ok(document.activeElement === t.pm, 'cancel returns focus to the editor');
    pending[0].reject(new Error('late'));
    await t.flush();
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle', 'an aborted request reports no failure');

    await t.click('Explain');
    assert.equal(t.bar().textContent, 'Editing…Cancel', 'the default pending text');
    pending[1].reject(new Error('offline'));
    await t.flush();
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'error');
    assert.deepEqual(t.names(), ['Try again', 'Dismiss']);
    assert.match(t.bar().textContent, /Couldn't complete the edit/u);
    assert.equal(t.status(), "Couldn't complete the edit");
    await t.click('Try again');
    assert.deepEqual(pending[2].request, { type: 'action', id: 'explain' }, 'try again resends the request');
    assert.equal(pending[2].actions.selection.text, 'brave');
    pending[2].resolve();
    await t.flush();
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle', 'a request that applies nothing returns to the bar');

    await t.click('Explain');
    pending[3].reject(new Error('offline'));
    await t.flush();
    await t.click('Dismiss');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle');
    assert.equal(pending[3].actions.signal.aborted, true);
    assert.equal(t.status(), '');
  } finally {
    await t.close();
  }
});

test('TextEditor selection bar keyboard entry, roving, and Escape', async () => {
  const t = await mountSelectionEditor();
  try {
    await t.select(7, 12);
    await t.key(t.pm, 'F10', { altKey: true });
    assert.ok(document.activeElement === t.control('Describe edits'), 'Alt+F10 moves focus into the bar');
    assert.equal(document.querySelector('.muxui-text-editor__selection-range')?.textContent, 'brave', 'the range stays painted while focus is in the bar');

    const focused = () => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim();
    const sequence = [];
    await t.key(document.activeElement, 'ArrowRight');
    sequence.push(focused());
    await t.key(document.activeElement, 'ArrowRight');
    sequence.push(focused());
    await t.key(document.activeElement, 'ArrowRight');
    sequence.push(focused());
    await t.key(document.activeElement, 'ArrowRight');
    sequence.push(focused());
    await t.key(document.activeElement, 'ArrowLeft');
    sequence.push(focused());
    await t.key(document.activeElement, 'Home');
    sequence.push(focused());
    await t.key(document.activeElement, 'End');
    sequence.push(focused());
    await act(async () => t.control('Explain').focus());
    await t.key(document.activeElement, 'End');
    sequence.push(focused());
    assert.deepEqual(sequence, ['Improve', 'Explain', 'More actions', 'More actions', 'Explain', 'Describe edits', 'Describe edits', 'More actions'], 'Home and End stay with the caret inside the field');

    const field = t.control('Describe edits');
    await act(async () => field.focus());
    await t.type(field, 'ab');
    field.setSelectionRange(1, 1);
    await t.key(field, 'ArrowRight');
    assert.ok(document.activeElement === field, 'arrows move the caret inside the field');
    field.setSelectionRange(2, 2);
    await t.key(field, 'ArrowRight');
    assert.ok(document.activeElement === t.control('Send'), 'the caret at the end hands focus to the next control');
    await t.type(field, '');

    await t.key(document.activeElement, 'Escape');
    assert.ok(document.activeElement === t.pm, 'Escape returns focus to the editor');
    assert.deepEqual([t.editor.state.selection.from, t.editor.state.selection.to], [7, 12], 'the selection stays intact');
    assert.ok(t.bar(), 'the bar stays while the selection stays');
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'expected nothing');

    await t.key(t.pm, 'F10', { altKey: true });
    await t.key(document.activeElement, 'Tab');
    assert.ok(document.activeElement === t.pm, 'Tab leaves the bar for the editor');

    await t.key(t.pm, 'Escape');
    assert.ok(t.bar() === null, 'Escape in the editor hides the bar');
    await t.select(1, 5);
    assert.ok(t.bar(), 'a new selection shows the bar again');
  } finally {
    await t.close();
  }
});

test('TextEditor selectionActions need unique ids and nonempty labels', async () => {
  const t = await mountSelectionEditor();
  const consoleError = console.error;
  console.error = () => {};
  try {
    await t.select(7, 12);
    await assert.rejects(async () => { await t.render({ selectionActions: [{ id: 'a', label: 'A' }, { id: 'a', label: 'B' }] }); }, /unique id/u);
  } finally {
    console.error = consoleError;
    await t.close();
  }
});

test('TextEditor selection requests go stale when formatting changes the selected range', async () => {
  const t = await mountSelectionEditor({ onSelectionRequest: () => new Promise(() => {}) });
  try {
    // Mark steps leave every position where it was, so only the range's content shows the change.
    await t.select(7, 12);
    await t.click('Improve');
    await act(async () => { t.editor.chain().setTextSelection({ from: 7, to: 12 }).toggleItalic().run(); });
    assert.equal(t.session.actions.signal.aborted, true, 'italicizing the selection makes the request stale');
    assert.equal(await t.apply('replace', 'plucky'), false);
    assert.deepEqual(t.blocks()[0].content[1], { type: 'text', text: 'brave', marks: [{ type: 'bold' }, { type: 'italic' }] }, 'the new formatting is not overwritten');

    await t.select(1, 5);
    await t.click('Improve');
    await act(async () => { t.editor.chain().setTextSelection({ from: 1, to: 5 }).setTextAlign('center').run(); });
    assert.equal(t.session.actions.signal.aborted, true, 'changing the block alignment makes the request stale');

    await t.select(13, 16);
    await t.click('Improve');
    await act(async () => { t.editor.chain().setTextSelection({ from: 1, to: 5 }).toggleUnderline().run(); });
    assert.equal(t.session.actions.signal.aborted, false, 'formatting elsewhere keeps the request');
    assert.equal(await t.apply('replace', 'old'), true);
    assert.equal(t.text(), 'Hello brave old world');
  } finally {
    await t.close();
  }
});

test('TextEditor selection edits refuse an invalid document without touching the content', async () => {
  const t = await mountSelectionEditor();
  try {
    const original = t.json();
    await t.select(7, 12);
    await t.click('Improve');
    for (const mode of ['replace', 'insertAfter']) {
      assert.equal(await t.apply(mode, { type: 'doc', content: [{ type: 'text', text: 'invalid root' }] }), false, `${mode} refuses text at the root`);
      assert.equal(await t.apply(mode, { type: 'doc', content: [] }), false, `${mode} refuses an empty document`);
    }
    assert.equal(t.json(), original, 'the selection is not erased');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'idle');
    assert.equal(await t.apply('replace', t.session.actions.selection.document), true, 'the snapshot document is valid content');
    assert.equal(t.text(), 'Hello brave new world');
  } finally {
    await t.close();
  }
});

test('TextEditor selection edits apply once even when the change handler calls replace again', async () => {
  let armed = false;
  let reentrant;
  let t;
  t = await mountSelectionEditor({ onChange: () => { if (armed) { armed = false; reentrant = t.session.actions.replace('again'); } } });
  try {
    const original = t.json();
    await t.select(7, 12);
    await t.click('Improve');
    armed = true;
    assert.equal(await t.apply('replace', 'plucky'), true);
    assert.equal(reentrant, false, 'a replace from onChange is refused');
    assert.equal(t.text(), 'Hello plucky new world');
    await t.click('Discard');
    assert.equal(t.json(), original);
    assert.equal(t.editor.can().undo(), false, 'discard leaves no extra undo step');
    assert.equal(t.editor.can().redo(), true, 'discard keeps redo');
    await act(async () => t.editor.commands.redo());
    assert.equal(t.text(), 'Hello plucky new world');
  } finally {
    await t.close();
  }
});

test('TextEditor selection bar ignores keys that drive an IME composition', async () => {
  const t = await mountSelectionEditor();
  try {
    await t.select(7, 12);
    await t.key(t.pm, 'F10', { altKey: true });
    const field = t.control('Describe edits');
    for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
      await t.key(field, 'ArrowRight', init);
      assert.ok(document.activeElement === field, 'an arrow during composition stays in the field');
      await t.key(field, 'Escape', init);
      assert.ok(document.activeElement === field, 'Escape during composition stays in the field');
    }
    await t.key(field, 'Escape');
    assert.ok(document.activeElement === t.pm, 'Escape after composition returns to the editor');
  } finally {
    await t.close();
  }
});

test('TextEditor selection bar keeps the editor runtime scope and direction', async () => {
  const t = await mountSelectionEditor({ scope: 'data-muxui-color-scheme="dark" data-muxui-direction="rtl" dir="rtl"' });
  try {
    await t.select(7, 12);
    const scoped = document.querySelector('#root');
    assert.ok(t.bar().closest('[data-muxui-color-scheme]') === scoped, 'the bar renders inside the scoped dark subtree');
    assert.equal(t.bar().getAttribute('dir'), 'rtl', 'the bar takes the editor direction, not the popover locale direction');
    await t.render({ scope: undefined });
  } finally {
    await t.close();
  }
  const plain = await mountSelectionEditor();
  try {
    await plain.select(7, 12);
    assert.ok(plain.bar().closest('#root') === null, 'an unscoped editor portals to the page as before');
    assert.equal(plain.bar().getAttribute('dir'), 'ltr');
  } finally {
    await plain.close();
  }
});

test('TextEditor selection edits insert plain text with the formatting at the selection start', async () => {
  const t = await mountSelectionEditor();
  try {
    // " brave" starts in plain text and ends in bold; the inserted text follows the start.
    await t.select(6, 12);
    await t.click('Improve');
    assert.equal(await t.apply('insertAfter', '!'), true);
    // Plain text merges with the plain text after it; bold text would stay a node of its own.
    assert.deepEqual(t.blocks()[0].content.find((node) => node.text?.startsWith('!')), { type: 'text', text: '! new world' });
  } finally {
    await t.close();
  }
});

test('TextEditor selection bar removes its painted range when the request callback goes away', async () => {
  const t = await mountSelectionEditor({ onSelectionRequest: () => new Promise(() => {}) });
  try {
    await t.select(7, 12);
    await t.key(t.pm, 'F10', { altKey: true });
    assert.equal(document.querySelector('.muxui-text-editor__selection-range')?.textContent, 'brave', 'focus in the bar paints the range');
    await t.render({ onSelectionRequest: undefined });
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'removing the callback clears the paint');

    await t.render({ onSelectionRequest: () => new Promise(() => {}) });
    await t.select(7, 12);
    await t.click('Improve');
    const { signal } = t.session.actions;
    assert.equal(document.querySelector('.muxui-text-editor__selection-range')?.textContent, 'brave', 'a pending request paints the range');
    await t.render({ onSelectionRequest: undefined });
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'removing the callback mid-request clears the paint');
    assert.equal(signal.aborted, true);
    assert.ok(t.bar() === null, 'expected nothing');
  } finally {
    await t.close();
  }
});

test('TextEditor selection close keeps an applied edit and ignores a finished request', async () => {
  const requests = [];
  const t = await mountSelectionEditor({ onSelectionRequest: (request, actions) => { requests.push(actions); return new Promise(() => {}); } });
  try {
    await t.select(7, 12);
    await t.click('Improve');
    assert.equal(await t.apply('replace', 'plucky'), true);
    await act(async () => requests[0].close());
    assert.equal(t.text(), 'Hello plucky new world', 'close keeps the applied edit');
    assert.ok(t.bar() === null, 'close hides the review bar');
    assert.ok(document.querySelector('.muxui-text-editor__selection-range') === null, 'expected nothing');

    await t.select(1, 5);
    await t.click('Improve');
    await t.click('Cancel');
    await t.click('Explain');
    assert.equal(requests.length, 3);
    await act(async () => requests[1].close());
    assert.equal(requests[2].signal.aborted, false, 'closing a finished request leaves the current one running');
    assert.equal(t.bar().getAttribute('data-muxui-phase'), 'pending');
  } finally {
    await t.close();
  }
});

test('TextEditor selection bar portals into a theme preset scope that has no mode attribute', async () => {
  const t = await mountSelectionEditor({ scope: 'data-muxui-theme="standard-harbour"' });
  try {
    await t.select(7, 12);
    assert.ok(t.bar().closest('[data-muxui-theme]') === document.querySelector('#root'), 'the bar renders inside the preset scope');
  } finally {
    await t.close();
  }
});

test('TextEditor selection dismissal ends at the first selection change, including a collapse', async () => {
  const t = await mountSelectionEditor({ onSelectionRequest: () => new Promise(() => {}) });
  try {
    // close() on one range, then another range, then the first again.
    await t.select(7, 12);
    await t.click('Improve');
    await act(async () => t.session.actions.close());
    assert.ok(t.bar() === null, 'close hides the bar');
    await t.select(1, 5);
    assert.ok(t.bar() !== null, 'another selection shows the bar');
    await t.select(7, 12);
    assert.ok(t.bar() !== null, 'returning to the first range shows it again');

    // A collapse is a selection change too.
    await t.click('Improve');
    await act(async () => t.session.actions.close());
    assert.ok(t.bar() === null);
    await act(async () => t.editor.commands.setTextSelection(9));
    await t.flush();
    await t.select(7, 12);
    assert.ok(t.bar() !== null, 'collapsing and reselecting shows the bar');

    // Escape at rest dismisses the same way.
    await t.key(t.pm, 'Escape');
    assert.ok(t.bar() === null, 'Escape hides the bar');
    await t.select(1, 5);
    await t.select(7, 12);
    assert.ok(t.bar() !== null, 'Escape lasts only until the selection changes');
  } finally {
    await t.close();
  }
});

test('Resizable maintains pair totals, RTL keyboard direction, and cancels pointer commits', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  const changes = [];
  const commits = [];
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(Resizable, { defaultSizes: { left: 50, right: 50 }, onSizesChange: (next) => changes.push(next), onSizesCommit: (next) => commits.push(next) }, React.createElement(ResizablePanel, { id: 'left', minSize: 10, maxSize: 55 }, 'Left'), React.createElement(ResizableHandle, { id: 'split', before: 'left', after: 'right', 'aria-label': 'Resize' }), React.createElement(ResizablePanel, { id: 'right', minSize: 10, maxSize: 90 }, 'Right'))));
    const container = document.querySelector('.muxui-resizable');
    container.getBoundingClientRect = () => ({ width: 1_000, height: 200, top: 0, left: 0, right: 1_000, bottom: 200 });
    const handle = document.querySelector('[data-muxui-handle-id="split"]');
    const props = reactProps(handle);
    await act(async () => {
      props.onPointerDown({ button: 0, pointerId: 1, clientX: 500, currentTarget: handle });
      props.onPointerMove({ pointerId: 1, clientX: 700, currentTarget: handle });
      props.onPointerUp({ pointerId: 1, currentTarget: handle });
    });
    assert.equal(changes.at(-1).left + changes.at(-1).right, 100);
    assert.equal(changes.at(-1).left, 55);
    assert.equal(commits.length, 1);
    document.documentElement.dir = 'rtl';
    await act(async () => reactProps(document.querySelector('[data-muxui-handle-id="split"]')).onKeyDown({ key: 'ArrowRight', shiftKey: false, preventDefault() {}, defaultPrevented: false }));
    assert.equal(changes.at(-1).left, 54);
    const commitCount = commits.length;
    await act(async () => {
      const fresh = document.querySelector('[data-muxui-handle-id="split"]');
      const freshProps = reactProps(fresh);
      freshProps.onPointerDown({ button: 0, pointerId: 2, clientX: 500, currentTarget: fresh });
      freshProps.onPointerMove({ pointerId: 2, clientX: 600, currentTarget: fresh });
      freshProps.onPointerCancel({ pointerId: 2 });
    });
    assert.equal(commits.length, commitCount);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

// Mounts a Resizable of two panels (the first from `minLeft`, both to 90) with the recorded callbacks and key and pointer helpers.
// `show` maps each change to the sizes a controlled parent displays; `update` re-renders with new Resizable props or `minLeft`.
// `layout(sizes)` runs in the parent's layout effect, and `afterCommit(controls)` inside onSizesCommit, where `controls.lock()` disables the Resizable synchronously.
async function mountResizable({ orientation = 'horizontal', dir = 'ltr', controlled = false, start = { left: 50, right: 50 }, show = (next) => next, layout, afterCommit, ...initial } = {}) {
  const dom = new JSDOM(`<!doctype html><html dir="${dir}"><body><div id="root"></div></body></html>`);
  const restore = installDom(dom);
  const changes = [];
  const commits = [];
  const root = createRoot(document.querySelector('#root'));
  const controls = {};
  function Harness({ minLeft, ...props }) {
    const [sizes, setSizes] = React.useState(start);
    const [locked, setLocked] = React.useState(false);
    controls.setSizes = setSizes;
    controls.lock = () => flushSync(() => setLocked(true));
    React.useLayoutEffect(() => layout?.(sizes), [sizes]);
    return React.createElement(Resizable, {
      orientation,
      ...props,
      ...(locked ? { disabled: true } : {}),
      ...(controlled ? { sizes } : { defaultSizes: start }),
      onSizesChange: (next, meta) => { changes.push({ left: next.left, source: meta.source }); if (controlled) setSizes(show(next)); },
      onSizesCommit: (next, meta) => { commits.push({ left: next.left, source: meta.source }); afterCommit?.(controls); },
    }, React.createElement(ResizablePanel, { id: 'left', minSize: minLeft, maxSize: 90 }, 'Left'), React.createElement(ResizableHandle, { id: 'split', before: 'left', after: 'right', 'aria-label': 'Resize' }), React.createElement(ResizablePanel, { id: 'right', minSize: 10, maxSize: 90 }, 'Right'));
  }
  let settings = { minLeft: 10, ...initial };
  const render = () => act(async () => root.render(React.createElement(Harness, settings)));
  await render();
  document.querySelector('.muxui-resizable').getBoundingClientRect = () => ({ width: 1_000, height: 1_000, top: 0, left: 0, right: 1_000, bottom: 1_000 });
  const handle = () => document.querySelector('[data-muxui-handle-id="split"]');
  return {
    changes,
    commits,
    value: () => Number(handle().getAttribute('aria-valuenow')),
    update: (next) => { settings = { ...settings, ...next }; return render(); },
    setSizes: (next) => act(async () => controls.setSizes(next)),
    key: (key, shiftKey = false) => act(async () => reactProps(handle()).onKeyDown({ key, shiftKey, preventDefault() {}, defaultPrevented: false })),
    pointer: (type, point = 500, pointerId = 1) => act(async () => reactProps(handle())[type]({ button: 0, pointerId, clientX: point, clientY: point, currentTarget: handle() })),
    resizeWindow: () => act(async () => { window.dispatchEvent(new window.Event('resize')); }),
    async close() {
      await act(async () => root.unmount());
      restore();
      dom.window.close();
    },
  };
}

// Back is ArrowUp when vertical and ArrowLeft when horizontal, and it grows the first panel in right-to-left.
const keyLayouts = [
  { orientation: 'horizontal', dir: 'ltr', back: 'ArrowLeft', forward: 'ArrowRight', grows: -1 },
  { orientation: 'vertical', dir: 'ltr', back: 'ArrowUp', forward: 'ArrowDown', grows: -1 },
  { orientation: 'horizontal', dir: 'rtl', back: 'ArrowLeft', forward: 'ArrowRight', grows: 1 },
];
for (const { orientation, dir, back, forward, grows } of keyLayouts) {
  test(`Resizable Page Up and Page Down move a ${orientation} ${dir} handle like ${back} and ${forward}, and Home and End reach the pair bounds`, async () => {
    const resizable = await mountResizable({ orientation, dir });
    try {
      const press = async (key, shiftKey = false) => {
        const before = resizable.value();
        await resizable.key(key, shiftKey);
        return resizable.value() - before;
      };
      const backStep = await press(back, true);
      const forwardStep = await press(forward, true);
      assert.equal(backStep, 10 * grows, `Shift+${back} moves 10`);
      assert.equal(forwardStep, -10 * grows, `Shift+${forward} moves 10 the other way`);
      assert.equal(await press('PageUp'), backStep, `Page Up follows ${back}`);
      assert.equal(await press('PageDown'), forwardStep, `Page Down follows ${forward}`);
      await resizable.key('Home');
      assert.equal(resizable.value(), 10, 'Home gives the first panel its smallest size');
      await resizable.key('End');
      assert.equal(resizable.value(), 90, 'End gives the first panel its largest size');
    } finally {
      await resizable.close();
    }
  });
}

for (const controlled of [false, true]) {
  for (const cancelEvent of ['onPointerCancel', 'onLostPointerCapture']) {
    test(`Resizable restores the sizes from before a drag on ${cancelEvent} (${controlled ? 'controlled' : 'uncontrolled'})`, async () => {
      const resizable = await mountResizable({ controlled });
      try {
        await resizable.pointer('onPointerDown', 500);
        await resizable.pointer('onPointerMove', 600);
        await resizable.pointer('onPointerMove', 700);
        assert.equal(resizable.value(), 70);
        await resizable.pointer(cancelEvent);
        assert.equal(resizable.value(), 50);
        assert.deepEqual(resizable.changes, [{ left: 60, source: 'pointer' }, { left: 70, source: 'pointer' }, { left: 50, source: 'pointer' }]);
        assert.deepEqual(resizable.commits, []);
        // The browser can follow a cancel with the other event; the drag is already over.
        await resizable.pointer(cancelEvent === 'onPointerCancel' ? 'onLostPointerCapture' : 'onPointerCancel');
        assert.equal(resizable.changes.length, 3);
        // The next drag starts from the restored sizes and commits normally.
        await resizable.pointer('onPointerDown', 500);
        await resizable.pointer('onPointerMove', 600);
        await resizable.pointer('onPointerUp', 600);
        assert.equal(resizable.value(), 60);
        assert.deepEqual(resizable.commits, [{ left: 60, source: 'pointer' }]);
      } finally {
        await resizable.close();
      }
    });
  }
}

test('Resizable keeps a finished drag when the browser then reports lost pointer capture', async () => {
  const resizable = await mountResizable();
  try {
    await resizable.pointer('onPointerDown', 500);
    await resizable.pointer('onPointerMove', 700);
    await resizable.pointer('onPointerUp', 700);
    await resizable.pointer('onLostPointerCapture');
    assert.equal(resizable.value(), 70);
    assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }]);
    assert.deepEqual(resizable.commits, [{ left: 70, source: 'pointer' }]);
  } finally {
    await resizable.close();
  }
});

test('Resizable reports no restore when a cancelled drag has nothing to restore', async () => {
  const unmoved = await mountResizable();
  try {
    await unmoved.pointer('onPointerDown', 500);
    await unmoved.pointer('onPointerCancel');
    assert.deepEqual(unmoved.changes, []);
  } finally {
    await unmoved.close();
  }
  const returned = await mountResizable();
  try {
    await returned.pointer('onPointerDown', 500);
    await returned.pointer('onPointerMove', 700);
    await returned.pointer('onPointerMove', 500);
    await returned.pointer('onPointerCancel');
    assert.deepEqual(returned.changes, [{ left: 70, source: 'pointer' }, { left: 50, source: 'pointer' }]);
  } finally {
    await returned.close();
  }
});

for (const controlled of [false, true]) {
  const mode = controlled ? 'controlled' : 'uncontrolled';
  test(`Resizable ignores pointer events from other pointers during a drag (${mode})`, async () => {
    const resizable = await mountResizable({ controlled });
    try {
      await resizable.pointer('onPointerDown', 500, 1);
      await resizable.pointer('onPointerMove', 700, 1);
      // A second pointer cannot start a gesture, and its events leave the first pointer's gesture running.
      await resizable.pointer('onPointerDown', 300, 2);
      for (const type of ['onPointerMove', 'onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) await resizable.pointer(type, 100, 2);
      assert.equal(resizable.value(), 70);
      assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }]);
      assert.deepEqual(resizable.commits, []);
      await resizable.pointer('onPointerMove', 800, 1);
      await resizable.pointer('onPointerUp', 800, 1);
      assert.equal(resizable.value(), 80);
      assert.deepEqual(resizable.commits, [{ left: 80, source: 'pointer' }]);
    } finally {
      await resizable.close();
    }
  });

  test(`Resizable skips the restore when the starting sizes no longer fit once rounded (${mode})`, async () => {
    const resizable = await mountResizable({ controlled, start: { left: 50.49, right: 49.51 }, minLeft: 50.1 });
    try {
      await resizable.pointer('onPointerDown', 500);
      await resizable.pointer('onPointerMove', 600);
      assert.equal(resizable.value(), 60.49);
      // At precision 0 the starting 50.49 rounds to 50, below the first panel's minimum of 50.1.
      await resizable.update({ precision: 0 });
      await resizable.pointer('onPointerCancel');
      assert.deepEqual(resizable.changes, [{ left: 60.49, source: 'pointer' }]);
      assert.deepEqual(resizable.commits, []);
    } finally {
      await resizable.close();
    }
  });

  const interruptions = [
    ['a window resize', (resizable) => resizable.resizeWindow()],
    ['becoming disabled', (resizable) => resizable.update({ disabled: true })],
    ['becoming read-only', (resizable) => resizable.update({ readOnly: true })],
  ];
  for (const [name, interrupt] of interruptions) {
    test(`Resizable restores the sizes from before a drag on ${name} (${mode})`, async () => {
      const resizable = await mountResizable({ controlled });
      try {
        await resizable.pointer('onPointerDown', 500);
        await resizable.pointer('onPointerMove', 700);
        assert.equal(resizable.value(), 70);
        await interrupt(resizable);
        assert.equal(resizable.value(), 50);
        assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }, { left: 50, source: 'pointer' }]);
        // The pointer events that follow find the drag already over.
        await resizable.pointer('onPointerUp', 700);
        await resizable.pointer('onLostPointerCapture', 700);
        assert.equal(resizable.changes.length, 2);
        assert.deepEqual(resizable.commits, []);
      } finally {
        await resizable.close();
      }
    });
  }
}

test('Resizable reports nothing when it unmounts mid-drag or a controlled parent shows other sizes', async () => {
  const unmounting = await mountResizable();
  try {
    await unmounting.pointer('onPointerDown', 500);
    await unmounting.pointer('onPointerMove', 700);
  } finally {
    await unmounting.close();
  }
  assert.deepEqual(unmounting.changes, [{ left: 70, source: 'pointer' }]);
  assert.deepEqual(unmounting.commits, []);
  const adjusting = await mountResizable({ controlled: true, show: () => ({ left: 60, right: 40 }) });
  try {
    await adjusting.pointer('onPointerDown', 500);
    await adjusting.pointer('onPointerMove', 700);
    await adjusting.pointer('onPointerCancel');
    assert.equal(adjusting.value(), 60);
    assert.deepEqual(adjusting.changes, [{ left: 70, source: 'pointer' }]);
    assert.deepEqual(adjusting.commits, []);
  } finally {
    await adjusting.close();
  }
});

test('Resizable keeps an invalid Handle inert when pointer and key events reach it', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>');
  const restore = installDom(dom);
  const root = createRoot(document.querySelector('#root'));
  try {
    // A Handle without its required id makes the layout invalid.
    await act(async () => root.render(React.createElement(Resizable, { defaultSizes: { left: 50, right: 50 } }, React.createElement(ResizablePanel, { id: 'left' }), React.createElement(ResizableHandle, { before: 'left', after: 'right', 'aria-label': 'Resize' }), React.createElement(ResizablePanel, { id: 'right' }))));
    const handle = document.querySelector('.muxui-resizable__handle');
    assert.equal(handle.getAttribute('aria-disabled'), 'true');
    const props = reactProps(handle);
    const pointerEvent = { button: 0, pointerId: 1, clientX: 5, clientY: 5, currentTarget: handle };
    for (const type of ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel', 'onLostPointerCapture']) assert.doesNotThrow(() => props[type](pointerEvent), type);
    assert.doesNotThrow(() => props.onKeyDown({ key: 'ArrowRight', shiftKey: false, preventDefault() {}, defaultPrevented: false }));
  } finally {
    await act(async () => root.unmount());
    restore();
    dom.window.close();
  }
});

for (const controlled of [false, true]) {
  test(`Resizable keeps a committed drag when onSizesCommit disables it synchronously (${controlled ? 'controlled' : 'uncontrolled'})`, async () => {
    const resizable = await mountResizable({ controlled, afterCommit: (controls) => controls.lock() });
    try {
      await resizable.pointer('onPointerDown', 500);
      await resizable.pointer('onPointerMove', 700);
      await resizable.pointer('onPointerUp', 700);
      assert.equal(resizable.value(), 70);
      assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }]);
      assert.deepEqual(resizable.commits, [{ left: 70, source: 'pointer' }]);
    } finally {
      await resizable.close();
    }
  });
}

test('Resizable leaves sizes a controlled parent set before the first move alone', async () => {
  const resizable = await mountResizable({ controlled: true });
  try {
    await resizable.pointer('onPointerDown', 500);
    await resizable.setSizes({ left: 60, right: 40 });
    await resizable.pointer('onPointerMove', 700);
    await resizable.pointer('onPointerCancel');
    assert.equal(resizable.value(), 60);
    assert.deepEqual(resizable.changes, []);
    assert.deepEqual(resizable.commits, []);
  } finally {
    await resizable.close();
  }
});

test('Resizable does not restore over sizes a controlled parent substituted, even from the parent\'s layout effect', async () => {
  const resizable = await mountResizable({
    controlled: true,
    show: () => ({ left: 60, right: 40 }),
    layout: (sizes) => { if (sizes.left === 60) window.dispatchEvent(new window.Event('resize')); },
  });
  try {
    await resizable.pointer('onPointerDown', 500);
    await resizable.pointer('onPointerMove', 700);
    assert.equal(resizable.value(), 60);
    assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }]);
    await resizable.pointer('onPointerCancel');
    assert.deepEqual(resizable.changes, [{ left: 70, source: 'pointer' }]);
    assert.deepEqual(resizable.commits, []);
  } finally {
    await resizable.close();
  }
});

test('Resizable rejects simultaneous controlled and default sizes at runtime', () => {
  const html = renderToStaticMarkup(React.createElement(Resizable, { sizes: { left: 50, right: 50 }, defaultSizes: { left: 40, right: 60 } }, React.createElement(ResizablePanel, { id: 'left' }), React.createElement(ResizableHandle, { id: 'split', before: 'left', after: 'right', 'aria-label': 'Resize' }), React.createElement(ResizablePanel, { id: 'right' })));
  assert.match(html, /data-muxui-state-invalid="true"/u);
});

test('Lightbox derives its dialog label, selects the first default item, navigates, and restores focus', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    root = createRoot(document.querySelector('#root'));
    const items = [{ key: 'one', label: 'First' }, { key: 'two', label: 'Second' }];
    await act(async () => root.render(React.createElement(Lightbox, { items, defaultOpen: true },
      React.createElement(LightboxTrigger, { itemKey: 'one' }, 'Open'),
      React.createElement(LightboxBackdrop, null, React.createElement(LightboxPopup, null,
        React.createElement(LightboxContent, { renderContent: ({ item }) => React.createElement('span', null, item.label) }),
        React.createElement(LightboxClose, null))))));
    assert.ok(document.querySelector('[role="dialog"][aria-label="First"]'));
    assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /First/u);
    const trigger = document.querySelector('.muxui-lightbox__trigger');
    await act(async () => { trigger.focus(); trigger.click(); });
    const popup = document.querySelector('.muxui-lightbox__popup');
    await act(async () => popup.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })));
    assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /Second/u);
    await act(async () => document.querySelector('.muxui-lightbox__close').click());
    await act(async () => Promise.resolve());
    assert.equal(document.querySelector('[role="dialog"]') === null, true, 'close removes the dialog');
    assert.equal(document.activeElement, trigger);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Lightbox maps a left swipe to previous in RTL', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  try {
    document.documentElement.dir = 'rtl';
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(Lightbox, { items: [{ key: 'one', label: 'First' }, { key: 'two', label: 'Second' }], defaultOpen: true, defaultSelectedKey: 'two', loop: true, renderContent: (item) => item.label }, React.createElement(LightboxBackdrop, null, React.createElement(LightboxPopup, null, React.createElement(LightboxContent, null))))));
    const popup = document.querySelector('.muxui-lightbox__popup');
    const touchEvent = (type, points) => {
      const event = new window.Event(type, { bubbles: true });
      Object.defineProperty(event, type === 'touchstart' ? 'touches' : 'changedTouches', { value: points });
      return event;
    };
    await act(async () => {
      popup.dispatchEvent(touchEvent('touchstart', [{ clientX: 100 }]));
      popup.dispatchEvent(touchEvent('touchend', [{ clientX: 20 }]));
    });
    assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /First/u);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});

test('Lightbox repeats controlled interaction requests and restores focus after actual close', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const restore = installDom(dom);
  let root;
  let acceptOpen = false;
  const openChanges = [];
  const selectedChanges = [];
  function Harness() {
    const [open, setOpen] = React.useState(true);
    const [selectedKey, setSelectedKey] = React.useState('one');
    return React.createElement(Lightbox, {
      items: [{ key: 'one', label: 'First' }, { key: 'two', label: 'Second' }],
      open,
      selectedKey,
      loop: true,
      onOpenChange: (next) => { openChanges.push(next); if (acceptOpen) setOpen(next); },
      onSelectedChange: (next) => { selectedChanges.push(next); if (acceptOpen) setSelectedKey(next); },
    }, React.createElement(LightboxTrigger, { itemKey: 'one' }, 'Open'), React.createElement(LightboxBackdrop, null,
      React.createElement(LightboxPopup, null,
        React.createElement(LightboxContent, { renderContent: ({ item }) => React.createElement('span', null, item.label) }),
        React.createElement(LightboxNext, { 'aria-label': 'Next image' }),
        React.createElement(LightboxClose, null))));
  }
  try {
    root = createRoot(document.querySelector('#root'));
    await act(async () => root.render(React.createElement(Harness)));
    const trigger = document.querySelector('.muxui-lightbox__trigger');
    await act(async () => trigger.focus());
    await act(async () => trigger.click());
    const next = document.querySelector('.muxui-lightbox__next');
    await act(async () => next.click());
    await act(async () => next.click());
    assert.deepEqual(selectedChanges, ['two', 'two']);
    assert.match(document.querySelector('[role="dialog"]')?.textContent ?? '', /First/u);

    const close = document.querySelector('.muxui-lightbox__close');
    await act(async () => close.focus());
    await act(async () => close.click());
    await act(async () => Promise.resolve());
    assert.deepEqual(openChanges, [false]);
    assert.equal(Boolean(document.activeElement?.closest('[role="dialog"]')), true, 'rejected close keeps focus inside the dialog');

    acceptOpen = true;
    await act(async () => close.click());
    await act(async () => Promise.resolve());
    assert.deepEqual(openChanges, [false, false]);
    assert.equal(document.querySelector('[role="dialog"]'), null);
    assert.equal(document.activeElement, trigger);
  } finally {
    await act(async () => root?.unmount());
    restore();
    dom.window.close();
  }
});
