import React from 'react';
import type { ForwardRefExoticComponent, HTMLAttributes, ReactElement, ReactNode, RefAttributes } from 'react';
import { Lexer, Tokenizer } from 'marked';
import type { Tokens } from 'marked';

// Annotated `: number`: inferred, each would be declared as its literal, narrower than the type consumers have.
/** Longest accepted source, in UTF-16 code units. */
export const MARKDOWN_SOURCE_LIMIT: number = 100_000;
/** Most lines accepted in a source. A trailing newline starts a final blank line. */
export const MARKDOWN_LINE_LIMIT: number = 10_000;
/** Longest accepted single line, in UTF-16 code units. */
export const MARKDOWN_LINE_LENGTH_LIMIT: number = 10_000;
/** Deepest accepted nesting of block and inline structure. */
export const MARKDOWN_DEPTH_LIMIT: number = 32;
/** Most parsed nodes accepted. */
export const MARKDOWN_NODE_LIMIT: number = 10_000;
const HTTP_PROTOCOLS = new Set(['http:', 'https:']);
const LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
const SCHEME = /^[A-Za-z][A-Za-z\d+.-]*:/u;
const cx = (...values: unknown[]) => values.filter(Boolean).join(' ');
// The Markdown parser decodes numeric character references in text (`&#60;` is `<`), and in a run where it decoded
// one it also writes each bare `&` and each `&#38;` as `&amp;`. decodeText then decodes the five named references
// `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&#39;` once, as HTML would show them, so `&amp;lt;` and `&#38;lt;` show as
// `&lt;`, and React escapes the result. Other named references, such as `&copy;`, show as typed. Code, autolinks
// and URLs keep every character and are never decoded.
const TEXT_ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decodeText = (value = '') => value.replace(/&(?:amp|lt|gt|quot|#39);/gu, (entity) => TEXT_ENTITIES[entity] ?? entity);
// The parser's own rule for numeric references, which it skips for text inside a raw tag (<pre>, <code>, <kbd>,
// <script>) and marks `escaped`. Code 0, surrogates and codes past U+10FFFF become U+FFFD.
const NUMERIC_REFERENCE = /&#(?:(\d{1,7})|[Xx]([A-Fa-f\d]{1,6}));/u;
const NUMERIC_REFERENCE_OR_AMPERSAND = /&#(?:(\d{1,7})|[Xx]([A-Fa-f\d]{1,6}));|&(?!(?:#\d{1,7}|#[Xx][A-Fa-f\d]{1,6}|\w+);)/gu;
const decodeNumeric = (value: string) => (NUMERIC_REFERENCE.test(value)
  ? value.replace(NUMERIC_REFERENCE_OR_AMPERSAND, (_match, decimal?: string, hex?: string) => {
    const code = decimal !== undefined ? Number.parseInt(decimal, 10) : hex !== undefined ? Number.parseInt(hex, 16) : undefined;
    if (code === undefined) return '&amp;';
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�';
    return code === 38 ? '&amp;' : String.fromCodePoint(code);
  })
  : value);
// Text inside a dropped raw tag reads like the same text outside it.
const tokenText = (token: MarkdownToken) => decodeText(token.escaped ? decodeNumeric(token.text ?? '') : token.text);
const LEXER_OPTIONS = { async: false, breaks: false, gfm: false, pedantic: false } as const;

// Emphasis by CommonMark's delimiter algorithm (spec 0.31.2, section 6.2 and its appendix). The parser decides each
// opener on its own and leaves some dense runs literal that CommonMark reads, such as `**~~a~~*b*c**d`, so this pairs
// every `*` and `_` run of an inline source once and answers the parser's question at each delimiter from the pairs.
const WHITESPACE = /[\t\n\f\r\p{Zs}]/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
// A pair as seen from its opening delimiters: one for emphasis or two for strong emphasis, and where its closing ones end.
type EmphasisPair = { size: 1 | 2; end: number };
type DelimiterRun = { character: string; start: number; count: number; length: number; open: boolean; close: boolean };

/** The character, a surrogate pair included, that ends before `index`. */
function characterBefore(source: string, index: number): string {
  const low = source.charCodeAt(index - 1);
  const high = source.charCodeAt(index - 2);
  return low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff ? source.slice(index - 2, index) : source[index - 1];
}

/**
 * The pairs of a masked inline source, keyed by where each opens. The parser masks code, links, raw HTML and escapes
 * with characters that keep their length and start and end with punctuation, as the text they hide does. `edge` stands
 * for the text either side: a space for a block, a bracket for a link's text.
 */
function pairEmphasis(source: string, edge: string): Map<number, EmphasisPair> {
  const runs: DelimiterRun[] = [];
  for (let start = 0; start < source.length;) {
    const character = source[start];
    if (character !== '*' && character !== '_') { start += 1; continue; }
    let end = start + 1;
    while (source[end] === character) end += 1;
    const before = start === 0 ? edge : characterBefore(source, start);
    const after = end === source.length ? edge : String.fromCodePoint(source.codePointAt(end)!);
    const beforeSpace = WHITESPACE.test(before);
    const afterSpace = WHITESPACE.test(after);
    const beforePunctuation = PUNCTUATION.test(before);
    const afterPunctuation = PUNCTUATION.test(after);
    const left = !afterSpace && (!afterPunctuation || beforeSpace || beforePunctuation);
    const right = !beforeSpace && (!beforePunctuation || afterSpace || afterPunctuation);
    runs.push({
      character, start, count: end - start, length: end - start,
      open: character === '*' ? left : left && (!right || beforePunctuation),
      close: character === '*' ? right : right && (!left || afterPunctuation),
    });
    start = end;
  }
  const pairs = new Map<number, EmphasisPair>();
  // Runs before the current closer that may still open, in order, and per kind of closer how far down a search for its
  // opener can still succeed, which keeps the whole pass linear.
  const stack: number[] = [];
  const bottoms = new Map<string, number>();
  for (const [index, closer] of runs.entries()) {
    const kind = `${closer.character}${closer.open}${closer.length % 3}`;
    while (closer.close && closer.count > 0) {
      const bottom = bottoms.get(kind) ?? -1;
      let position = stack.length - 1;
      for (; position >= 0 && stack[position] > bottom; position -= 1) {
        const opener = runs[stack[position]];
        // Where either run can both open and close, they pair only when their whole lengths do not add up to a multiple
        // of three, unless each is a multiple of three.
        const odd = (opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 && !(opener.length % 3 === 0 && closer.length % 3 === 0);
        if (opener.character === closer.character && !odd) break;
      }
      if (position < 0 || stack[position] <= bottom) {
        bottoms.set(kind, index - 1);
        break;
      }
      const opener = runs[stack[position]];
      const size = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
      opener.count -= size;
      pairs.set(opener.start + opener.count, { size, end: closer.start + size });
      closer.start += size;
      closer.count -= size;
      stack.length = opener.count > 0 ? position + 1 : position;
    }
    if (closer.open && closer.count > 0) stack.push(index);
  }
  return pairs;
}

/** The parser's tokenizer with CommonMark's emphasis: see pairEmphasis. */
class EmphasisTokenizer extends Tokenizer {
  // The pairs of the inline source being read, with where that source starts in the source they were found in; the
  // pairs an emphasis's own text will use; and the edge of a source read from here on.
  #current: { masked: string; pairs: Map<number, EmphasisPair>; offset: number } | undefined;
  #pending: { masked: string; pairs: Map<number, EmphasisPair>; offset: number } | undefined;
  #edge = ' ';

  // A link's text is read as a source of its own, between brackets.
  #between<T>(edge: string, read: () => T): T {
    const [current, pending, previousEdge] = [this.#current, this.#pending, this.#edge];
    this.#current = undefined;
    this.#pending = undefined;
    this.#edge = edge;
    try {
      return read();
    } finally {
      this.#current = current;
      this.#pending = pending;
      this.#edge = previousEdge;
    }
  }

  override link(src: string) { return this.#between('[', () => super.link(src)); }

  override reflink(src: string, links: Parameters<Tokenizer['reflink']>[1]) { return this.#between('[', () => super.reflink(src, links)); }

  override emStrong(src: string, maskedSrc: string): Tokens.Em | Tokens.Strong | undefined {
    if (this.#current?.masked !== maskedSrc) {
      // Kept as this string, so the next call compares it by reference.
      this.#current = this.#pending?.masked === maskedSrc ? { ...this.#pending, masked: maskedSrc } : { masked: maskedSrc, pairs: pairEmphasis(maskedSrc, this.#edge), offset: 0 };
      this.#pending = undefined;
    }
    const { pairs, offset } = this.#current;
    const at = maskedSrc.length - src.length;
    const pair = pairs.get(offset + at);
    if (!pair) return undefined;
    const raw = src.slice(0, pair.end - offset - at);
    const text = raw.slice(pair.size, -pair.size);
    // The emphasis's text is read next as a source of its own: it keeps the pairs found here.
    const current = this.#current;
    this.#pending = { masked: maskedSrc.slice(at + pair.size, at + raw.length - pair.size), pairs, offset: offset + at + pair.size };
    try {
      return { type: pair.size === 1 ? 'em' : 'strong', raw, text, tokens: this.lexer.inlineTokens(text) };
    } finally {
      this.#current = current;
      this.#pending = undefined;
    }
  }
}

/**
 * The props Mux UI defines for Markdown; the catalog's web.react API is derived from this
 * type (Decision 0031). It is a type literal, as the props were before the move.
 */
type MarkdownOwnProps = {
  /** The Markdown to render. Raw HTML is dropped, and a source over one of the exported limits is replaced by invalidFallback. */
  source: string;
  /** The absolute HTTP(S) URL, with no username or password, that relative links and images resolve against. Without it, relative links and images are not allowed. */
  baseUrl?: string;
  /** What replaces the whole content when baseUrl is invalid or the source fails a limit. Markdown reads no MuxProvider labels, so pass translated text here. */
  invalidFallback?: ReactNode;
};

export type MarkdownProps = HTMLAttributes<HTMLDivElement> & MarkdownOwnProps;

// A table cell as the renderer reads it: only its inline tokens.
type MarkdownCell = { tokens?: MarkdownToken[] };
// A marked token as the renderer reads it: the fields it reads, each optional because the renderer checks it
// before use. Every token marked produces fits, as its own Token union is closed shapes plus an open one.
type MarkdownToken = {
  type: string; raw?: string; text?: string; escaped?: boolean; href?: string; autolink?: boolean; lang?: string; depth?: number; ordered?: boolean; start?: number | ''; loose?: boolean;
  tokens?: MarkdownToken[]; items?: MarkdownToken[]; header?: MarkdownCell[]; rows?: MarkdownCell[][];
};
// One rendered inline piece: text, or an element.
type Piece = string | ReactElement;

function safeUrl(value: unknown, protocols: ReadonlySet<string>, baseUrl?: string, allowFragment = false): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) return undefined;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return undefined;
  }
  if (value.startsWith('#')) {
    if (!allowFragment) return undefined;
    try { new URL(value, 'https://mux.invalid/'); return value; } catch { return undefined; }
  }
  if (!SCHEME.test(value) && baseUrl === undefined) return undefined;
  try {
    const absolute = SCHEME.test(value);
    const url = baseUrl === undefined ? new URL(value) : new URL(value, baseUrl);
    if (!protocols.has(url.protocol) || url.username !== '' || url.password !== '') return undefined;
    if (url.protocol === 'mailto:' && /^mailto:[^/?#]*:.*@/iu.test(value)) return undefined;
    return absolute ? value : url.href;
  } catch {
    return undefined;
  }
}

// A trailing newline starts a final blank line, so it counts as a line like CodeBlock's.
function bounded(source: unknown): string | undefined {
  if (typeof source !== 'string') return 'MARKDOWN_INVALID_SOURCE_TYPE';
  if (source.length > MARKDOWN_SOURCE_LIMIT) return 'MARKDOWN_SOURCE_LIMIT_EXCEEDED';
  let lines = 1;
  let lineLength = 0;
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index);
    if (code === 10 || code === 13) {
      if (++lines > MARKDOWN_LINE_LIMIT) return 'MARKDOWN_LINE_LIMIT_EXCEEDED';
      lineLength = 0;
      if (code === 13 && source.charCodeAt(index + 1) === 10) index += 1;
    } else if (++lineLength > MARKDOWN_LINE_LENGTH_LIMIT) {
      return 'MARKDOWN_LINE_LENGTH_LIMIT_EXCEEDED';
    }
  }
  return undefined;
}

function childTokens(token: MarkdownToken): MarkdownToken[][] {
  const groups: MarkdownToken[][] = [];
  if (Array.isArray(token.tokens)) groups.push(token.tokens);
  if (token.type === 'list' && Array.isArray(token.items)) {
    for (const item of token.items) if (item) groups.push([item]);
  }
  if (token.type === 'table') {
    for (const cell of [...(token.header ?? []), ...(token.rows ?? []).flat()]) {
      if (Array.isArray(cell.tokens)) groups.push(cell.tokens);
    }
  }
  return groups;
}

// Counts and depth-checks every token. The parser lexes an image's description into inline tokens, so they meet
// the same limits as any other content.
function assertBounds(tokens: MarkdownToken[]): number {
  let count = 0;
  const seen = new Set<MarkdownToken>();
  const visit = (group: MarkdownToken[], depth: number): void => {
    if (depth > MARKDOWN_DEPTH_LIMIT) throw new Error('MARKDOWN_DEPTH_LIMIT_EXCEEDED');
    for (const token of group) {
      if (!token || typeof token !== 'object') continue;
      if (seen.has(token)) continue;
      seen.add(token);
      if (++count > MARKDOWN_NODE_LIMIT) throw new Error('MARKDOWN_NODE_LIMIT_EXCEEDED');
      const childDepth = ['blockquote', 'list', 'strong', 'em', 'link', 'image'].includes(token.type) ? depth + 1 : depth;
      if (childDepth > MARKDOWN_DEPTH_LIMIT) throw new Error('MARKDOWN_DEPTH_LIMIT_EXCEEDED');
      for (const children of childTokens(token)) visit(children, childDepth);
    }
  };
  visit(tokens, 0);
  return count;
}

// An autolink's text is the spelling inside its angle brackets, never decoded.
const autolinkText = (token: MarkdownToken) => (token.autolink ? token.text : undefined);

// The plain text of inline tokens, for image alt text: emphasis, links and images give their text, code keeps
// every character, and a dropped tag keeps its text as written, as the parser gives it.
function plainText(tokens: MarkdownToken[] | undefined, depth = 0): string {
  if (depth > MARKDOWN_DEPTH_LIMIT) throw new Error('MARKDOWN_DEPTH_LIMIT_EXCEEDED');
  let output = '';
  for (const token of tokens ?? []) {
    if (token.type === 'br') output += '\n';
    else if (token.type === 'html') output += token.text ?? '';
    else if (token.type === 'link' && autolinkText(token) !== undefined) output += autolinkText(token);
    else if (Array.isArray(token.tokens)) output += plainText(token.tokens, depth + 1);
    else if (token.type === 'codespan') output += token.text ?? '';
    else output += tokenText(token);
  }
  return output;
}

function inline(tokens: MarkdownToken[] | undefined, baseUrl: string | undefined, depth = 0): Piece[] {
  if (depth > MARKDOWN_DEPTH_LIMIT) throw new Error('MARKDOWN_DEPTH_LIMIT_EXCEEDED');
  const output: (Piece | Piece[])[] = [];
  for (const [index, token] of (tokens ?? []).entries()) {
    const key = `${depth}-${index}`;
    if (token.type === 'html') {
      continue;
    }
    if (token.type === 'text' || token.type === 'escape') {
      output.push(Array.isArray(token.tokens) ? inline(token.tokens, baseUrl, depth + 1) : tokenText(token));
      continue;
    }
    if (token.type === 'strong') { output.push(React.createElement('strong', { key, className: 'muxui-markdown__strong' }, inline(token.tokens, baseUrl, depth + 1))); continue; }
    if (token.type === 'em') { output.push(React.createElement('em', { key, className: 'muxui-markdown__emphasis' }, inline(token.tokens, baseUrl, depth + 1))); continue; }
    if (token.type === 'del') { output.push(inline(token.tokens, baseUrl, depth + 1)); continue; }
    if (token.type === 'codespan') { output.push(React.createElement('code', { key, className: 'muxui-markdown__code' }, token.text)); continue; }
    if (token.type === 'br') { output.push(React.createElement('br', { key, className: 'muxui-markdown__break' })); continue; }
    if (token.type === 'image') {
      const src = safeUrl(token.href, HTTP_PROTOCOLS, baseUrl);
      const alt = plainText(token.tokens, depth + 1);
      output.push(src ? React.createElement('img', { key, className: 'muxui-markdown__image', src, alt }) : alt);
      continue;
    }
    if (token.type === 'link') {
      // An autolink shows the spelling inside its angle brackets (see autolinkText); the parser links an email
      // autolink with mailto:. Its children are still rendered first, so it meets the same depth limit as any link.
      const rendered = inline(token.tokens, baseUrl, depth + 1);
      const children = autolinkText(token) ?? rendered;
      const href = safeUrl(token.href, LINK_PROTOCOLS, baseUrl, true);
      output.push(href
        ? React.createElement('a', { key, className: 'muxui-link', href, rel: 'noreferrer noopener' }, children)
        : children);
      continue;
    }
    if (Array.isArray(token.tokens)) output.push(inline(token.tokens, baseUrl, depth + 1));
    else if (typeof token.text === 'string') output.push(token.text);
  }
  const merged: Piece[] = [];
  for (const value of output.flat()) {
    if (typeof value === 'string' && typeof merged.at(-1) === 'string') merged[merged.length - 1] += value;
    else merged.push(value);
  }
  return merged;
}

// In a tight list item, text renders inline without a paragraph, as CommonMark renders it. Text after another
// block starts on a new line, so text on either side of a dropped HTML block stays apart.
function blocks(tokens: MarkdownToken[] | undefined, baseUrl: string | undefined, depth = 0, counter = { value: 0 }, tight = false): ReactElement[] {
  if (depth > MARKDOWN_DEPTH_LIMIT) throw new Error('MARKDOWN_DEPTH_LIMIT_EXCEEDED');
  return (tokens ?? []).flatMap((token, index) => {
    const key = `${depth}-${index}`;
    if (token.type === 'space' || token.type === 'html' || token.type === 'def') return [];
    counter.value += 1;
    if (counter.value > MARKDOWN_NODE_LIMIT) throw new Error('MARKDOWN_NODE_LIMIT_EXCEEDED');
    // A heading token always has a depth.
    if (token.type === 'heading') return React.createElement(`h${Math.min(6, Math.max(1, token.depth!))}`, { key, className: 'muxui-markdown__heading' }, inline(token.tokens, baseUrl, depth + 1));
    if (tight && token.type === 'text') {
      return React.createElement(React.Fragment, { key }, index > 0 ? '\n' : undefined, inline(token.tokens ?? [{ type: 'text', text: token.text }], baseUrl, depth + 1));
    }
    if (token.type === 'paragraph' || token.type === 'text') return React.createElement('p', { key, className: 'muxui-markdown__paragraph' }, inline(token.tokens ?? [{ type: 'text', text: token.text }], baseUrl, depth + 1));
    if (token.type === 'code') {
      if (!(typeof token.raw === 'string' && (token.raw.startsWith('```') || token.raw.startsWith('~~~')))) {
        return React.createElement('p', { key, className: 'muxui-markdown__paragraph' }, token.text ?? '');
      }
      const language = typeof token.lang === 'string' ? token.lang.trim().split(/\s+/u, 1)[0].replace(/[^a-z0-9_-]/giu, '') : '';
      return React.createElement('pre', { key, className: 'muxui-markdown__code-block', 'data-muxui-language': language || undefined }, React.createElement('code', { className: 'muxui-markdown__code-block-content' }, token.text));
    }
    if (token.type === 'blockquote') return React.createElement('blockquote', { key, className: 'muxui-markdown__blockquote' }, blocks(token.tokens, baseUrl, depth + 1, counter));
    if (token.type === 'list') {
      const Tag = token.ordered ? 'ol' : 'ul';
      // An ordered list carries the number it starts at, which may be 0; a bullet list carries ''.
      const start = token.ordered && typeof token.start === 'number' && token.start !== 1 ? token.start : undefined;
      return React.createElement(Tag, { key, className: 'muxui-markdown__list', start }, (token.items ?? []).map((item, itemIndex) => React.createElement('li', { key: itemIndex, className: 'muxui-markdown__list-item' }, blocks(item.tokens, baseUrl, depth + 1, counter, !item.loose))));
    }
    if (token.type === 'hr') return React.createElement('hr', { key, className: 'muxui-markdown__rule' });
    if (Array.isArray(token.tokens)) return React.createElement('p', { key, className: 'muxui-markdown__paragraph' }, inline(token.tokens, baseUrl, depth + 1));
    return [];
  });
}

/** Renders a bounded Markdown subset. Raw HTML and unsafe URLs are removed. */
export const Markdown: ForwardRefExoticComponent<MarkdownProps & RefAttributes<HTMLDivElement>> = React.forwardRef<HTMLDivElement, MarkdownProps>(function Markdown({ source, baseUrl, invalidFallback = 'Content unavailable', className, dangerouslySetInnerHTML: _dangerous, ...props }, ref) {
  const failure = bounded(source);
  const safeBase = safeUrl(baseUrl, HTTP_PROTOCOLS);
  const rootProps = { ...props, ref, className: cx('muxui-markdown', className) };
  if (failure || (baseUrl !== undefined && safeBase === undefined)) {
    return React.createElement('div', { ...rootProps, 'data-muxui-markdown-error': failure ?? 'MARKDOWN_INVALID_BASE_URL' }, invalidFallback);
  }
  try {
    const tokens = Lexer.lex(source, { ...LEXER_OPTIONS, tokenizer: new EmphasisTokenizer() });
    assertBounds(tokens);
    return React.createElement('div', rootProps, blocks(tokens, safeBase));
  } catch (error) {
    const code = error instanceof Error && error.message.startsWith('MARKDOWN_') ? error.message : 'MARKDOWN_PARSER_FAILED';
    return React.createElement('div', { ...rootProps, 'data-muxui-markdown-error': code }, invalidFallback);
  }
});
Markdown.displayName = 'Markdown';
