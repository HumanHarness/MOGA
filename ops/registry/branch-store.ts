// FR6.2. The base belongs to the project's history. Each subsequent version replaces one tracked TSX
// object. Only those new objects and the heads live in history/branches, shared across local branches.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setAttr } from '../../core/tsx-attr.ts';
import { printTree } from '../../core/tsx-tree.ts';
import * as history from '../history.ts';
import { checkWrite, noteRead, noteWrite } from '../disk-guard.ts';
import { compileTsxSources } from '../tsx-compile.ts';
import { atomicWrites } from '../write-atomic.ts';
import { mayWrite } from '../live-sync.ts';
import type { Project } from '../project.ts';
import { parseTsx } from '../tsx-parse.ts';

type Edit = { path: string; hash: string };
type Branch = { branch: string; base: string; edits: Edit[] };
type Change = { path: string; element: string; attr: string; value: string | null };
const hash = (bytes: string | Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');
const successor = (head: string, e: Edit) => hash(JSON.stringify([head, e.path, e.hash]));
const composition = (rel: string) => /^compositions\/.+\.tsx$/.test(rel) && safe(rel);
const safe = (rel: string) => !/[\\\0]/.test(rel) && rel.split('/').every((s) => s && s !== '.' && s !== '..');

// Only fixed names and content hashes ever reach the filesystem. Check each directory separately:
// a project can be opened from elsewhere, including one containing links.
function checkedPath(p: Project, ...parts: string[]) {
  let file = p.dir;
  for (const part of parts) {
    file = path.join(file, part);
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('A project branch cannot follow a symbolic link');
  }
  return file;
}

const local = (p: Project, ...parts: string[]) => checkedPath(p, 'history', ...parts);
const record = (p: Project, name: string) => local(p, 'branches', hash(name) + '.json');

function decode(file: string): Branch {
  const b: Branch = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (typeof b.branch !== 'string' || path.basename(file) !== hash(b.branch) + '.json' || !Array.isArray(b.edits))
    throw new Error('Invalid project branch record');
  return b;
}

function load(p: Project, name: string): Branch {
  const file = record(p, name);
  if (!fs.existsSync(file)) throw new Error(`Unknown project branch "${name}"`);
  return decode(file);
}

// Derive every head from its predecessor, even when returning an attribute to an earlier value.
// Accept only a version retained on this branch, never a supplied object hash.
function resolve(p: Project, b: Branch, version?: string) {
  local(p, 'commits.jsonl');
  const c = history.get(p, b.base);
  if (c.id !== b.base) throw new Error('Supply the full base commit from history');
  const tree = new Map(Object.entries(c.tree).map(([rel, hash]) => [rel, { hash, edited: false }]));
  let head = c.id;
  const versions = [head];
  let reached = version === head;
  for (const e of b.edits) {
    if (!composition(e.path) || !tree.has(e.path)) throw new Error('Invalid branch composition');
    if (!reached) tree.set(e.path, { hash: e.hash, edited: true });
    head = successor(head, e);
    if (version === head) reached = true;
    versions.push(head);
  }
  if (version && !reached) throw new Error(`Branch "${b.branch}" does not retain version ${version}`);
  return { tree, head, versions, base: c.tree };
}

function bytes(file: string, digest: string, rel: string) {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`Missing branch object for ${rel}`);
  const data = fs.readFileSync(file);
  if (hash(data) !== digest) throw new Error(`Hash mismatch for ${rel}`);
  return data.toString('utf8');
}

// Resolve imports against the same immutable tree. A working file, even one with the right name,
// cannot fill a gap in project history. Only a composition can be requested directly.
function sources(p: Project, tree: ReturnType<typeof resolve>['tree'], entry?: string) {
  const files: Record<string, string> = {};
  const visiting = new Set<string>();
  const visit = (rel: string) => {
    if (visiting.has(rel)) throw new Error(`Circular branch import: ${rel}`);
    if (Object.hasOwn(files, rel)) return;
    const obj = tree.get(rel);
    if (!obj || !safe(rel) || !/^(compositions|components)\/.+\.tsx$/.test(rel)) throw new Error(`Missing tracked TSX dependency: ${rel}`);
    if (typeof obj.hash !== 'string' || !/^[0-9a-f]{64}$/.test(obj.hash)) throw new Error(`Invalid object hash for ${rel}`);
    const file = obj.edited ? local(p, 'branches', 'objects', obj.hash) : local(p, 'objects', obj.hash);
    const text = bytes(file, obj.hash, rel);
    visiting.add(rel);
    for (const top of parseTsx(text).tops) {
      if (!top.id.startsWith('import:')) continue;
      const spec = top.id.slice('import:'.length);
      if (!/^\.\.?\//.test(spec)) throw new Error(`Missing tracked TSX dependency: ${spec}`);
      visit(path.posix.join(path.posix.dirname(rel), spec));
    }
    visiting.delete(rel);
    files[rel] = text;
  };
  if (entry !== undefined) {
    if (!composition(entry)) throw new Error('Expected a tracked compositions/<name>.tsx');
    visit(entry);
  } else for (const rel of tree.keys()) if (composition(rel)) visit(rel);
  return files;
}

export function readBranch(p: Project, branch: string, version?: string, entry?: string) {
  const b = load(p, branch);
  const { tree, head, versions } = resolve(p, b, version);
  const result = { branch, base: b.base, head, versions, version: version ?? head };
  if (entry === undefined) return { ...result, compositions: [...tree.keys()].filter(composition) };
  return { ...result, entry, files: sources(p, tree, entry) };
}

/** The project settings belong to the branch's base. Every TSX import must be in the pinned tree. */
export function branchSource(p: Project, branch: string, version: string, entry: string) {
  if (!branch || !version) throw new Error('The branch and its full version are required');
  const source = readBranch(p, branch, version, entry);
  if (!('files' in source)) throw new Error('Missing branch composition');
  const files = source.files;
  return (rel: string): string => {
    if (rel === 'moga.json') return JSON.stringify(history.show(p, source.base, rel));
    if (!Object.hasOwn(files, rel)) throw new Error('Branch file not found: ' + rel);
    return files[rel]!;
  };
}

// Every object reaches disk before a head referring to it. A failed rename leaves the old head intact.
function publish(file: string, text: string, beforeRename?: () => void) {
  const tmp = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, text, { flag: 'wx', flush: true });
  try {
    beforeRename?.();
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function write<T>(p: Project, run: () => T) {
  mayWrite(p);
  local(p, 'lock');
  local(p, 'written');
  return history.exclusive(p, run);
}

export function forkBranch(p: Project, branch: string, base: string) {
  return write(p, () => {
    const file = record(p, branch);
    if (fs.existsSync(file)) throw new Error(`Project branch "${branch}" already exists`);
    const b = { branch, base, edits: [] };
    sources(p, resolve(p, b).tree);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    publish(file, JSON.stringify(b));
    return { branch, base, head: base };
  });
}

export function setBranchAttr(p: Project, branch: string, expected: string, change: Change) {
  return write(p, () => {
    const b = load(p, branch);
    const { tree, head } = resolve(p, b);
    if (head !== expected) throw new Error(`Branch "${branch}" moved to ${head}. Read it with read_branch before editing again.`);
    const { path: rel, element, attr, value } = change;
    const text = sources(p, tree, rel)[rel]!;
    const result = setAttr(parseTsx(text), element, attr, value);
    if (!result.ok) throw new Error(result.why);
    const next = printTree(result.tree);
    if (printTree(parseTsx(next)) !== next) throw new Error('Invalid TSX attribute value');
    const digest = hash(next);
    if (digest === tree.get(rel)!.hash) return { branch, base: b.base, head };
    const file = local(p, 'branches', 'objects', digest);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) bytes(file, digest, rel);
    else publish(file, next);
    const edit = { path: rel, hash: digest };
    b.edits.push(edit);
    publish(record(p, branch), JSON.stringify(b));
    return { branch, base: b.base, head: successor(head, edit) };
  });
}

const changed = ({ tree, base }: ReturnType<typeof resolve>) => [...tree].filter(([rel, obj]) => obj.edited && obj.hash !== base[rel]).map(([rel]) => rel);

export function listBranches(p: Project, name?: string) {
  const dir = local(p, 'branches');
  if (!fs.existsSync(dir)) return { branches: [] };
  const entry = name === undefined ? undefined : `compositions/${name}.tsx`;
  if (entry !== undefined && !composition(entry)) throw new Error('Expected a composition name');
  const branches = [];
  for (const file of fs.readdirSync(dir)) {
    if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
    const b = decode(local(p, 'branches', file));
    const state = resolve(p, b);
    const paths = changed(state);
    if (entry !== undefined) {
      if (!state.tree.has(entry) || !paths.length) continue;
      const files = sources(p, state.tree, entry);
      if (!paths.some((rel) => Object.hasOwn(files, rel))) continue;
    }
    branches.push({ branch: b.branch, base: b.base, head: state.head, paths });
  }
  return { branches: branches.sort((a, b) => a.branch.localeCompare(b.branch)) };
}

// The registry holds the project lock and records this operation as one edit. Publish only a single
// file so a failed rename can never leave half of a branch in the project.
export async function adoptBranch(p: Project, branch: string, expected: string, name: string) {
  const entry = `compositions/${name}.tsx`;
  const state = resolve(p, load(p, branch));
  if (state.head !== expected) throw new Error('The branch moved. Compare its latest version before using it.');
  const paths = changed(state);
  if (paths.length !== 1) throw new Error('Choose a branch that changes exactly one TSX file');
  const rel = paths[0]!;
  const files = sources(p, state.tree, entry);
  if (!Object.hasOwn(files, rel)) throw new Error('The changed file is outside the reviewed composition');
  const config = state.base['moga.json'];
  if (!config || !/^[a-f0-9]{64}$/.test(config)) throw new Error('Missing base project settings');
  files['moga.json'] = bytes(local(p, 'objects', config), config, 'moga.json');
  const result = await compileTsxSources(entry, files);
  const error = result.diagnostics.find((d) => d.severity === 'error');
  if (!result.composition || error) throw new Error(`Cannot compile branch composition: ${error?.message ?? entry}`);

  // An editor can change even an uncommitted dependency. Check actual bytes after the compiler awaits.
  const dependencies = Object.keys(files).map((path) => {
    const file = checkedPath(p, ...path.split('/'));
    noteRead(file);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() || hash(fs.readFileSync(file)) !== state.base[path])
      throw new Error(`${path} changed since the branch started. Compare again from the current project.`);
    return file;
  });
  const file = checkedPath(p, ...rel.split('/'));
  publish(file, files[rel]!, () => dependencies.forEach(checkWrite));
  noteWrite(file);
  for (const notify of atomicWrites) notify(file);
  return { branch, head: state.head, paths };
}
