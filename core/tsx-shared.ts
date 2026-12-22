// A file's shared values: a top-level `const` of a written value (keys, a `{ keys, loop }` object, a colour, a number)
// that attributes name (`opacity={fade}`), as the engine reads it (engine/format/src/format.rs `shared_values`,
// docs/decisions/tsx-expressions.md). Every element naming one shares one definition, so what edits a value edits the
// const, and what carries an element out of its file (a split's second part keeps the name, a packed or pasted layer
// does not) writes the value out first. Pure.
import type { TsxEl, TsxTop, TsxTree } from './tsx-tree.ts';

/** `const name = ` opening a statement: one plain name, no type, not exported. */
const HEAD = /^const\s+([A-Za-z_$][\w$]*)\s*=\s*/;
/** What the engine takes as a written value: an array, an object, a number, a signed value or a string
 * (engine/format/src/format.rs `shared_values`). */
const WRITTEN = /^(\[|\{|-|\.?\d|"|')/;

/** Where the value of `const name = value` ends in `src`, from `at`: the first `,` or `;` outside brackets, strings and
 * comments, or the end. Which of the two ended it says whether another name is declared after it. */
function valueEnd(src: string, at: number): { end: number; more: boolean } {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    const c = src[i]!;
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      if (depth === 0) return { end: i, more: false };
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2);
      if (i < 0) break;
      i++;
    } else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (depth === 0 && (c === ',' || c === ';')) return { end: i, more: c === ',' };
  }
  return { end: src.length, more: false };
}

/** A statement's shared value, when it is one: `const name = value;` declaring that name alone. Several names in one
 * `const`, or a type on the name, are not shared values: the engine refuses an attribute that names them, with why. */
function declared(src: string): { name: string; start: number; end: number } | undefined {
  const m = HEAD.exec(src);
  if (!m) return undefined;
  const start = m[0].length;
  const { end, more } = valueEnd(src, start);
  const value = src.slice(start, end).trim();
  if (more || !WRITTEN.test(value)) return undefined;
  return { name: m[1]!, start, end: start + src.slice(start, end).trimEnd().length };
}

/** The file's shared values by name: the statement each is written in, and its value's source. */
export function sharedValues(tree: Pick<TsxTree, 'tops'>): Map<string, { top: TsxTop; value: string }> {
  const out = new Map<string, { top: TsxTop; value: string }>();
  for (const top of tree.tops) {
    const d = declared(top.src);
    if (d) out.set(d.name, { top, value: top.src.slice(d.start, d.end) });
  }
  return out;
}

/** The name an attribute's source gives, when it is only a name (`{fade}`). */
export const nameIn = (src: string | undefined): string | undefined => (src === undefined ? undefined : /^\{\s*([A-Za-z_$][\w$]*)\s*\}$/.exec(src)?.[1]);

/** The shared value an attribute names, if it names one. */
export function sharedOf(tree: Pick<TsxTree, 'tops'>, src: string | undefined): { name: string; top: TsxTop; value: string } | undefined {
  const name = nameIn(src);
  const v = name === undefined ? undefined : sharedValues(tree).get(name);
  return v && name !== undefined ? { name, ...v } : undefined;
}

/** An attribute's source with a shared value read where it is written (`{fade}` → `{[{ at: 0, value: 0 }, …]}`). */
export function resolvedSource(tree: Pick<TsxTree, 'tops'>, src: string | undefined): string | undefined {
  const s = sharedOf(tree, src);
  return s ? `{${s.value}}` : src;
}

/** The element and everything in it with each shared value it names written out in place: for a copy that leaves the
 * file, or a part that must own its keys. */
export function inlineShared(tree: Pick<TsxTree, 'tops'>, el: TsxEl): TsxEl {
  const shared = sharedValues(tree);
  if (!shared.size) return el;
  const walk = (e: TsxEl): TsxEl => {
    let attrs = e.attrs;
    for (const [k, src] of Object.entries(e.attrs)) {
      const name = nameIn(src);
      const v = name === undefined ? undefined : shared.get(name);
      if (v) attrs = { ...attrs, [k]: `{${v.value}}` };
    }
    const children = e.children.map(walk);
    return attrs === e.attrs && children.every((c, i) => c === e.children[i]) ? e : { ...e, attrs, children };
  };
  return walk(el);
}

/** The tree with the shared value `name` written as `value` (a source without braces), in its own statement: only
 * the value's characters change, the rest of the statement (a comment after it) stays. */
export function withShared(tree: TsxTree, name: string, value: string): TsxTree {
  const tops = tree.tops.map((t) => {
    const d = declared(t.src);
    return d?.name === name ? { ...t, src: t.src.slice(0, d.start) + value + t.src.slice(d.end) } : t;
  });
  return { ...tree, tops };
}

/** A value an attribute is set to, as the const holding it would write it: the expression of `{…}` or the string of
 * `"…"`, when it is a written value (not a function or a name). */
export function writtenValue(src: string): string | undefined {
  const inner = /^\{([\s\S]*)\}$/.exec(src)?.[1]?.trim() ?? (/^".*"$/.test(src) ? src : undefined);
  return inner !== undefined && WRITTEN.test(inner) && !/=>/.test(inner.slice(0, 40).replace(/"[^"]*"/g, '')) ? inner : undefined;
}
