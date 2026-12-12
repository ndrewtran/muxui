// The shapes in a regular expression that let a backtracking engine take more than linear time, read from its source.
// The work count in `linear-work.mjs` charges one search by the text it passes over, not by the steps the engine takes,
// so a pattern that backtracks costs nothing there; this reads each pattern instead. It knows the subset the converters
// use (classes, escapes, groups, lookarounds, anchors and quantifiers) and throws on anything else.

// The characters a class or escape is tried against to tell which it matches: ASCII and a few others the patterns name.
const PROBES = [...Array.from({ length: 128 }, (_, code) => String.fromCharCode(code)), '\u0085', ' ', 'é', ' ', ' ', '　', '﻿', '\u{1f600}'];

/** Parses `source` into a tree of sequences: chars (with the probes they match), groups, anchors and quantifiers. */
function parse(source, flags) {
  let at = 0;
  const probeFlags = flags.replace(/[gy]/g, '');
  const char = (text) => {
    const matcher = new RegExp(`^(?:${text})$`, probeFlags);
    return { type: 'char', text, set: new Set(PROBES.filter((probe) => matcher.test(probe))) };
  };
  const alternatives = () => {
    const alts = [sequence()];
    while (source[at] === '|') {
      at += 1;
      alts.push(sequence());
    }
    return alts;
  };
  const sequence = () => {
    const items = [];
    while (at < source.length && source[at] !== '|' && source[at] !== ')') {
      const start = at;
      items.push(quantified(atom(), start));
    }
    return items;
  };
  const atom = () => {
    const start = at;
    const next = source[at];
    if (next === '^' || next === '$') {
      at += 1;
      return { type: 'anchor', text: next };
    }
    if (next === '(') {
      at += 1;
      let lookaround = false;
      const prefix = /^\?(?:<?[=!]|:)/.exec(source.slice(at));
      if (prefix) {
        lookaround = prefix[0] !== '?:';
        at += prefix[0].length;
      } else if (source[at] === '?') throw new Error(`unknown group at ${start} in /${source}/`);
      const alts = alternatives();
      if (source[at] !== ')') throw new Error(`unclosed group at ${start} in /${source}/`);
      at += 1;
      return { type: 'group', alts, lookaround, opening: prefix?.[0] ?? '', text: source.slice(start, at) };
    }
    if (next === '[') {
      at += 1;
      if (source[at] === '^') at += 1;
      while (source[at] !== ']') {
        if (at >= source.length) throw new Error(`unclosed class in /${source}/`);
        at += source[at] === '\\' ? 2 : 1;
      }
      at += 1;
      return char(source.slice(start, at));
    }
    if (next === '\\') {
      const escape = /^\\(?:[pP]\{[^}]+\}|u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2}|[^bB1-9])/.exec(source.slice(at));
      if (!escape) throw new Error(`unknown escape at ${start} in /${source}/`);
      at += escape[0].length;
      return char(escape[0]);
    }
    if ('*+?{'.includes(next)) throw new Error(`nothing to repeat at ${start} in /${source}/`);
    at += next.codePointAt(0) > 0xffff ? 2 : 1;
    return char(next === '.' ? '.' : source.slice(start, at));
  };
  const quantified = (node, start) => {
    const match = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})\??/.exec(source.slice(at));
    if (!match) return node;
    at += match[0].length;
    if (node.type === 'anchor' || node.lookaround) throw new Error(`a quantified anchor or lookaround in /${source}/`);
    const [min, max] = match[1] === '*' ? [0, Infinity] : match[1] === '+' ? [1, Infinity] : match[1] === '?' ? [0, 1]
      : [Number(match[2]), match[3] ? (match[4] === '' ? Infinity : Number(match[4])) : Number(match[2])];
    return { type: 'quantifier', min, max, node, text: source.slice(start, at), suffix: match[0] };
  };
  const tree = alternatives();
  if (at !== source.length) throw new Error(`unexpected ) at ${at} in /${source}/`);
  return tree;
}

const union = (sets) => new Set(sets.flatMap((set) => [...set]));
const meets = (a, b) => [...a].some((probe) => b.has(probe));
/** Whether `node` can match without consuming a character anywhere but at the start: `^` cannot. */
function nullable(node) {
  if (node.type === 'anchor') return node.text === '$';
  if (node.type === 'char') return false;
  if (node.type === 'quantifier') return node.min === 0 || nullable(node.node);
  if (node.lookaround) return true;
  return node.alts.some((items) => items.every(nullable));
}
/** Every character `node` can match. */
function characters(node) {
  if (node.type === 'char') return node.set;
  if (node.type === 'quantifier') return characters(node.node);
  if (node.type === 'group' && !node.lookaround) return union(node.alts.flatMap((items) => items.map(characters)));
  return new Set();
}
/** The characters `items` can start with, from `from`, or end with, going back from `from`, in the other direction. */
function edge(items, from, step) {
  const sets = [];
  for (let index = from; index >= 0 && index < items.length; index += step) {
    const node = items[index];
    if (node.type === 'char') sets.push(node.set);
    else if (node.type === 'quantifier') sets.push(edge([node.node], 0, 1));
    else if (node.type === 'group' && !node.lookaround) sets.push(union(node.alts.map((alt) => edge(alt, step > 0 ? 0 : alt.length - 1, step))));
    if (!nullable(node)) break;
  }
  return union(sets);
}
const unbounded = (node) => node.type === 'quantifier' && node.max === Infinity;
/** `items` with each group of one alternative read as its items, so `(#+)` is the repeat it holds beside its neighbours. */
const flat = (items) => items.flatMap((node) => (node.type === 'group' && !node.lookaround && node.alts.length === 1 ? flat(node.alts[0]) : [node]));
/** Every item at every depth, each with the sequence it is in, read through groups of one alternative. */
function* walk(items) {
  const sequence = flat(items);
  for (let index = 0; index < sequence.length; index += 1) {
    yield { items: sequence, index, node: sequence[index] };
    const node = sequence[index].type === 'quantifier' ? sequence[index].node : sequence[index];
    if (node.type === 'group') for (const alt of node.alts) yield* walk(alt);
  }
}

/**
 * The shapes in `pattern` that can backtrack more than linearly, as sentences; empty when it has none.
 *  - nested: a repeat with no upper bound inside another, as in `(a+)+`, which can split a run every way;
 *  - neighbours: two such repeats that can match the same character, in a row or with only what the first can match
 *    between them, as in `a*a*` or `[^@]*:[^]*@`, which can split a run between them every way;
 *  - alternatives: such a repeat of alternatives that can start with the same character, as in `(?:a|ab)*`, which can
 *    read a run as either;
 *  - unanchored: a pattern that is neither sticky nor anchored at its start, with such a repeat that something must
 *    follow (`$` included) and that the character before it can continue, as in `a*b`: each start along a run scans
 *    the rest of it.
 */
export function backtrackingShapes(pattern) {
  const tree = parse(pattern.source, pattern.flags);
  const shapes = [];
  for (const { items, index, node } of walk(tree.length === 1 ? tree[0] : [{ type: 'group', alts: tree, lookaround: false }])) {
    if (!unbounded(node)) continue;
    const inside = node.node.type === 'group' ? [...walk(node.node.alts.flat())].some(({ node: inner }) => unbounded(inner)) : false;
    if (inside) shapes.push(`nested: an unbounded repeat inside ${node.text}`);
    const alts = node.node.type === 'group' ? node.node.alts : [];
    if (alts.some((alt, first) => alts.some((other, second) => second > first && meets(edge(alt, 0, 1), edge(other, 0, 1))))) shapes.push(`alternatives: ${node.text} can start a repeat more than one way`);
    // What comes between may be skipped where it can match nothing, or only what the first repeat could have matched.
    let next = index + 1;
    while (next < items.length && !unbounded(items[next]) && (nullable(items[next]) || [...characters(items[next])].every((probe) => characters(node).has(probe)))) next += 1;
    if (next < items.length && unbounded(items[next]) && meets(characters(node), edge(items, next, 1))) shapes.push(`neighbours: ${node.text} and ${items[next].text} share characters`);
  }
  const anchored = pattern.sticky || tree.every((alt) => alt[0]?.type === 'anchor' && alt[0].text === '^');
  if (!anchored) {
    for (const alt of tree) {
      const items = flat(alt);
      items.forEach((node, index) => {
        // Only optional items after it cannot fail; `$` and a lookaround can.
        if (!unbounded(node) || items.slice(index + 1).every((after) => after.type === 'quantifier' && after.min === 0)) return;
        const before = index > 0 && !nullable(items[index - 1]) ? edge(items, index - 1, -1) : null;
        if (before === null || meets(before, characters(node))) shapes.push(`unanchored: ${node.text} can start anywhere along its run and fail after it`);
      });
    }
  }
  return shapes;
}

/**
 * A sticky pattern that matches, from where `pattern` starts, exactly the text a match of `pattern` could begin with: each
 * character may instead be the end of the text. A negative lookahead is left out and `$` matches at the end, so this can
 * take a little more than `pattern` could; a lookbehind is kept as written, as it reads only text before.
 */
export function prefixPattern(pattern) {
  const sequence = (items) => items.map(render).join('');
  const render = (node) => {
    if (node.type === 'anchor') return node.text;
    if (node.type === 'char') return `(?:${node.text}|$)`;
    if (node.type === 'quantifier') return `(?:${render(node.node)})${node.suffix}`;
    if (node.opening === '?!') return '';
    if (node.opening.startsWith('?<')) return node.text;
    return `(${node.opening === '?=' ? '?=' : '?:'}${node.alts.map(sequence).join('|')})`;
  };
  const tree = parse(pattern.source, pattern.flags);
  return new RegExp(`(?:${tree.map(sequence).join('|')})$`, `${pattern.flags.replace(/[gy]/g, '')}y`);
}
