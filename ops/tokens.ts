// A project's own design tokens: a DTCG tree in its tokens file (moga.json "tokens", tokens.json when it has none yet),
// merged over M3 Expressive's and MOGA's, so a token made here is used like any other ({brand.red}) and one of the kit's
// set here (md.sys.color.primary) wins over the kit's value. The person and the agent make, change and delete them
// through operations; the file is tracked, so every change is a step of the history.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { tracked } from './history.ts';

import { mapTokens, tokensNamed } from '../core/own-tokens.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { namedEase } from '../core/eases.ts';
import { TOKEN_TYPES, type TokenType } from '../core/types.ts';
export { TOKEN_TYPES, type TokenType };

type Node = { [k: string]: unknown };

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
/** A token's path from its reference ({brand.red} → brand, red); a name of letters, digits, - and _ only. */
export function pathOf(ref: string): string[] {
  const parts = ref.replace(/^\{|\}$/g, '').split('.');
  if (!parts.length || !parts.every((p) => SEGMENT.test(p)))
    throw new Error(`a token's name is words of letters, digits, - and _ joined by dots, like {brand.red}: "${ref}" is not`);
  return parts;
}
const refOf = (parts: string[]) => `{${parts.join('.')}}`;

/** The project's tokens file, relative to it: the one moga.json names, else tokens.json. */
export function ownFile(p: Project): string {
  return (p.config.tokens as string | undefined) ?? 'tokens.json';
}
export function readOwn(p: Project): Node {
  const f = path.resolve(p.dir, ownFile(p));
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as Node) : {};
}
/** The project's own tokens tree, from its folder alone (a bundle reads items by folder). */
export function readOwnAt(dir: string): Node {
  const cfg = path.join(dir, 'moga.json');
  const rel = (fs.existsSync(cfg) ? (JSON.parse(fs.readFileSync(cfg, 'utf8')) as { tokens?: string }).tokens : undefined) ?? 'tokens.json';
  const f = path.resolve(dir, rel);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as Node) : {};
}
/** Puts a whole token node (as a bundle carries it) at its path in the project's own tokens, in place of any there. */
export function setTokenNode(p: Project, name: string, node: Node): void {
  const parts = pathOf(name);
  const tree = readOwn(p);
  let g: Node = tree;
  for (const k of parts.slice(0, -1)) {
    if (!own(g[k]) || '$value' in (g[k] as Node)) g[k] = {};
    g = g[k] as Node;
  }
  g[parts.at(-1)!] = structuredClone(node);
  writeOwn(p, tree);
}
function writeOwn(p: Project, tree: Node) {
  const rel = ownFile(p);
  fs.writeFileSync(path.resolve(p.dir, rel), JSON.stringify(tree, null, 2) + '\n');
  if (!p.config.tokens) {
    // named in moga.json, so the project reads it and the history keeps it
    const file = path.join(p.dir, 'moga.json');
    const json = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    json.tokens = rel;
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
    p.config.tokens = rel;
  }
}
const own = (n: unknown): n is Node => !!n && typeof n === 'object' && !Array.isArray(n);
/** The token at a path of a tree, if it is one ($value). */
export function at(tree: Node, parts: string[]): Node | undefined {
  let n: unknown = tree;
  for (const k of parts) n = own(n) && Object.hasOwn(n, k) ? n[k] : undefined;
  return own(n) && '$value' in n ? n : undefined;
}
/** Whether the project's own file holds this token. */
export const isOwn = (p: Project, ref: string) => !!at(readOwn(p), pathOf(ref));

/** The documents a token can be used in: compositions, their components, assets, templates (the history's own list). */
const docs = (p: Project) => tracked(p).filter((f) => /^(compositions|assets|library\/templates)\/[^/]+\.json$|^(compositions|components)\/.+\.tsx$/.test(f));
const named = (p: Project, file: string) => tokensNamed(fs.readFileSync(path.join(p.dir, file), 'utf8'));
/** Where a token is used: each document with how many times. */
export function usesOf(p: Project, ref: string): { file: string; count: number }[] {
  const name = pathOf(ref).join('.');
  return docs(p)
    .map((file) => ({ file, count: named(p, file).filter((n) => n === name).length }))
    .filter((u) => u.count > 0);
}
/** How many times every token is used, in one pass over the documents. */
export function useCounts(p: Project): Map<string, number> {
  const out = new Map<string, number>();
  for (const file of docs(p)) for (const n of named(p, file)) out.set(`{${n}}`, (out.get(`{${n}}`) ?? 0) + 1);
  return out;
}

/** Make a token or change one: its value (and its dark one), its type for a new one, a line saying what it is for. A
 * kit token set here is the project's from then on. `known` is the token as the project has it now, if it has it. */
export function putToken(
  p: Project,
  i: { ref: string; type?: TokenType; value?: unknown; dark?: unknown; description?: string; name?: string },
  known?: { type?: string },
): string {
  const parts = pathOf(i.ref);
  const type = i.type ?? known?.type;
  if (!type) throw new Error(`a new token needs its type: ${TOKEN_TYPES.join(', ')}`);
  const tree = readOwn(p);
  let n: Node = tree;
  for (const k of parts.slice(0, -1)) {
    if (!own(n[k]) || '$value' in (n[k] as Node)) n[k] = {};
    n = n[k] as Node;
  }
  const last = parts.at(-1)!;
  const was = own(n[last]) && '$value' in (n[last] as Node) ? (n[last] as Node) : {};
  const ext = { ...(own(was.$extensions) ? was.$extensions : {}) } as Node;
  if (i.dark !== undefined) ext.dark = i.dark;
  // its name as people call it (品牌红), beside the id layers use: '' takes it away
  if (i.name !== undefined) {
    if (i.name.trim()) ext.name = i.name.trim();
    else delete ext.name;
  }
  const value = i.value ?? was.$value;
  if (value === undefined || value === null) throw new Error('give the token a value');
  checkEase(type, value);
  const description = i.description ?? was.$description;
  n[last] = {
    $type: type,
    $value: value,
    ...(description ? { $description: description } : {}),
    ...(Object.keys(ext).length ? { $extensions: ext } : {}),
  };
  writeOwn(p, tree);
  return refOf(parts);
}

const isRef = (v: unknown) => typeof v === 'string' && /^\{[^}]+\}$/.test(v);
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
/** An ease token (an ease a keyframe names) whose value would not ease is refused here, not found as a jump later:
 * curve { curve: a named curve (inOutSine, outQuart…), dur?: seconds; none: the keyframe's time }, transition { duration:
 * "930ms", timingFunction: [x1, y1, x2, y2] }, cubicBezier [x1, y1, x2, y2] (over the keyframe's time). A ref to
 * another token follows it. */
function checkEase(type: string, v: unknown): void {
  if ((type !== 'curve' && type !== 'transition' && type !== 'cubicBezier') || isRef(v)) return;
  const four = (p: unknown) => Array.isArray(p) && p.length === 4 && p.every((x) => typeof x === 'number' && Number.isFinite(x));
  if (type === 'cubicBezier') {
    if (!four(v)) throw new Error('a cubicBezier token is [x1, y1, x2, y2]');
    return;
  }
  const o = (own(v) ? v : {}) as Node;
  if (type === 'curve' && !(typeof o.curve === 'string' && namedEase(o.curve) && (o.dur === undefined || positive(o.dur))))
    throw new Error('a curve token is { "curve": a named curve such as "inOutSine" or "outQuart", "dur": seconds above 0 (none: the keyframe\'s time) }');
  if (type === 'transition') {
    const ms = typeof o.duration === 'string' && /^\d+(\.\d+)?ms$/.test(o.duration) ? parseFloat(o.duration) : o.duration;
    const p = o.timingFunction;
    if (!(positive(ms) && Array.isArray(p) && p.length === 4 && p.every((x) => typeof x === 'number' && Number.isFinite(x))))
      throw new Error('a transition token is { "duration": "930ms", "timingFunction": [x1, y1, x2, y2] } (a cubic Bézier)');
  }
}

/** Delete one of the project's own tokens. One still used needs `replace`: every use of it then becomes that token. The
 * project's value of a kit token goes back to the kit's (`inKit`), and its uses keep it. */
export function deleteToken(p: Project, ref: string, replace: string | undefined, exists: (ref: string) => boolean, inKit = false) {
  const parts = pathOf(ref);
  const tree = readOwn(p);
  if (!at(tree, parts)) throw new Error(`${ref} is not one of the project's own tokens (a kit token cannot be deleted; put_token sets the project's value)`);
  const uses = inKit && replace === undefined ? [] : usesOf(p, ref);
  if (replace !== undefined) {
    pathOf(replace);
    if (!exists(replace)) throw new Error(`no token ${replace}`);
  }
  if (uses.length && replace === undefined) {
    const n = uses.reduce((s, u) => s + u.count, 0);
    throw new Error(
      `${ref} is used in ${n} place${n === 1 ? '' : 's'} (${uses.map((u) => path.basename(u.file, path.extname(u.file))).join(', ')}): give replace, the token to put there instead`,
    );
  }
  for (const u of uses) {
    const f = path.join(p.dir, u.file);
    const to = pathOf(replace!).join('.');
    writeFileAtomic(
      f,
      mapTokens(fs.readFileSync(f, 'utf8'), (n) => (n === parts.join('.') ? to : n)),
    );
  }
  // the token, then every group it leaves empty
  const chain: Node[] = [tree];
  for (const k of parts.slice(0, -1)) chain.push(chain.at(-1)![k] as Node);
  delete chain.at(-1)![parts.at(-1)!];
  for (let d = parts.length - 2; d >= 0; d--) if (!Object.keys(chain[d + 1]!).some((k) => !k.startsWith('$'))) delete chain[d]![parts[d]!];
  writeOwn(p, tree);
  return { deleted: ref, replaced: uses.reduce((s, u) => s + u.count, 0), ...(replace ? { with: replace } : {}) };
}

/** Every token of a tree, by its path (brand.red) to its node. */
export function leaves(tree: Node, at: string[] = []): [string, Node][] {
  const out: [string, Node][] = [];
  for (const [k, v] of Object.entries(tree)) {
    if (k.startsWith('$') || !own(v)) continue;
    if ('$value' in v) out.push([[...at, k].join('.'), v]);
    else out.push(...leaves(v, [...at, k]));
  }
  return out;
}

/** A token's value, light and dark, to tell whether two say the same. */
const said = (n: Node) => JSON.stringify([n.$type, n.$value, own(n.$extensions) ? n.$extensions.dark : undefined]);

/** Copies tokens of another project's into this one's own, as files are copied: `refs` (all of its own by default). One
 * already here with the same value is shared; one here with another value is a conflict. Without `conflicts` nothing is
 * copied while there are any, and they are listed; `replace` puts theirs in place of this project's, `copy` keeps both,
 * theirs under a free name (brand.red-2), as a copied file gets one. */
export function importTokens(p: Project, from: Project, o: { refs?: string[]; conflicts?: 'replace' | 'copy' } = {}) {
  if (path.resolve(p.dir) === path.resolve(from.dir)) throw new Error('that is this project');
  const theirs = leaves(readOwn(from));
  const wanted = o.refs?.map((r) => pathOf(r).join('.'));
  for (const w of wanted ?? []) if (!theirs.some(([k]) => k === w)) throw new Error(`${from.name} has no token {${w}} of its own`);
  const picked = theirs.filter(([k]) => !wanted || wanted.includes(k));
  if (!picked.length) throw new Error(`${from.name} has no tokens of its own`);
  const tree = readOwn(p);
  const conflicts = picked
    .filter(([k, n]) => {
      const mine = at(tree, k.split('.'));
      return mine && said(mine) !== said(n);
    })
    .map(([k, n]) => ({ ref: `{${k}}`, mine: at(tree, k.split('.'))!.$value, theirs: n.$value }));
  if (conflicts.length && !o.conflicts) return { imported: [], shared: [], conflicts };
  const imported: { ref: string; as?: string }[] = [];
  const shared: string[] = [];
  for (const [k, n] of picked) {
    let parts = k.split('.');
    const mine = at(tree, parts);
    if (mine && said(mine) === said(n)) {
      shared.push(`{${k}}`);
      continue;
    }
    if (mine && o.conflicts === 'copy') {
      // the copy taken before is shared, as a file copied in twice is
      const last = parts.at(-1)!;
      const copyAt = (i: number) => [...parts.slice(0, -1), `${last}-${i}`];
      let i = 2;
      while (at(tree, copyAt(i)) && said(at(tree, copyAt(i))!) !== said(n)) i++;
      parts = copyAt(i);
      if (at(tree, parts)) {
        shared.push(refOf(parts));
        continue;
      }
    }
    let g: Node = tree;
    for (const s of parts.slice(0, -1)) {
      if (!own(g[s]) || '$value' in (g[s] as Node)) g[s] = {};
      g = g[s] as Node;
    }
    g[parts.at(-1)!] = structuredClone(n);
    imported.push({ ref: `{${k}}`, ...(parts.join('.') !== k ? { as: refOf(parts) } : {}) });
  }
  if (imported.length) writeOwn(p, tree);
  return { imported, shared, conflicts };
}
