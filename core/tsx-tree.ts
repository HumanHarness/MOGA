// A TSX file of MOGA 1.0 as a tree, the way live sync carries it (docs/decisions/tsx-format.md#recommend): elements by
// id, attributes by name, the comment lines above each, and the file's other statements by key. Live sync diffs and
// applies the tree as it does JSON (core/sync-patch.ts: children are an id-keyed array, attributes properties), and the
// file on every copy is the tree printed here, in one canonical layout, so every copy holds the same bytes. Pure: the
// room and the Hub print trees with no parser; reading a file into a tree is ops/tsx-parse.ts (the engine's own reader,
// engine/format as Wasm, whose printer gives these same bytes).

import { inPackage } from './source-package-file.ts';

/** One element: its id (unique among its siblings), its tag, each attribute's value as canonical source text
 * (`"text"` or `{expression}`), the comment lines right above it, its children, and the comment lines after its last
 * child. */
export type TsxEl = {
  id: string;
  tag: string;
  attrs: Record<string, string>;
  lead?: string[];
  children: TsxEl[];
  tail?: string[];
};
/** A statement other than the default export (an import, `export const params`, `export const meta`), by key. */
/** A top-level statement. `shared`, set by the reader (engine/format `parse::shared_form`), is the shared value a
 * `const` declares: its name, its value's place in `src` (UTF-16, [start, end)) and canonical source, or why an
 * attribute naming it is refused. */
export type TsxTop = { id: string; src: string; lead?: string[]; shared?: TsxShared };
export type TsxShared = { name: string; at?: [number, number]; value?: string; why?: string };
/** Which lines of a file write one element of its tree (from 1, both ends written on): its path of ids from the root,
 * its tag, UTF-8 byte span [start, end), and each attribute's lines by name, `id` too (ops/tsx-parse.ts tsxLines; the Studio's code panel). */
export type TsxLines = {
  path: string[];
  tag: string;
  from: number;
  to: number;
  bytes: [number, number];
  attrs: Record<string, [number, number]>;
  /** Only on requested rows. Half-open UTF-8 spans for attributes and literal keyframe objects. */
  attrBytes?: [name: string, start: number, end: number][];
  keys?: [name: string, stops: [at: number, start: number, end: number][]][];
};
/** A whole file. form: how the default export holds its element: as a value (a composition) or as what a function
 * answers (a component). */
export type Input = {
  type: 'number' | 'boolean' | 'color' | 'string' | 'layout' | 'list';
  /** its words are read by a person, so drawn in the language asked (`locales/<lang>.json`) */
  translate?: boolean;
  default?: string | number | boolean;
  group?: string;
  min?: number;
  max?: number;
};
export type Definition = {
  file: string;
  revision: string;
  inputs: Record<string, Input>;
  root: TsxEl;
  source: string;
  lines: TsxLines[];
  lets: string[];
  callers: string[];
};
export type Definitions = Record<string, Definition>;

/** A value an `<Html>` page lets a person tune, as its `application/moga+json` block declares it (core/page-values.ts). */
export type PageValue = { type: 'number' | 'color' | 'text'; label: string; default?: number | string; min?: number; max?: number; group?: string };
/** A page's values, by attribute. */
export type PageValues = Record<string, PageValue>;

export type TsxTree = {
  $tsx: 1;
  definitions?: Definitions;
  importErrors?: Record<string, string>;
  /** What the pages its `<Html>` elements show declare may be tuned, by the source of `src` (core/page-values.ts). */
  pages?: Record<string, PageValues>;
  tops: TsxTop[];
  form: 'value' | 'fn';
  /** a component written `export default function Name() { … }`: its name */
  name?: string;
  /** a component's `const` lines before its return, each as written (the engine computes them; nothing edits them) */
  lets?: string[];
  root: TsxEl[];
  /** comment lines after the last statement */
  end?: string[];
};

/** A tree as sync compares and sends it: what the file says, without what the reader works out from it (`TsxTop.shared`,
 * a shared value's place and canonical text). A copy that does not work it out (an older MOGA) would drop it on every
 * edit and another add it back, and editing a const would send its place and value besides its text. */
export function synced(tree: TsxTree): TsxTree {
  if (!tree.tops.some((t) => t.shared)) return tree;
  return {
    ...tree,
    tops: tree.tops.map((t) => {
      const { shared, ...rest } = t;
      return shared ? rest : t;
    }),
  };
}

export const isTree = (v: unknown): v is TsxTree => typeof v === 'object' && v !== null && (v as { $tsx?: unknown }).$tsx === 1;
/** Which files are read as trees (ops/sync-kinds.ts names them for live sync). */
export const isTsxPath = (path: string) => /(^|\/)compositions\/.+\.tsx$/.test(path) && !inPackage(path);

/** An attribute value's source in its canonical form: whitespace outside strings one space, none just inside brackets
 * or before a comma, no trailing comma. A value holding a comment is kept as written (joining its lines could swallow
 * code into a `//` comment). */
export function canonValue(src: string, hasComment = false): string {
  const s = src.trim();
  if (hasComment) return s;
  let out = '';
  for (let i = 0; i < s.length;) {
    const ch = s[i]!;
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < s.length && s[j] !== ch) j += s[j] === '\\' ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else if (/\s/.test(ch)) {
      while (i < s.length && /\s/.test(s[i]!)) i++;
      out += ' ';
    } else {
      out += ch;
      i++;
    }
  }
  // not inside strings: spaces just inside brackets, before a comma or a closer; a trailing comma
  return out
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|([([{]) /g, (m, q, b) => q ?? b)
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)| ([)\]},])/g, (m, q, b) => q ?? b)
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|,([)\]}])/g, (m, q, b) => q ?? b);
}

const WIDTH = 120;
/** Attributes print in one fixed order: id first, then by name. The order of an object's keys is not something live
 * sync carries, so it cannot decide the bytes. */
const attrList = (e: TsxEl) => [
  `id="${e.id}"`,
  ...Object.keys(e.attrs)
    .sort()
    .map((k) => `${k}=${e.attrs[k]}`),
];
const jsxComments = (lines: string[] | undefined, ind: string) => (lines ?? []).map((l) => `${ind}{/* ${l} */}`);
const jsComments = (lines: string[] | undefined, ind = '') => (lines ?? []).map((l) => `${ind}// ${l}`);

function printEl(e: TsxEl, ind: string, out: string[]) {
  // a list drawn item by item: `{items.map((item, i) => (` its one element `))}`
  if (e.tag === '{map}') {
    out.push(`${ind}{${e.attrs.list}.map((${e.attrs.params}) => (`);
    // one element as its template; anything else (two copies' merge can leave two, or none) as a fragment, so the
    // file still reads back to this tree and the engine's lint says what is wrong with it
    const one = e.children.length === 1;
    const at = one ? `${ind}  ` : `${ind}    `;
    if (!one) out.push(`${ind}  <>`);
    for (const c of e.children) {
      // inside the arrow's parentheses a comment is JavaScript's, not JSX's `{/* */}`
      out.push(...(one ? jsComments(c.lead, at) : jsxComments(c.lead, at)));
      printEl(c, at, out);
    }
    if (!one) out.push(`${ind}  </>`);
    out.push(`${ind}))}`);
    return;
  }
  const attrs = attrList(e);
  const flat = `${ind}<${e.tag} ${attrs.join(' ')}`;
  const tall = (close: string) => [`${ind}<${e.tag}`, ...attrs.map((a) => `${ind}  ${a}`), `${ind}${close}`];
  if (!e.children.length && !e.tail?.length) {
    if (flat.length + 3 <= WIDTH && !flat.includes('\n')) out.push(`${flat} />`);
    else out.push(...tall('/>'));
    return;
  }
  if (flat.length + 1 <= WIDTH && !flat.includes('\n')) out.push(`${flat}>`);
  else out.push(...tall('>'));
  for (const c of e.children) {
    out.push(...jsxComments(c.lead, `${ind}  `));
    printEl(c, `${ind}  `, out);
  }
  out.push(...jsxComments(e.tail, `${ind}  `));
  out.push(`${ind}</${e.tag}>`);
}

/** A statement that is one string and nothing else (`'use client';`), spaces and comments before its `;` allowed. */
const ALONE = /^(?:"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*')(?:\s|\/\/[^\n]*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)*;?$/;

/** The file's bytes: the same tree always prints the same. Strings that lead the file stay above the imports, as a tool
 * reads one as a directive only before every other statement; the same string after an import stays after it. */
export function printTree(t: TsxTree): string {
  const out: string[] = [];
  const first = t.tops.findIndex((x) => !ALONE.test(x.src));
  const led = first < 0 ? t.tops.length : first;
  const rest = t.tops.slice(led);
  const imports = rest.filter((x) => x.id.startsWith('import:'));
  const others = rest.filter((x) => !x.id.startsWith('import:'));
  for (const x of t.tops.slice(0, led)) {
    if (out.length) out.push('');
    out.push(...jsComments(x.lead), x.src);
  }
  if (led && imports.length) out.push('');
  for (const x of imports) out.push(...jsComments(x.lead), x.src);
  for (const x of others) {
    if (out.length) out.push('');
    out.push(...jsComments(x.lead), x.src);
  }
  const root = t.root[0];
  if (root) {
    if (out.length) out.push('');
    if (t.form === 'fn' && (t.name || t.lets?.length)) {
      // a function with a body: its name, its `const` lines, then what it answers
      out.push(t.name ? `export default function ${t.name}() {` : 'export default () => {');
      for (const l of t.lets ?? []) out.push(`  ${l}`);
      out.push('  return (');
      out.push(...jsComments(root.lead, '    '));
      printEl(root, '    ', out);
      out.push('  );');
      out.push(t.name ? '}' : '};');
    } else {
      out.push(t.form === 'fn' ? 'export default () => (' : 'export default (');
      out.push(...jsComments(root.lead, '  '));
      printEl(root, '  ', out);
      out.push(');');
    }
  }
  if (t.end?.length) out.push(...(out.length ? [''] : []), ...jsComments(t.end));
  return out.join('\n') + '\n';
}

/** A composition's format from its root's attributes as written (`width`, `height`, `fps`, `duration`); a value
 * written as an expression, or left out, counts as 0. Null for a file with no root. */
export function formatOf(t: TsxTree): { width: number; height: number; fps: number; duration: number } | null {
  const root = t.root[0];
  if (!root) return null;
  const num = (k: string) => {
    const v = Number(root.attrs[k]?.replace(/^\{(.*)\}$/s, '$1') ?? '');
    return Number.isFinite(v) ? v : 0;
  };
  return { width: num('width'), height: num('height'), fps: num('fps'), duration: num('duration') };
}

/** A free id among these: the id itself, else `<id>-2`, `<id>-3`… */
export function freeId(id: string, taken: Set<string>): string {
  if (!taken.has(id)) return id;
  for (let n = 2; ; n++) if (!taken.has(`${id}-${n}`)) return `${id}-${n}`;
}

/** Whether an element is a picture layer: a `<Video>` or an `<Image>`, whose effects are written in it, the first taking
 * the layer itself (`in={ref("clip")}`; docs/decisions/nodes.md, a picture's effects). */
export const isPicture = (el: Pick<TsxEl, 'tag'>) => el.tag === 'Video' || el.tag === 'Image';
/** Whether a child of a `<parent>` is a node of its graph, wired to the others and with its layer's time: any child of a
 * `<Layer>`, and a picture's effects and their Output. A video's sound effects are not: they run in the order written. */
export const isWired = (parent: string | undefined, el: Pick<TsxEl, 'tag' | 'attrs'>) =>
  parent === 'Layer' || (parent !== undefined && isPicture({ tag: parent }) && (el.tag === 'Output' || el.attrs.in !== undefined));
/** Whether an element has nodes of its own, wired in it: a layer, and a video or an image with effects. */
export const holdsNodes = (el: TsxEl) => el.tag === 'Layer' || el.children.some((c) => isWired(el.tag, c));
/** How many of an element's children come before its wired nodes: where a video's sound effects end. */
export function unwiredEnd(el: TsxEl): number {
  const i = el.children.findIndex((c) => isWired(el.tag, c));
  return i < 0 ? el.children.length : i;
}

/** `ref("x")` in an attribute's source with x named anew; the rest of the text as it is. */
export const renameRefs = (src: string, to: (id: string) => string) =>
  src.replace(/ref\(\s*(["'])([^"']*)\1\s*\)/g, (_, q: string, id: string) => `ref(${q}${to(id)}${q})`);

/** An element under another id. A picture's effects name the layer they are written in, so they name it anew. */
export function withId(el: TsxEl, id: string): TsxEl {
  if (!isPicture(el) || id === el.id) return { ...el, id };
  const children = el.children.map((c) =>
    c.attrs.in === undefined ? c : { ...c, attrs: { ...c.attrs, in: renameRefs(c.attrs.in, (r) => (r === el.id ? id : r)) } },
  );
  return { ...el, id, children };
}

/** Any item of a project's files known by an id (live sync's, core/sync-patch.ts), under another: an element's effects
 * follow it (`withId`). */
export function itemWithId(item: Record<string, unknown>, id: unknown): Record<string, unknown> {
  const el = typeof id === 'string' && typeof item.id === 'string' && typeof item.tag === 'string' && Array.isArray(item.children);
  return el ? withId(item as unknown as TsxEl, id) : { ...item, id };
}

/** The file a tag is imported from (`compositions/intro.tsx`), in the project, or undefined for a tag of the language's
 * own. `path` is the importing file's. */
export function importedFile(tree: TsxTree, path: string, tag: string): string | undefined {
  for (const t of tree.tops) {
    const m = t.id.startsWith('import:') && /^import\s+([\w$]+)\s+from\s+['"]([^'"]+)['"]/.exec(t.src);
    if (!m || m[1] !== tag || !m[2]!.startsWith('.')) continue;
    const out = path.split('/').slice(0, -1);
    for (const part of m[2]!.split('/')) {
      if (part === '..') out.pop();
      else if (part !== '.') out.push(part);
    }
    return out.join('/');
  }
  return undefined;
}

/** Tags supplied by default imports in this file. */
export const importedTags = (tree: TsxTree) =>
  new Set(tree.tops.filter((t) => t.id.startsWith('import:')).map((t) => /^import\s+(\w+)\s+from\s/.exec(t.src)?.[1]));
