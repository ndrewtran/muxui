import { Lexer, Tokenizer } from 'marked';
import type { Token } from 'marked';

const LEXER_OPTIONS = { async: false, breaks: false, gfm: false, pedantic: false } as const;
// The parser's own rule for numeric references, which it skips for text inside a raw tag (<pre>, <code>, <kbd>,
// <script>) and marks `escaped`. Code 0, surrogates and codes past U+10FFFF become U+FFFD.
const NUMERIC_REFERENCE = /&#(?:(\d{1,7})|[Xx]([A-Fa-f\d]{1,6}));/u;
const NUMERIC_REFERENCE_OR_AMPERSAND = /&#(?:(\d{1,7})|[Xx]([A-Fa-f\d]{1,6}));|&(?!(?:#\d{1,7}|#[Xx][A-Fa-f\d]{1,6}|\w+);)/gu;
export const decodeNumeric = (value: string): string => (NUMERIC_REFERENCE.test(value)
  ? value.replace(NUMERIC_REFERENCE_OR_AMPERSAND, (_match, decimal?: string, hex?: string) => {
    const code = decimal !== undefined ? Number.parseInt(decimal, 10) : hex !== undefined ? Number.parseInt(hex, 16) : undefined;
    if (code === undefined) return '&amp;';
    if (code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '�';
    return code === 38 ? '&amp;' : String.fromCodePoint(code);
  })
  : value);

// Emphasis by CommonMark's delimiter algorithm (spec 0.31.2, section 6.2 and its appendix). The parser decides each
// opener on its own and leaves some dense runs literal that CommonMark reads, such as `**~~a~~*b*c**d`. So it reads each
// inline source with its emphasis turned off, and the `*` and `_` runs of the text it leaves are paired afterwards, as
// CommonMark pairs them once links, code, raw HTML, autolinks and escapes are read.
const WHITESPACE = /[\t\n\f\r\p{Zs}]/u;
// A pattern that matches nothing, sticky so each try fails where it starts rather than scanning the rest of the text.
const NEVER = /(?!)/y;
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
 * The pairs of an inline source whose delimiters outside text are hidden, keyed by where each opens, and those places in
 * order. `edge` stands for the text either side: a space for a block, a bracket for a link's text.
 */
function pairEmphasis(source: string, edge: string): { pairs: Map<number, EmphasisPair>; openings: number[] } {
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
  const starts = runs.map(({ start }) => start);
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
  const openings: number[] = [];
  for (const [index, { length }] of runs.entries()) {
    for (let at = starts[index]; at < starts[index] + length; at += 1) if (pairs.has(at)) openings.push(at);
  }
  return { pairs, openings };
}

/**
 * `tokens`, read from `source` with no emphasis, with the pairs of `*` and `_` in their text made emphasis. Every other
 * token hides its delimiters, as CommonMark reads code, links, raw HTML, autolinks and escapes first.
 */
function emphasize(source: string, tokens: Token[], edge: string): Token[] {
  if (!source.includes('*') && !source.includes('_')) return tokens;
  let hidden = '';
  const starts: number[] = [];
  for (const token of tokens) {
    starts.push(hidden.length);
    hidden += token.type === 'text' ? token.raw : token.raw.replace(/[*_]/gu, '+');
  }
  // Each token takes its raw text from the source, so this holds; were it ever not to, the text stays as read.
  if (hidden.length !== source.length) return tokens;
  const { pairs, openings } = pairEmphasis(hidden, edge);
  if (pairs.size === 0) return tokens;
  // Both only move forward, as the tokens are built in order.
  let opening = 0;
  let index = 0;
  const build = (from: number, to: number): Token[] => {
    const built: Token[] = [];
    for (let at = from; at < to;) {
      const pair = pairs.get(at);
      if (pair) {
        opening += 1;
        const inner = build(at + pair.size, pair.end - pair.size);
        built.push({ type: pair.size === 1 ? 'em' : 'strong', raw: source.slice(at, pair.end), text: source.slice(at + pair.size, pair.end - pair.size), tokens: inner });
        at = pair.end;
        continue;
      }
      while (starts[index] + tokens[index].raw.length <= at) index += 1;
      const token = tokens[index];
      const end = starts[index] + token.raw.length;
      if (token.type !== 'text') {
        built.push(token);
        at = end;
        continue;
      }
      // Text up to the next delimiter that opens or closes a pair, written as the parser writes text.
      const stop = Math.min(end, to, opening < openings.length ? openings[opening] : end);
      if (at === starts[index] && stop === end) built.push(token);
      else {
        const raw = source.slice(at, stop);
        built.push({ type: 'text', raw, text: token.escaped ? raw : decodeNumeric(raw), escaped: token.escaped });
      }
      at = stop;
    }
    return built;
  };
  return build(0, source.length);
}

/** The lexer, with emphasis paired after each inline source is read: see emphasize. */
class EmphasisLexer extends Lexer {
  /** The edge of the next inline source: a bracket while a link's text is read. */
  edge = ' ';

  override inlineTokens(src: string, tokens: Token[] = []): Token[] {
    const edge = this.edge;
    this.edge = ' ';
    for (const token of emphasize(src, super.inlineTokens(src, []), edge)) tokens.push(token);
    return tokens;
  }
}

/** The parser's tokenizer with a link's text read between brackets. */
class EmphasisTokenizer extends Tokenizer {
  #bracketed<T>(read: () => T): T {
    const { lexer } = this;
    if (lexer instanceof EmphasisLexer) lexer.edge = '[';
    try {
      return read();
    } finally {
      if (lexer instanceof EmphasisLexer) lexer.edge = ' ';
    }
  }

  override link(src: string) { return this.#bracketed(() => super.link(src)); }

  override reflink(src: string, links: Parameters<Tokenizer['reflink']>[1]) { return this.#bracketed(() => super.reflink(src, links)); }
}

// A table cell as the renderer reads it: only its inline tokens.
export type MarkdownCell = { tokens?: MarkdownToken[] };
// A token as the renderer reads it: the fields it reads, each optional because the renderer checks it before use.
// Every token the parser produces fits, as its own token union is closed shapes plus an open one; this type, not the
// parser's, is what the module declares, so its declaration names no dependency.
export type MarkdownToken = {
  type: string; raw?: string; text?: string; escaped?: boolean; href?: string; autolink?: boolean; lang?: string; depth?: number; ordered?: boolean; start?: number | ''; loose?: boolean;
  tokens?: MarkdownToken[]; items?: MarkdownToken[]; header?: MarkdownCell[]; rows?: MarkdownCell[][];
};

/** The tokens of `source`, read as the Markdown component reads them. */
export function lexMarkdown(source: string): MarkdownToken[] {
  const tokenizer = new EmphasisTokenizer();
  const lexer = new EmphasisLexer({ ...LEXER_OPTIONS, tokenizer });
  // The parser's own emphasis never opens. Its rule, set by the lexer, is replaced rather than its tokenizer method, as
  // a replaced method makes the parser mask every inline source for it, which nothing would read.
  tokenizer.rules = { ...tokenizer.rules, inline: { ...tokenizer.rules.inline, emStrongLDelim: NEVER } };
  return lexer.lex(source);
}
