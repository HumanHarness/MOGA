// A TSX composition read for the agent benches' checks (scripts/agent-compose-ab.ts, agent-edit-ab.ts): each element
// with its time on the composition's clock, its tag and its attributes as values. Times come from the file the way
// the engine places them: an element's `start` is from its parent's start, its `duration` ends it, and without one it
// lasts as long as its parent; a group with no time of its own spans what it holds; the composition's length is what the engine's compiler says (ops/tsx-compile.ts).
// What only an expression decides (`time`, `when`) is not worked out: the checks read what the agent wrote.
import fs from 'node:fs';
import path from 'node:path';
import type { TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { valueOf, type Stop } from '../core/tsx-values.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

/** An attribute's value: a number, a switch, a text, keyframes (Stop[]), a list or object written as a literal, or
 * the source text of anything else. */
export type Plain = number | boolean | string | Stop[] | unknown[] | Record<string, unknown>;
export type Placed = {
  id: string;
  /** a built-in element's tag (Video, Text, Group, …), or the file name an imported component comes from (title-card) */
  tag: string;
  /** whether the tag is an imported component */
  component: boolean;
  attrs: Record<string, Plain>;
  /** seconds on the composition's clock */
  start: number;
  end: number;
  /** where its keyframes count from: its own start, or for a group with no time its parent's */
  clock: number;
  /** the nearest enclosing Group the agent named (not a converter's `x@time` or `x@sound` wrapper) */
  parent?: string;
  el: TsxEl;
};
export type Read = {
  tree: TsxTree;
  /** the project's files it places, by path */
  files: Record<string, TsxTree>;
  all: Placed[];
  length: number;
  fps: number;
};

/** A literal written in TSX (`["a", 'b']`, `{a: 1}`) as a value, or undefined when it is not one. */
function literal(src: string): unknown {
  const inner = src.replace(/^\{\s*/, '').replace(/\s*\}$/, '');
  if (!/^[[{]/.test(inner)) return undefined;
  const json = inner
    .replace(/'((?:[^'\\]|\\.)*)'/g, (_, s: string) => JSON.stringify(s.replace(/\\'/g, "'")))
    .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')
    .replace(/,\s*([\]}])/g, '$1');
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
export function plain(src: string): Plain {
  const v = valueOf(src, 30);
  switch (v.kind) {
    case 'number':
      return v.n;
    case 'switch':
      return v.on;
    case 'color':
      return v.color;
    case 'text':
      return v.text;
    case 'keys':
      return v.stops;
    default:
      return (literal(src) as Plain | undefined) ?? src;
  }
}
export const isKeys = (v: Plain | undefined): v is Stop[] =>
  Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'object' && s !== null && 'at' in s && 'value' in s);
/** A number attribute's value, or its keyframes' lowest or highest value. */
export function num(v: Plain | undefined, pick: 'min' | 'max' = 'max'): number | undefined {
  if (typeof v === 'number') return v;
  if (isKeys(v)) {
    const ns = v.map((s) => Number(s.value)).filter(Number.isFinite);
    return ns.length ? Math[pick](...ns) : undefined;
  }
  return undefined;
}

/** The file name a component is imported from, by the name the file uses for it. */
function imports(tree: TsxTree): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of tree.tops) {
    const m = /^import\s+(\w+)\s+from\s+["']([^"']+)["']/.exec(t.src.trim());
    if (!m) continue;
    const parts = m[2]!.replace(/\.tsx$/, '').split('/');
    const base = parts.at(-1) === 'index' ? parts.at(-2)! : parts.at(-1)!;
    out.set(m[1]!, base);
  }
  return out;
}

/** compositions/<name>.tsx in this project, every element placed on its clock. */
export async function readComposition(dir: string, name: string): Promise<Read> {
  const rel = path.join('compositions', `${name}.tsx`);
  // (what each component takes is told from its file, in `files`)
  const { definitions: _d, importErrors: _i, ...tree } = readTsx(dir, rel).tree;
  const compiled = await compileTsx(dir, rel);
  const root = tree.root[0];
  if (!root) throw new Error(`${rel} has no composition`);
  const fps = num(plain(root.attrs.fps ?? '{30}')) ?? 30;
  const length = compiled.composition?.duration ?? num(plain(root.attrs.duration ?? '{0}')) ?? 0;
  if (!compiled.composition) throw new Error(`${rel} does not compile: ${compiled.diagnostics.map((d) => d.message).join('; ')}`);
  const all: Placed[] = [];
  const files: Record<string, TsxTree> = {};
  const walk = (els: TsxEl[], from: number, until: number, parent?: string, at = rel, by = tree, names = imports(tree)) => {
    for (const el of els) {
      // a number written as a string ("200", "40px") reads as that number, as the engine reads it (lint number-as-string)
      const asRead = (k: string, v: Plain) => (typeof v === 'string' && k !== 'text' && /^-?\d+(\.\d+)?(px)?$/.test(v.trim()) ? parseFloat(v) : v);
      const attrs = Object.fromEntries(Object.entries(el.attrs).map(([k, v]) => [k, asRead(k, plain(v))]));
      const start = from + (typeof attrs.start === 'number' ? attrs.start : 0);
      const end = typeof attrs.duration === 'number' ? Math.min(start + attrs.duration, until) : until;
      const component = names.has(el.tag);
      all.push({
        id: el.id,
        tag: names.get(el.tag) ?? el.tag,
        component,
        attrs,
        start: +start.toFixed(4),
        end: +end.toFixed(4),
        clock: +start.toFixed(4),
        parent,
        el,
      });
      const inside = el.tag === 'Group' && !el.id.includes('@') ? el.id : parent;
      walk(el.children, start, end, inside, at, by, names);
      // a component of the project's own is part of the film: its elements are on the clock of what places it
      const spec = component && new RegExp(`^import\\s+${el.tag}\\s+from\\s+["'](\\.[^"']+)["']`, 'm').exec(by.tops.map((t) => t.src.trim()).join('\n'))?.[1];
      if (!spec) continue;
      const file = path.join(path.dirname(at), spec);
      if (!/^(components|compositions)\b/.test(file)) continue;
      const own = (files[file.split(path.sep).join('/')] ??= parseTsx(fs.readFileSync(path.join(dir, file), 'utf8')));
      walk(own.root[0]?.children ?? [], start, end, inside, file, own, imports(own));
    }
  };
  walk(root.children, 0, length);
  // a group is a folder with no time of its own (format 2.0, #1846): its bar spans what it holds that has a time
  const at = new Map(all.map((p) => [p.el, p]));
  const timed = (p: Placed) => p.attrs.start !== undefined || p.attrs.duration !== undefined;
  const span = (el: TsxEl): [number, number] | null => {
    let out: [number, number] | null = null;
    for (const c of el.children) {
      const p = at.get(c)!;
      const s = timed(p) ? ([p.start, p.end] as [number, number]) : span(c);
      if (s) out = out ? [Math.min(out[0], s[0]), Math.max(out[1], s[1])] : s;
    }
    return out;
  };
  for (const p of all)
    if (p.tag === 'Group' && !timed(p)) {
      const s = span(p.el);
      if (s) [p.start, p.end] = [+s[0].toFixed(4), +s[1].toFixed(4)];
    }
  return { tree, files, all, length, fps };
}
