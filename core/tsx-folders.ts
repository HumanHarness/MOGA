// The TSX format's step that leaves `<Group>` a timeline folder (docs/decisions/tsx-expressions.md#layers-and-nodes,
// issue #1847): its id and the row switches, nothing else. What a group did goes where it belongs, the picture kept:
//
// - shapes and text placed, faded, clipped or masked together are one `<Layer>` with what the group had;
// - anything else held by such a group (a picture, a composition, another placed group, layers with times of their own)
//   goes into a component file beside this one, and an instance of it takes the group's place, with what the group
//   had. The file asks for the parameters its elements read, and the instance gives them on;
// - a group that only masks two layers is a folder of the two, the second with the first as its `matte`;
// - a group inside a path operation is a `<Union>`, which places the shapes it joins.
//
// test/tsx-folders-frames.test.ts draws each case and every library file before and after. What cannot be carried over
// is named in `notes` and kept as written. Pure.

import { freeId, importedTags, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { reads } from './tsx-dependencies.ts';
import { refsOf } from './node-edits.ts';
import { earlier } from './tsx-retime.ts';
import { valueOf } from './tsx-values.ts';

/** A row's switches. */
const SWITCHES = ['off', 'solo', 'muted', 'locked', 'label'];
/** What a folder may say: which it is, its row's switches and its name (tsx-format.md#ids). */
const FOLDER = new Set([...SWITCHES, 'displayName']);
/** What a `<Layer>` cannot hold (engine/format/src/format.rs `layer_refuses`). */
const LAYERS = new Set(['Layer', 'Video', 'Image', 'Html', 'Audio', 'Camera', 'Null', 'Composition', 'Track', 'Note', 'Section', 'Marker']);
/** What works on the picture under it, and is no node a layer draws. */
const EFFECTS = new Set(['Grade', 'Blur', 'Glow', 'Displace', 'Shadow', 'Shader']);
const PATH_OPS = new Set(['Union', 'Subtract', 'Intersect', 'Xor']);

/** A file written for what a group held: its path from the file it was in, in a folder named as that file is (no
 * `.tsx`), its tree, which imports as that file does, and the tag that draws it. */
export type Made = { name: string; tag: string; tree: TsxTree };

/** What a group says beyond a folder's. */
export const beyondFolder = (el: TsxEl) => (el.tag === 'Group' ? Object.keys(el.attrs).filter((k) => !FOLDER.has(k)) : []);

const under = (els: TsxEl[]): TsxEl[] => els.flatMap((e) => [e, ...under(e.children)]);
const names = (e: TsxEl) => Object.values(e.attrs).flatMap((src) => [...reads(src).map((r) => r.id), ...(refsOf(src) ?? [])]);
const says = (src: string, name: string) => new RegExp(`(?<![\\w$.])${name}(?![\\w$])`).test(src);
const pascal = (name: string) => name.replace(/(^|[^A-Za-z0-9])([a-z0-9])/g, (_, _s, c: string) => c.toUpperCase()).replace(/^(?=[^A-Z])/, 'C');

/** What tells elements of one id apart while they are moved: after it, a number, 0 on one that was not there. */
const MARK = '\uE000';
const plain = (src: string) => src.replace(/\uE000\d+/g, '');
/** An id for an element that was not there, none of those beside it. */
const newId = (id: string, beside: Iterable<string>) => `${freeId(id, new Set([...beside].map(plain)))}${MARK}0`;

/** The name a `const` line gives. */
const letName = (src: string) => /^const\s+([\w$]+)/.exec(src.trim())?.[1];

type Ctx = {
  home: string;
  tree: TsxTree;
  /** names taken in the folder of files written for this one */
  taken: Set<string>;
  tags: Set<string>;
  /** the files written so far, by the tag that draws each */
  imports: Map<string, TsxTree['tops'][number]>;
  made: Made[];
  notes: string[];
  /** what an element's size is read by once it is in a file of its own, in the order they went: `note`, `stage/note` */
  renamed: [from: string, to: string][];
  /** what each element of the file as it was reads, read once: a film may hold a thousand groups */
  reads: { by: string; id: string; call: string }[];
  /** the lists and repeats an element is in */
  lists: Map<string, string[]>;
};

/** Vector nodes only, each read on the group's own clock: what one `<Layer>` holds. */
const isLayer = (ctx: Ctx, els: TsxEl[]) => {
  const imported = importedTags(ctx.tree);
  return under(els).every(
    (e) =>
      !LAYERS.has(e.tag) &&
      !EFFECTS.has(e.tag) &&
      !imported.has(e.tag) &&
      !ctx.tags.has(e.tag) &&
      !beyondFolder(e).length &&
      ![...SWITCHES, 'matte'].some((k) => e.attrs[k] !== undefined) &&
      e.attrs.start === undefined &&
      e.attrs.duration === undefined,
  );
};

/** Folders fold rows, and a layer's nodes are no rows: what they held is in their place. */
const unfolded = (els: TsxEl[]): TsxEl[] =>
  els.flatMap((e) => (e.tag === 'Group' && !Object.keys(e.attrs).length ? unfolded(e.children) : [{ ...e, children: unfolded(e.children) }]));

/** A layer's nodes with what draws them: every one that no other takes, in their order (nothing in a layer is drawn
 * unless its `<Draw>` lists it). */
function drawn(nodes: TsxEl[]): TsxEl[] {
  const ids = new Set(under(nodes).map((e) => e.id));
  const takenIn = new Set(under(nodes).flatMap((e) => ['in', 'of'].flatMap((k) => refsOf(e.attrs[k] ?? '') ?? [])));
  const draw = newId('draw', ids);
  const listed = nodes.filter((e) => !takenIn.has(e.id)).map((e) => `ref("${e.id}")`);
  return [
    ...nodes,
    { id: draw, tag: 'Draw', attrs: { in: `{[${listed.join(', ')}]}` }, children: [] },
    { id: newId('out', ids), tag: 'Output', attrs: { in: `{ref("${draw}")}` }, children: [] },
  ];
}

/** What a list's `.map` writes, which has no id a `<Draw>` could list. */
const mapped = (e: TsxEl) => e.id.startsWith('{');

/** Whether each id written on these is on one of them only: two folders may each have held a `plate`. */
const unique = (els: TsxEl[]) => {
  const ids = under(els).map((e) => plain(e.id));
  return new Set(ids).size === ids.length;
};

/** A value's code with each name of `to` written as it says. What is in quotes is no name, but in a template string. */
const renamed = (src: string, to: Map<string, string>) =>
  src.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\.\s*[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*/g, (w) => to.get(w) ?? w);

/** A measure of an element: `size('title').w`. */
const SIZE = /(?<![\w$.])size\((['"])([^'"]+)\1\)\.([wh])(?![\w$])/g;

/** Elements measured where they are now: `size('note')` in what stays is `size('stage/note')` once `note` went into
 * the file `stage` shows. */
const measured = (ctx: Ctx, src: string) =>
  src.replace(/(?<![\w$.])(size|spanOf)\((['"])([^'"]+)\2/g, (_, call: string, q: string, of: string) => {
    for (const [from, to] of ctx.renamed) if (of === from) of = to;
    return `${call}(${q}${of}${q}`;
  });
const remeasured = (ctx: Ctx, e: TsxEl): TsxEl => ({
  ...e,
  attrs: Object.fromEntries(Object.entries(e.attrs).map(([k, v]) => [k, v.startsWith('{') ? measured(ctx, v) : v])),
  children: e.children.map((c) => remeasured(ctx, c)),
});

/** The consts `src` reads, in their order, each with the comment lines above it. */
function letsRead(lets: string[] = [], src: string): string[] {
  const out: string[] = [];
  let wanted = false;
  for (const line of [...lets].reverse()) {
    const name = letName(line);
    if (name) wanted = says(src, name);
    if (!wanted) continue;
    out.unshift(line);
    if (name) src += '\n' + line;
  }
  return out;
}

/** Every value written on these elements, with the consts they read. */
const codeOf = (ctx: Ctx, els: TsxEl[]) => {
  const src = els.flatMap((e) => Object.values(e.attrs)).join('\n');
  return { src, lets: letsRead(ctx.tree.lets, src) };
};
/** What is read by these elements, and whether only its size is. */
const readBy = (ctx: Ctx, els: TsxEl[]) => [
  ...els.flatMap((e) => Object.values(e.attrs).flatMap((v) => refsOf(v) ?? [])).map((id) => ({ id, call: 'ref' })),
  ...els.flatMap((e) => Object.values(e.attrs).flatMap(reads)),
  ...codeOf(ctx, els).lets.flatMap((l) => reads(`{${l}}`)),
];
/** The element of this file an id names: `stage` for `stage/note`. */
const first = (id: string) => id.split('/')[0]!;

/** What is around what is moved: the ids of what it is in, and the names a list or a repeat gives inside it. */
type Around = { up: Set<string>; item: { name: string; as: string; src: string; drawn?: true }[] };

/** What an element says that its measures do not come from: where it is, how it moves and how it looks. */
const NOT_MEASURED =
  /^(x|y|z|position|rotate|rotateX|rotateY|scale|scaleX|scaleY|opacity|blur|blend|color|parent|matte|matteMode|motionBlur|split|stagger.*|unit.*|off|solo|muted|locked|label)$/;

/** An unseen copy of the text or shape `id`, to measure in a file that does not hold it, with the list that writes it
 * once for each item; null when a copy would not be laid out as it is (it holds others, or its measures move). */
function unseen(ctx: Ctx, id: string): TsxEl | null {
  const find = (els: TsxEl[], list: TsxEl[]): { el: TsxEl; list: TsxEl[] } | undefined => {
    for (const el of els) {
      if (el.id === id) return { el, list };
      const got = find(el.children, ['{map}', 'Repeat'].includes(el.tag) ? [...list, el] : list);
      if (got) return got;
    }
    return undefined;
  };
  const got = find(ctx.tree.root, []);
  if (!got || got.el.children.length || got.list.length > 1 || got.list[0]?.tag === 'Repeat') return null;
  const attrs = Object.fromEntries(Object.entries(got.el.attrs).filter(([k]) => !NOT_MEASURED.test(k)));
  const moves = Object.entries(attrs).some(
    ([k, v]) => k === 'start' || k === 'duration' || says(v.replace(/"[^"]*"|'[^']*'/g, ''), 't') || /^\{\[\s*\{/.test(v),
  );
  if (moves || Object.values(attrs).some((v) => reads(v).length)) return null;
  const copy: TsxEl = { id: `${plain(id)}${MARK}0`, tag: got.el.tag, attrs: { ...attrs, opacity: '{0}' }, children: [] };
  const [list] = got.list;
  return list ? { id: `${plain(list.id)}${MARK}0`, tag: list.tag, attrs: list.attrs, children: [copy] } : copy;
}

/** `els` in a component file of their own; the tag that draws it and the parameters it is given, or why they cannot go. */
function apart(ctx: Ctx, id: string, els: TsxEl[], own: Set<string>, around: Around): { tag: string; attrs: Record<string, string> } | { why: string } {
  els = els.map((e) => remeasured(ctx, e));
  let inside = under(els);
  const here = new Set(inside.map((e) => e.id));
  const mappedIn = (all: TsxEl[]) => new Set(all.flatMap((e) => (e.tag === '{map}' || e.tag === 'Repeat' ? under(e.children).map((c) => c.id) : [])));
  const many = mappedIn(inside);
  const outer: [string, string][] = [];
  for (const read of ctx.reads) {
    if (own.has(read.by)) continue;
    const now = ctx.renamed.reduce((of, [from, to]) => (of === from ? to : of), read.id);
    if (!here.has(first(now))) continue;
    if (!['size', 'spanOf'].includes(read.call) || many.has(first(now))) return { why: `\`${read.id}\` in it is read from outside it` };
    if (!outer.some(([from]) => from === now)) outer.push([now, `${id}/${now}`]);
  }
  // measured in it and not one number to give it (a run of a text, a list's items): it measures a copy of its own
  const listed = { has: (of: string) => !own.has(of) && !!ctx.lists.get(of)?.some((l) => !around.up.has(l)) };
  for (const read of readBy(ctx, inside)) {
    const of = first(read.id);
    if (here.has(of) || !(read.call === 'spanOf' || (read.call === 'size' && listed.has(of)))) continue;
    const copy = unseen(ctx, of);
    if (!copy) continue;
    els = [copy, ...els];
    inside = under(els);
    here.add(of);
  }
  const params = ctx.tree.tops.find((t) => t.id === 'export:params');
  const declared = params ? paramLines(params.src) : [];
  const taken = new Set(declared.map((p) => p.name));
  const attrs: Record<string, string> = {};
  const given: string[] = [];
  // a measure of what stays outside is given in
  const inward = (src: string) =>
    src.replace(SIZE, (whole, _q, of: string, side: string) => {
      // one of a list's is another at each place of it, so it is no one number
      if (here.has(first(of)) || listed.has(first(of))) return whole;
      const name = `${of.replace(/[^\w$]+(\w?)/g, (_m, c: string) => c.toUpperCase())}${side.toUpperCase()}`;
      if (!attrs[name]) {
        attrs[name] = `{(t) => size('${of}').${side}}`;
        given.push(`${name}: { type: 'number', default: 0 }`);
      }
      return name;
    });
  const code = codeOf(ctx, inside);
  const items = around.item.filter((v) => says([code.src, ...code.lets].join('\n'), v.name) && !taken.has(v.name));
  const to = new Map(items.map((v) => [v.name, v.as]));
  const value = (src: string) => inward(to.size ? renamed(src, to) : src);
  const within = (e: TsxEl): TsxEl => ({
    ...e,
    attrs: Object.fromEntries(Object.entries(e.attrs).map(([k, v]) => [k, v.startsWith('{') ? value(v) : v])),
    children: e.children.map(within),
  });
  const held = els.map(within);
  const lets = code.lets.map((l) => value(measured(ctx, l)));
  const away = [...under(held).flatMap(names), ...lets.flatMap((l) => reads(`{${l}}`).map((r) => r.id))].find((n) => !here.has(first(n)));
  if (away) return { why: `what it holds is tied to \`${away}\`, outside it` };
  ctx.renamed.push(...outer);
  const all = [code.src, ...code.lets].join('\n');
  for (const v of items) {
    attrs[v.as] = v.drawn ? `{(t) => ${v.name}}` : `{${v.name}}`;
    given.push(`${v.as}: ${v.src}`);
  }
  for (const p of declared)
    if (says(all, p.name)) {
      attrs[p.name] = `{${p.name}}`;
      given.push(p.src);
    }
  const part = freeId(
    plain(id)
      .replace(/@time$/, '')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-'),
    ctx.taken,
  );
  ctx.taken.add(part);
  const name = `${ctx.home}/${part}`;
  const tag = freeId(pascal(`${ctx.home}-${part}`), ctx.tags).replaceAll('-', '');
  ctx.tags.add(tag);
  const used = new Set(inside.map((e) => e.tag));
  const imports = [
    ...ctx.tree.tops.filter((t) => t.id.startsWith('import:') && used.has(/^import\s+(\w+)/.exec(t.src)?.[1] ?? '')),
    ...[...used].flatMap((t) => ctx.imports.get(t) ?? []),
  ];
  ctx.made.push({
    name,
    tag,
    tree: {
      $tsx: 1,
      tops: [...imports, ...(given.length ? [{ id: 'export:params', src: `export const params = {${given.join(', ')}};` }] : [])],
      form: 'fn',
      ...(lets.length ? { lets } : {}),
      root:
        held.length === 1 && held[0]!.tag === 'Group' && !beyondFolder(held[0]!).length
          ? held
          : [{ id: newId('root', here), tag: 'Group', attrs: {}, children: held }],
    },
  });
  const from = `./${name}.tsx`;
  ctx.imports.set(tag, { id: `import:${from}`, src: `import ${tag} from "${from}";` });
  return { tag, attrs };
}

/** Each parameter `export const params = { … }` declares, as written. */
export function paramLines(src: string): { name: string; src: string }[] {
  const from = src.indexOf('{') + 1;
  const out: { name: string; src: string }[] = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < src.length; i++) {
    const c = src[i]!;
    if (src.startsWith('//', i)) i = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
    else if (src.startsWith('/*', i)) i = src.indexOf('*/', i) + 1;
    else if (c === '"' || c === "'" || c === '`') {
      for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
    } else if ('{[('.includes(c)) depth++;
    else if ((c === ',' || c === '}') && depth === 0) {
      const one = src.slice(start, i).trim();
      const name = /^(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']?([\w$]+)["']?\s*:/.exec(one)?.[1];
      if (name) out.push({ name, src: one });
      if (c === '}') break;
      start = i + 1;
    } else if ('}])'.includes(c)) depth--;
  }
  return out;
}

/** The names a list (`{labels.map((label, i) => …)}`) or a repeat gives what it holds, and what they are given on as; which
 * copy of a repeat it is is known only as it is drawn. */
const itemsOf = (el: TsxEl): Around['item'] => {
  const count = { as: 'index', src: "{ type: 'number', default: 0 }" };
  if (el.tag === 'Repeat') return [{ name: 'i', ...count, drawn: true }];
  if (el.tag !== '{map}') return [];
  const [item, i] = (el.attrs.params ?? '').split(',').map((s) => s.trim());
  return [...(item ? [{ name: item, as: item, src: "{ type: 'string', default: '' }" }] : []), ...(i ? [{ name: i, ...count }] : [])];
};

/** What makes an element's clock another than its container's moved on. */
const CLOCK = ['start', 'duration', 'time', 'speed', 'fps', 'offset'];

/** What is shown for a while only, as one that starts with the first of it and ends with the last: what it says
 * (`attrs`) and what it holds, each on that clock. As they are where a time is worked out or one is always there. */
function timed(attrs: Record<string, string>, els: TsxEl[]): { attrs: Record<string, string>; els: TsxEl[] } {
  const as = { attrs, els };
  if (CLOCK.some((k) => attrs[k] !== undefined)) return as;
  const said = (e: TsxEl, k: string) => (e.attrs[k] === undefined ? undefined : valueOf(e.attrs[k]!));
  const spans: { start: number; end: number }[] = [];
  const isFolder = (e: TsxEl) => e.tag === 'Group' && !beyondFolder(e).length;
  const look = (all: TsxEl[]): boolean =>
    all.every((e) => {
      if (isFolder(e)) return look(e.children);
      const [start, duration] = [said(e, 'start'), said(e, 'duration')];
      if (e.tag.startsWith('{') || (start && start.kind !== 'number') || duration?.kind !== 'number') return false;
      spans.push({ start: start?.n ?? 0, end: (start?.n ?? 0) + duration.n });
      return true;
    });
  if (!look(els) || !spans.length) return as;
  const r = (n: number) => +n.toFixed(6);
  const start = Math.min(...spans.map((s) => s.start));
  const now: Record<string, string> = {};
  for (const [k, v] of Object.entries(attrs)) {
    const at = earlier(v, start);
    if ('why' in at) return as;
    now[k] = at.src;
  }
  const on = (all: TsxEl[]): TsxEl[] =>
    all.map((e) => {
      if (isFolder(e)) return { ...e, children: on(e.children) };
      const v = said(e, 'start');
      const { start: _, ...rest } = e.attrs;
      const own = r((v?.kind === 'number' ? v.n : 0) - start);
      return { ...e, attrs: own ? { ...rest, start: `{${own}}` } : rest };
    });
  const duration = r(Math.max(...spans.map((s) => s.end)) - start);
  return { attrs: { ...now, ...(start ? { start: `{${start}}` } : {}), duration: `{${duration}}` }, els: on(els) };
}

/** One element with what it holds moved, and what is drawn in its place. */
function moved(ctx: Ctx, el: TsxEl, around: Around, op: boolean, node: boolean, was = el.children): TsxEl {
  const inside: Around = { up: new Set([...around.up, el.id]), item: [...around.item, ...itemsOf(el)] };
  /** the ids of what it held as the file had it: what reads one of them from anywhere else is outside it */
  const within = () => new Set(under(was).map((e) => e.id));
  const nodes = node || el.tag === 'Layer';
  const out = { ...el, children: el.children.map((c) => moved(ctx, c, inside, op || PATH_OPS.has(el.tag), nodes)) };
  if (!beyondFolder(el).length) return out;
  if (op) {
    const joined = unfolded(out.children);
    return { ...out, tag: 'Union', children: unique(joined) ? joined : out.children };
  }
  const keep = (why: string) => {
    ctx.notes.push(`${el.id}: it is kept as written, as ${why}`);
    return out;
  };
  if (el.attrs.mask === undefined) {
    if (isLayer(ctx, out.children)) {
      const children = unfolded(out.children);
      if (unique(children) && !children.some(mapped)) return { ...out, tag: 'Layer', children: drawn(children) };
    }
    if (nodes) return keep('it is inside a layer, which holds no layer');
    const on = timed(out.attrs, out.children);
    const r = apart(ctx, el.id, on.els, within(), inside);
    if ('why' in r) return keep(r.why);
    const clash = Object.keys(r.attrs).find((k) => on.attrs[k] !== undefined);
    if (clash) return keep(`a parameter it reads is named \`${clash}\`, as what it says itself`);
    return { ...out, tag: r.tag, attrs: { ...on.attrs, ...r.attrs }, children: [] };
  }
  // its first element is the matte of the rest, which is one layer: as it is, or put together
  if (nodes) return keep('it is inside a layer, which holds no layer');
  const [matte, ...rest] = out.children;
  if (!matte || !rest.length) return keep('it masks nothing');
  const { mask, ...attrs } = out.attrs;
  const ids = new Set(under(out.children).map((e) => e.id));
  const one = (els: TsxEl[], id: string, held: TsxEl[]): TsxEl | null => {
    const [only] = els;
    if (els.length === 1 && only!.tag !== 'Group' && only!.tag !== '{map}' && only!.attrs.matte === undefined) return only!;
    const m = moved(ctx, { id: newId(id, ids), tag: 'Group', attrs: { opacity: '{1}' }, children: els }, inside, false, false, held);
    if (m.tag === 'Group') return null;
    const { opacity: _, ...plain } = m.attrs;
    return { ...m, attrs: plain };
  };
  const through = one([matte], `${el.id}-matte`, was.slice(0, 1));
  const shown = one(rest, `${el.id}-shown`, was.slice(1));
  if (!through || !shown) return keep('what it masks cannot be put together');
  // a group's mask that was off let nothing through; a matte is read whatever its own switch says
  const blind = through.attrs.off !== undefined && through.attrs.off !== '{false}';
  // in the group it had nothing under it to blend with; a matted layer blends with what is under them both
  const { blend: _blend, ...alone } = shown.attrs;
  const pair: TsxEl = {
    ...out,
    attrs: Object.fromEntries(Object.entries(attrs).filter(([k]) => FOLDER.has(k))),
    children: [
      { ...through, attrs: { ...through.attrs, off: '{true}', ...(blind ? { opacity: '{0}' } : {}) } },
      { ...shown, attrs: { ...alone, matte: `{ref("${through.id}")}`, ...(mask === '"alpha"' ? {} : { matteMode: mask! }) } },
    ],
  };
  const place = Object.fromEntries(Object.entries(attrs).filter(([k]) => !FOLDER.has(k)));
  if (!Object.keys(place).length) return pair;
  const on = timed(attrs, pair.children);
  const r = apart(ctx, el.id, on.els, within(), inside);
  if ('why' in r) return keep(r.why);
  return { ...pair, tag: r.tag, attrs: { ...on.attrs, ...r.attrs }, children: [] };
}

/** What names an element by its id alone. */
const NAMES = ['parent', 'motionPath', 'follow', 'focusOn'];

/** The element an id names among `els`, as the engine looks for it: one of them, else the first inside one of them. */
const found = (els: TsxEl[], id: string): TsxEl | undefined => {
  const own = els.find((x) => plain(x.id) === id);
  if (own) return own;
  for (const e of els) {
    const got = found(e.children, id);
    if (got) return got;
  }
  return undefined;
};

/** The tree with each id once, and what names one naming the element the engine finds by it: the nearest, from inside
 * the container of what reads it outward. */
function marked(tree: TsxTree): TsxTree {
  const count = new Map<string, number>();
  const mark = (e: TsxEl): TsxEl => {
    const n = (count.get(e.id) ?? 0) + 1;
    count.set(e.id, n);
    return { ...e, id: n > 1 ? `${e.id}${MARK}${n}` : e.id, children: e.children.map(mark) };
  };
  const root = tree.root.map(mark);
  if (![...count.values()].some((n) => n > 1)) return tree;
  const named = (e: TsxEl, up: TsxEl[]): TsxEl => {
    const nearest = (id: string) => {
      const [own, ...rest] = id.split('/');
      if ((count.get(own!) ?? 0) < 2) return id;
      for (const holder of [...up].reverse()) {
        const got = found(holder.children, own!);
        if (got) return [got.id, ...rest].join('/');
      }
      return id;
    };
    const attrs = Object.fromEntries(
      Object.entries(e.attrs).map(([k, v]) => {
        if (NAMES.includes(k) && v.startsWith('"')) return [k, JSON.stringify(nearest(JSON.parse(v) as string))];
        return [
          k,
          v.startsWith('{')
            ? v.replace(
                /(?<![\w$.])(ref|size|spanOf|positionOf|depthOf|prop)\((['"])([^'"]+)\2/g,
                (_, f: string, q: string, id: string) => `${f}(${q}${nearest(id)}${q}`,
              )
            : v,
        ];
      }),
    );
    return { ...e, attrs, children: e.children.map((c) => named(c, [...up, e])) };
  };
  return { ...tree, root: root.map((e) => named(e, [])) };
}

const unmarked = (e: TsxEl): TsxEl => ({
  ...e,
  id: plain(e.id),
  attrs: Object.fromEntries(Object.entries(e.attrs).map(([k, v]) => [k, plain(v)])),
  children: e.children.map(unmarked),
});

/** Where an element is: the ids from under the root of the film's file down to it, its tag, and the file written for a
 * group (`Made.name`) that it is in, if it is in one. */
export type Where = { ids: string[]; tag: string; made?: string };

/** Every element of the file as it is written now, by its marked id. */
function places(root: TsxEl[], made: Made[]): Map<string, Where> {
  const at = new Map<string, Where>();
  const byTag = new Map(made.map((m) => [m.tag, m]));
  const walk = (els: TsxEl[], ids: string[], file?: string) => {
    for (const e of els) {
      const here: Where = { ids: [...ids, plain(e.id)], tag: e.tag, ...(file === undefined ? {} : { made: file }) };
      at.set(e.id, here);
      const into = byTag.get(e.tag);
      if (into) {
        // the root of a file is no part of a path: one that was a folder is what draws the file
        for (const own of into.tree.root) {
          at.set(own.id, here);
          walk(own.children, here.ids, into.name);
        }
      } else walk(e.children, here.ids, file);
    }
  };
  for (const e of root) walk(e.children, []);
  return at;
}

/** A file whose groups are folders only, the files written for what they held, what could not be carried over, and where
 * an element is now, by the ids down to it from under the root; the nearest around it when it is there no more.
 * home: the file's own name; taken: the names of the files in the
 * folder of that name. */
export function foldersOnly(
  tree: TsxTree,
  home: string,
  taken: Iterable<string> = [],
): { tree: TsxTree; made: Made[]; notes: string[]; where: (ids: string[]) => Where | undefined } {
  tree = marked(tree);
  const ctx: Ctx = {
    home,
    tree,
    taken: new Set(taken),
    tags: new Set([...importedTags(tree)].filter((t): t is string => t !== undefined)),
    imports: new Map(),
    made: [],
    notes: [],
    renamed: [],
    reads: [],
    lists: new Map(),
  };
  const read = (e: TsxEl, lists: string[]) => {
    for (const r of readBy(ctx, [e])) ctx.reads.push({ by: e.id, id: r.id, call: r.call });
    if (lists.length) ctx.lists.set(e.id, lists);
    const inner = e.tag === '{map}' || e.tag === 'Repeat' ? [...lists, e.id] : lists;
    for (const c of e.children) read(c, inner);
  };
  for (const r of tree.root) read(r, []);
  const root = tree.root.map((r) => {
    const m = moved(ctx, r, { up: new Set(), item: [] }, false, false);
    // a component's own element taken into a file of its own: this one's is the folder that shows it
    return m.tag !== r.tag && m.tag !== 'Layer' ? { id: newId('root', [r.id]), tag: 'Group', attrs: {}, children: [m] } : m;
  });
  const at = tree.tops.findLastIndex((t) => t.id.startsWith('import:')) + 1;
  const used = new Set(under(root).map((e) => e.tag));
  const drew = new Set(under(tree.root).map((e) => e.tag));
  const imports = [...ctx.imports.values()];
  const kept = [...tree.tops.slice(0, at), ...imports, ...tree.tops.slice(at)].filter(
    (t) =>
      !t.id.startsWith('import:') ||
      used.has(/^import\s+(\w+)/.exec(t.src)?.[1] ?? '') ||
      (!drew.has(/^import\s+(\w+)/.exec(t.src)?.[1] ?? '') && !imports.includes(t)),
  );
  // the file's opening comment stays at its top, above an import it gets or one that went where it is used
  const [was] = tree.tops;
  if (was?.lead && kept[0] && kept[0].id !== was.id) {
    const own = was.lead.filter((l) => l.trim() === 'prettier-ignore');
    const k = kept.findIndex((t) => t.id === was.id);
    if (k > 0) kept[k] = { id: was.id, src: was.src, ...(own.length ? { lead: own } : {}) };
    kept[0] = { ...kept[0], lead: [...was.lead.filter((l) => !own.includes(l)), ...(kept[0].lead ?? [])] };
  }
  const lets = tree.lets && ctx.renamed.length ? { lets: tree.lets.map((l) => measured(ctx, l)) } : {};
  const done = (t: TsxTree): TsxTree => ({
    ...t,
    ...(t.lets ? { lets: t.lets.map(plain) } : {}),
    tops: t.tops.map((x) => ({ ...x, src: plain(x.src) })),
    root: t.root.map(unmarked),
  });
  const now = places(root, ctx.made);
  const where = (ids: string[]) => {
    let els = tree.root.flatMap((e) => e.children);
    let at: Where | undefined;
    for (const id of ids) {
      const el = els.find((e) => plain(e.id) === id);
      if (!el) break;
      at = now.get(el.id) ?? at;
      els = el.children;
    }
    return at;
  };
  return {
    tree: done({ ...tree, ...lets, tops: kept, root: root.map((e) => remeasured(ctx, e)) }),
    made: ctx.made.map((m) => ({ ...m, tree: done(m.tree) })),
    notes: ctx.notes.map(plain),
    where,
  };
}
