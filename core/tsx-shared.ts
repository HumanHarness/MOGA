// A file's shared values: a top-level `const` of a written value (keys, a `{ keys, loop }` object, a colour, a number)
// that attributes name (`opacity={fade}`), as the engine reads it (engine/format/src/format.rs `shared_values`,
// docs/decisions/tsx-expressions.md). Every element naming one shares one definition, so what edits a value edits the
// const, and what carries an element out of its file (a split's second part keeps the name, a packed or pasted layer
// does not) writes the value out first. Pure.
import { canonValue, type TsxEl, type TsxTop, type TsxTree } from './tsx-tree.ts';

/** What the engine takes as a written value (an array, an object, a number, a signed value or a string): an
 * attribute's new value goes into the const only when it is one. */
const WRITTEN = /^(\[|\{|-|\.?\d|"|')/;

/** The file's shared values by name, as the engine reads them (the reader marks each `const` it takes, `TsxTop.shared`):
 * the statement each is written in, its value's canonical source, or why an attribute naming it is refused. Nothing is
 * read from the statement's text here, so the editor and the engine cannot disagree on a form. */
export function sharedValues(tree: Pick<TsxTree, 'tops'>): Map<string, { top: TsxTop; value: string } | { top: TsxTop; why: string }> {
  const out = new Map<string, { top: TsxTop; value: string } | { top: TsxTop; why: string }>();
  for (const top of tree.tops) {
    const s = top.shared;
    if (s?.value !== undefined && s.at) out.set(s.name, { top, value: s.value });
    else if (s?.why !== undefined) out.set(s.name, { top, why: s.why });
  }
  return out;
}

/** The name an attribute's source gives, when it is only a name (`{fade}`). */
export const nameIn = (src: string | undefined): string | undefined =>
  src === undefined ? undefined : /^\{\s*([\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*)\s*\}$/u.exec(src)?.[1];

/** The shared value an attribute names, if it names one. */
export function sharedOf(
  tree: Pick<TsxTree, 'tops'>,
  src: string | undefined,
): { name: string; top: TsxTop; value: string } | { name: string; top: TsxTop; why: string } | undefined {
  const name = nameIn(src);
  const v = name === undefined ? undefined : sharedValues(tree).get(name);
  return v && name !== undefined ? { name, ...v } : undefined;
}

/** An attribute's source with a shared value read where it is written (`{fade}` → `{[{ at: 0, value: 0 }, …]}`). */
export function resolvedSource(tree: Pick<TsxTree, 'tops'>, src: string | undefined): string | undefined {
  const s = sharedOf(tree, src);
  return s && 'value' in s ? `{${s.value}}` : src;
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
      if (v && 'value' in v) attrs = { ...attrs, [k]: `{${v.value}}` };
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
    const s = t.shared;
    if (s?.name !== name || !s.at) return t;
    const [start, end] = s.at;
    return {
      ...t,
      src: t.src.slice(0, start) + value + t.src.slice(end),
      shared: { ...s, at: [start, start + value.length] as [number, number], value: canonValue(value) },
    };
  });
  return { ...tree, tops };
}

/** A value an attribute is set to, as the const holding it would write it: the expression of `{…}` or the string of
 * `"…"`, when it is a written value (not a function or a name). */
export function writtenValue(src: string): string | undefined {
  const inner = /^\{([\s\S]*)\}$/.exec(src)?.[1]?.trim() ?? (/^".*"$/.test(src) ? src : undefined);
  return inner !== undefined && WRITTEN.test(inner) && !/=>/.test(inner.slice(0, 40).replace(/"[^"]*"/g, '')) ? inner : undefined;
}
