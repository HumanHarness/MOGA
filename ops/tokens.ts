// A project's own design tokens: a DTCG tree in its tokens file (moga.json "tokens", tokens.json when it has none yet),
// merged over M3 Expressive's and MOGA's, so a token made here is used like any other ({brand.red}) and one of the kit's
// set here (md.sys.color.primary) wins over the kit's value. The person and the agent make, change and delete them
// through operations; the file is tracked, so every change is a step of the history.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { tracked } from './history.ts';

export type TokenType = 'color' | 'dimension' | 'number' | 'fontFamily' | 'duration' | 'spring' | 'cubicBezier';
export const TOKEN_TYPES: TokenType[] = ['color', 'dimension', 'number', 'fontFamily', 'duration', 'spring', 'cubicBezier'];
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

/** A set of the project's tokens: its name and its file, relative to the project. */
export type TokenSet = { name: string; file: string };
/** The project's token sets, in the order they merge (a later one wins): the files moga.json "tokens" names. The last
 * is the project's own, which a token is made in unless another set is named; a set copied from another project goes
 * before it, so what the project sets itself still wins. */
export function sets(p: Project): TokenSet[] {
  const named = p.config.tokens as string | string[] | undefined;
  const files = named === undefined ? ['tokens.json'] : Array.isArray(named) ? named : [named];
  return files.map((file) => ({ name: path.basename(file, '.json'), file }));
}
/** A set by its name, the project's own when none is given. */
export function setOf(p: Project, name?: string): TokenSet {
  const all = sets(p);
  if (name === undefined) return all.at(-1)!;
  const s = all.find((x) => x.name === name);
  if (!s) throw new Error(`no token set "${name}": the project has ${all.map((x) => x.name).join(', ')}`);
  return s;
}
export function readSet(p: Project, s: TokenSet = setOf(p)): Node {
  const f = path.resolve(p.dir, s.file);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as Node) : {};
}
/** Writes a set, and names it in moga.json when it is not yet (so the project reads it and the history keeps it). */
export function writeSet(p: Project, s: TokenSet, tree: Node) {
  const f = path.resolve(p.dir, s.file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(tree, null, 2) + '\n');
  const files = sets(p).map((x) => x.file);
  const listed = p.config.tokens !== undefined && files.includes(s.file);
  if (listed) return;
  // a new set goes before the project's own; the project's own, written for the first time, is named alone
  const next = p.config.tokens === undefined ? (s.file === files[0] ? [s.file] : [s.file, files[0]!]) : [...files.slice(0, -1), s.file, files.at(-1)!];
  const file = path.join(p.dir, 'moga.json');
  const json = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  json.tokens = next.length === 1 ? next[0] : next;
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  p.config.tokens = json.tokens;
}
/** The project's own set, read. */
export const readOwn = (p: Project) => readSet(p);
const own = (n: unknown): n is Node => !!n && typeof n === 'object' && !Array.isArray(n);
/** The token at a path of a tree, if it is one ($value). */
export function at(tree: Node, parts: string[]): Node | undefined {
  let n: unknown = tree;
  for (const k of parts) n = own(n) && Object.hasOwn(n, k) ? n[k] : undefined;
  return own(n) && '$value' in n ? n : undefined;
}
/** The set that gives a token its value (the last one holding it), if one of the project's does. */
export function setHolding(p: Project, ref: string): TokenSet | undefined {
  const parts = pathOf(ref);
  return sets(p).findLast((s) => !!at(readSet(p, s), parts));
}
export const isOwn = (p: Project, ref: string) => !!setHolding(p, ref);

/** The documents a token can be used in: compositions, assets, templates (the history's own list of them). */
const docs = (p: Project) => tracked(p).filter((f) => /^(compositions|assets|library\/templates)\/[^/]+\.json$/.test(f));
/** Where a token is used: each document with how many times. */
export function usesOf(p: Project, ref: string): { file: string; count: number }[] {
  const needle = JSON.stringify(ref);
  return docs(p)
    .map((file) => ({ file, count: fs.readFileSync(path.join(p.dir, file), 'utf8').split(needle).length - 1 }))
    .filter((u) => u.count > 0);
}
/** How many times every token is used, in one pass over the documents. */
export function useCounts(p: Project): Map<string, number> {
  const out = new Map<string, number>();
  for (const file of docs(p))
    for (const m of fs.readFileSync(path.join(p.dir, file), 'utf8').matchAll(/"(\{[A-Za-z0-9_.-]+\})"/g)) out.set(m[1]!, (out.get(m[1]!) ?? 0) + 1);
  return out;
}

/** Make a token or change one: its value (and its dark one), its type for a new one, a line saying what it is for. A
 * kit token set here is the project's from then on. `known` is the token as the project has it now, if it has it. */
export function putToken(
  p: Project,
  i: { ref: string; type?: TokenType; value: unknown; dark?: unknown; description?: string; set?: string },
  known?: { type: string },
): string {
  const parts = pathOf(i.ref);
  const type = i.type ?? known?.type;
  if (!type) throw new Error(`a new token needs its type: ${TOKEN_TYPES.join(', ')}`);
  if (i.value === undefined || i.value === null) throw new Error('give the token a value');
  // the set named, else the one it is in already, else the project's own
  const set = i.set !== undefined ? setOf(p, i.set) : (setHolding(p, i.ref) ?? setOf(p));
  const tree = readSet(p, set);
  let n: Node = tree;
  for (const k of parts.slice(0, -1)) {
    if (!own(n[k]) || '$value' in (n[k] as Node)) n[k] = {};
    n = n[k] as Node;
  }
  const last = parts.at(-1)!;
  const was = own(n[last]) && '$value' in (n[last] as Node) ? (n[last] as Node) : {};
  const ext = { ...(own(was.$extensions) ? was.$extensions : {}) } as Node;
  if (i.dark !== undefined) ext.dark = i.dark;
  const description = i.description ?? was.$description;
  n[last] = {
    $type: type,
    $value: i.value,
    ...(description ? { $description: description } : {}),
    ...(Object.keys(ext).length ? { $extensions: ext } : {}),
  };
  writeSet(p, set, tree);
  return refOf(parts);
}

/** Takes a token out of a tree, and every group it leaves empty. */
function remove(tree: Node, parts: string[]) {
  const chain: Node[] = [tree];
  for (const k of parts.slice(0, -1)) chain.push(chain.at(-1)![k] as Node);
  delete chain.at(-1)![parts.at(-1)!];
  for (let d = parts.length - 2; d >= 0; d--) if (!Object.keys(chain[d + 1]!).some((k) => !k.startsWith('$'))) delete chain[d]![parts[d]!];
}

/** Delete one of the project's tokens, from the set that gives its value (or the set named). One still used needs
 * `replace`: every use of it then becomes that token. When the kit (`inKit`) or another of the project's sets still
 * defines it, it goes back to that value and its uses keep it. */
export function deleteToken(p: Project, ref: string, replace: string | undefined, exists: (ref: string) => boolean, inKit = false, setName?: string) {
  const parts = pathOf(ref);
  const set = setName !== undefined ? setOf(p, setName) : setHolding(p, ref);
  const tree = set ? readSet(p, set) : {};
  if (!set || !at(tree, parts))
    throw new Error(`${ref} is not one of the project's own tokens (a kit token cannot be deleted; put_token sets the project's value)`);
  const stays = inKit || sets(p).some((s) => s.file !== set.file && !!at(readSet(p, s), parts));
  const uses = stays && replace === undefined ? [] : usesOf(p, ref);
  if (replace !== undefined) {
    pathOf(replace);
    if (!exists(replace)) throw new Error(`no token ${replace}`);
  }
  if (uses.length && replace === undefined) {
    const n = uses.reduce((s, u) => s + u.count, 0);
    throw new Error(
      `${ref} is used in ${n} place${n === 1 ? '' : 's'} (${uses.map((u) => path.basename(u.file, '.json')).join(', ')}): give replace, the token to put there instead`,
    );
  }
  for (const u of uses) {
    const f = path.join(p.dir, u.file);
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').split(JSON.stringify(ref)).join(JSON.stringify(replace)));
  }
  remove(tree, parts);
  writeSet(p, set, tree);
  return { deleted: ref, set: set.name, replaced: uses.reduce((s, u) => s + u.count, 0), ...(replace ? { with: replace } : {}) };
}

// ---- sets: listed, made, deleted, copied in from another project -------------------------------------------------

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

/** The project's sets with how many tokens each holds and a few of its colours to show it by. */
export function listSets(p: Project) {
  const all = sets(p);
  return all.map((s, i) => {
    const ls = leaves(readSet(p, s));
    const colors = ls.filter(([, n]) => n.$type === 'color' && typeof n.$value === 'string').map(([, n]) => n.$value as string);
    return { name: s.name, file: s.file, own: i === all.length - 1, count: ls.length, colors: colors.slice(0, 6) };
  });
}

const SET_NAME = /^[A-Za-z0-9\u00C0-\uFFFF][\w\u00C0-\uFFFF -]*$/;
/** A name no set of the project has yet: the one asked for, else it with -2, -3. */
function freeName(p: Project, name: string) {
  const taken = new Set(sets(p).map((s) => s.name));
  let n = name;
  for (let i = 2; taken.has(n); i++) n = `${name}-${i}`;
  return n;
}

/** A new, empty set of tokens (tokens/<name>.json), merged before the project's own. */
export function newSet(p: Project, name: string): TokenSet {
  if (!SET_NAME.test(name)) throw new Error(`a set's name is words, digits, -, _ or spaces: "${name}" is not`);
  if (sets(p).some((s) => s.name === name)) throw new Error(`the project has a token set "${name}" already`);
  const s = { name, file: `tokens/${name}.json` };
  writeSet(p, s, {});
  return s;
}

/** Deletes a set that is not the project's own. Its tokens still used anywhere (and defined by no other set or the kit)
 * keep it: the error names them. */
export function deleteSet(p: Project, name: string, stillDefined: (ref: string) => boolean) {
  const all = sets(p);
  const s = setOf(p, name);
  if (s.file === all.at(-1)!.file) throw new Error(`"${name}" is the project's own set; delete its tokens one by one`);
  const used = leaves(readSet(p, s))
    .map(([k]) => `{${k}}`)
    .filter((ref) => !stillDefined(ref) && usesOf(p, ref).length);
  if (used.length)
    throw new Error(`${used.join(', ')} from "${name}" ${used.length === 1 ? 'is' : 'are'} still used: replace them first (delete_token with replace)`);
  fs.rmSync(path.resolve(p.dir, s.file), { force: true });
  const files = all.filter((x) => x.file !== s.file).map((x) => x.file);
  const file = path.join(p.dir, 'moga.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  json.tokens = files.length === 1 ? files[0] : files;
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  p.config.tokens = json.tokens;
  return { deleted: name };
}

/** Copies a set of another project's into this one, as a set of its own (named as there, or `as`). A token this project
 * already defines is a conflict: without `conflicts` nothing is written and they are listed; `replace` takes theirs (the
 * token leaves this project's other sets), `skip` keeps this project's. */
export function importSet(
  p: Project,
  from: Project,
  o: { set?: string; as?: string; conflicts?: 'replace' | 'skip' },
): { imported: string; tokens: number; conflicts: { ref: string; mine: unknown; theirs: unknown }[]; replaced?: number; skipped?: number } {
  if (path.resolve(p.dir) === path.resolve(from.dir)) throw new Error('that is this project');
  const src = setOf(from, o.set);
  const tree = structuredClone(readSet(from, src));
  const theirs = leaves(tree);
  if (!theirs.length) throw new Error(`"${src.name}" of ${from.name} has no tokens`);
  const mine = new Map(sets(p).flatMap((s) => leaves(readSet(p, s)).map(([k, n]) => [k, { set: s, n }] as const)));
  const conflicts = theirs
    .filter(([k, n]) => mine.has(k) && JSON.stringify(mine.get(k)!.n.$value) !== JSON.stringify(n.$value))
    .map(([k, n]) => ({ ref: `{${k}}`, mine: mine.get(k)!.n.$value, theirs: n.$value }));
  if (conflicts.length && !o.conflicts) return { imported: '', tokens: 0, conflicts };
  for (const c of conflicts) {
    const parts = pathOf(c.ref);
    if (o.conflicts === 'skip') remove(tree, parts);
    else
      for (const s of sets(p)) {
        const t = readSet(p, s);
        if (!at(t, parts)) continue;
        remove(t, parts);
        writeSet(p, s, t);
      }
  }
  const name = freeName(p, o.as ?? (src.name === 'tokens' ? from.name.replace(/[^\w\u00C0-\uFFFF -]+/g, '-') || 'imported' : src.name));
  const set = { name, file: `tokens/${name}.json` };
  writeSet(p, set, tree);
  return {
    imported: name,
    tokens: leaves(tree).length,
    conflicts,
    ...(conflicts.length ? (o.conflicts === 'skip' ? { skipped: conflicts.length } : { replaced: conflicts.length }) : {}),
  };
}
