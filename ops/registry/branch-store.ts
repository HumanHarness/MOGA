// FR6.2. A branch is a path through the project's immutable records. The public version is
// still derived from the preceding version and the change, independent of the branch name.
import fs from 'node:fs';
import path from 'node:path';
import { sourcePackageFile } from '../../core/source-package-file.ts';
import { packageReader, type PackageSource } from '../branch-packages.ts';
import { setAttr } from '../../core/tsx-attr.ts';
import { printTree } from '../../core/tsx-tree.ts';
import { formatFile, parseFile } from '../../core/sync-patch.ts';
import * as history from '../history.ts';
import { checkWrite, noteRead, noteWrite } from '../disk-guard.ts';
import { compileTsxSources } from '../tsx-compile.ts';
import { atomicWrites } from '../write-atomic.ts';
import { mayWrite } from '../live-sync.ts';
import type { Project } from '../project.ts';
import { parseTsx } from '../tsx-parse.ts';
import {
  baseRecord,
  branchRecords,
  branchText,
  checkedPath,
  composition,
  hash,
  materializeBranches,
  publish,
  saveBase,
  saveStep,
  trackedTsx,
  type Root,
  type PackagePins,
  type Edit,
} from '../branch-migrate.ts';
import { coded, refused } from '../../core/error-code.ts';

type Change = { path: string; element: string; attr: string; value: string | null };
const successor = (head: string, e: Edit) => hash(JSON.stringify([head, e.path, e.hash]));
type Line = {
  branch: string;
  root: Root;
  local: boolean;
  edits: (Edit & { local: boolean })[];
  id: string;
  head: string;
  versions: string[];
  splits: string[];
};

// Two offline writers can extend the same record. The smallest child id inherits its name.
// Other children keep a name tied to the split, independent of arrival order or later edits.
function lines(p: Project) {
  const records = branchRecords(p.dir);
  const ids = [...records.keys()].sort();
  const first = new Map<string, string>();
  const roots = new Set<string>();
  const names = new Set<string>();
  for (const id of ids) {
    const { record: r } = records.get(id)!;
    const key = 'branch' in r ? 'name:' + r.branch : r.parent;
    if ('branch' in r) {
      const pin = JSON.stringify([r.branch, r.base]);
      if (roots.has(pin)) throw new Error('Ambiguous project branch base');
      roots.add(pin);
      names.add(r.branch);
    } else if (!records.has(r.parent)) throw new Error('Missing project branch parent');
    if (!first.has(key)) first.set(key, id);
  }
  const result: Line[] = [];
  for (const leaf of ids) {
    if (first.has(leaf)) continue;
    const edits: Line['edits'] = [];
    let id = leaf;
    const splits: string[] = [];
    for (;;) {
      const { record: r, local } = records.get(id)!;
      const key = 'branch' in r ? 'name:' + r.branch : r.parent;
      if (first.get(key) !== id) splits.push(id);
      if ('branch' in r) {
        const versions = [r.base];
        for (const e of edits.reverse()) {
          if (!Object.hasOwn(r.tree, e.path)) throw new Error('Invalid branch composition');
          versions.push(successor(versions.at(-1)!, e));
        }
        let branch = r.branch;
        const split = splits[0];
        if (split) {
          // Leave space for the suffix in the operation's 120-character name.
          const prefix = Array.from(branch).slice(0, 50).join('');
          branch = prefix + ' · ' + split.slice(0, 12);
          for (let n = 2; names.has(branch); n++) branch = prefix + ' · ' + hash(split + ':' + n).slice(0, 12);
          names.add(branch);
        }
        result.push({ branch, root: r, local, edits, id: leaf, head: versions.at(-1)!, versions, splits });
        break;
      }
      edits.push({ ...r, local });
      id = r.parent;
    }
  }
  return result;
}

function load(p: Project, branch: string, version?: string): Line {
  const all = lines(p);
  const current = all.find((b) => b.branch === branch);
  if (!current) throw coded('branch/unknown', { branch }, `Unknown project branch "${branch}"`);
  if (version === undefined || current.versions.includes(version)) return current;
  // A reference saved before concurrent edits met still uses the original name.
  // A generated name belongs only to the descendants of its split, including later forks.
  const split = current.splits[0];
  const pinned = all.find((b) => (split ? b.splits.includes(split) : b.root.branch === branch) && b.versions.includes(version));
  if (!pinned) throw new Error(`Branch "${branch}" does not retain version ${version}`);
  return pinned;
}

type ObjectRef = { hash: string; local?: 'base' | 'edit' };
function baseTree(root: Root, local: boolean) {
  return new Map<string, ObjectRef>(Object.entries(root.tree).map(([rel, hash]) => [rel, { hash, local: local ? 'base' : undefined }]));
}
function resolve(b: Line, version = b.head) {
  const tree = baseTree(b.root, b.local);
  for (const e of b.edits.slice(0, b.versions.indexOf(version))) tree.set(e.path, { hash: e.hash, local: e.local ? 'edit' : undefined });
  return { ...b, tree, base: b.root.tree };
}
function settings(p: Project, state: ReturnType<typeof resolve>) {
  return branchText(p.dir, 'moga.json', state.base['moga.json']!, state.local ? 'base' : undefined);
}

// Resolve imports against the same immutable tree. A working file, even one with the right name,
// cannot fill a gap in project history. Only a composition can be requested directly.
function sources(p: Project, tree: ReturnType<typeof resolve>['tree'], packages: PackageSource, entry?: string) {
  const config = tree.get('moga.json')!;
  const fromPackage = packageReader(p.dir, branchText(p.dir, 'moga.json', config.hash, config.local), packages);
  const files: Record<string, string> = {};
  const visiting = new Set<string>();
  const visit = (rel: string) => {
    if (visiting.has(rel)) throw new Error(`Circular branch import: ${rel}`);
    if (Object.hasOwn(files, rel)) return;
    const obj = tree.get(rel);
    const pack = sourcePackageFile(rel);
    if (!pack && (!obj || !trackedTsx(rel))) throw new Error(`Missing tracked TSX dependency: ${rel}`);
    const text = pack ? fromPackage.read(rel) : branchText(p.dir, rel, obj!.hash, obj!.local);
    visiting.add(rel);
    for (const top of parseTsx(text).tops) {
      if (!top.id.startsWith('import:')) continue;
      const spec = top.id.slice('import:'.length);
      if (spec.startsWith('@')) {
        visit('packages/' + spec);
        continue;
      }
      if (!/^\.\.?\//.test(spec)) throw new Error(`Missing tracked TSX dependency: ${spec}`);
      const child = path.posix.join(path.posix.dirname(rel), spec);
      if (pack?.name !== sourcePackageFile(child)?.name) throw new Error('Relative import crosses a package boundary: ' + spec);
      visit(child);
    }
    visiting.delete(rel);
    files[rel] = text;
  };
  if (entry !== undefined) {
    if (!composition(entry)) throw new Error('Expected a tracked compositions/<name>.tsx');
    visit(entry);
  } else for (const rel of tree.keys()) if (composition(rel)) visit(rel);
  // A standalone read needs a project root for named imports. Keep private settings and package URLs out.
  if (Object.keys(fromPackage.used).length) files['moga.json'] = JSON.stringify({ packages: fromPackage.used });
  return files;
}

export function filesAt(p: Project, version: string, entry: string) {
  const root = baseRecord(p, 'review', version);
  return sources(p, baseTree(root, true), { capture: {} }, entry);
}

/** The files of a TSX composition as they were in a version, written under `into` as a project of their own (its
 * translations into `lang` too), for the engine to draw with the media the project has now. */
export function versionFolder(p: Project, version: string, entry: string, into: string, lang?: string) {
  const files: Record<string, string> = { 'moga.json': '{}', ...filesAt(p, version, entry) };
  const words = `locales/${lang}.json`;
  const said = lang && history.get(p, version).tree[words];
  if (said) files[words] = branchText(p.dir, words, said, 'base');
  fs.rmSync(into, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(files)) {
    const file = path.join(into, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return into;
}

function retained(p: Project, state: ReturnType<typeof resolve>, entry: string) {
  return sources(p, state.tree, { retained: state.root.packages ?? {} }, entry);
}

export function readBranch(p: Project, branch: string, version?: string, entry?: string) {
  const state = resolve(load(p, branch, version), version);
  const { tree, head, versions } = state;
  const result = { branch, base: state.root.base, head, versions, version: version ?? head };
  if (entry === undefined) return { ...result, compositions: [...tree.keys()].filter(composition) };
  return { ...result, entry, files: retained(p, state, entry) };
}

/** The project settings belong to the branch's base. Every TSX import must be in the pinned tree. */
export function branchSource(p: Project, branch: string, version: string, entry: string) {
  if (!branch || !version) throw new Error('The branch and its full version are required');
  const state = resolve(load(p, branch, version), version);
  const files = retained(p, state, entry);
  files['moga.json'] = settings(p, state);
  return (rel: string): string => {
    if (!Object.hasOwn(files, rel)) throw new Error('Branch file not found: ' + rel);
    return files[rel]!;
  };
}

function write<T>(p: Project, run: () => T) {
  mayWrite(p);
  checkedPath(p.dir, 'history', 'lock');
  checkedPath(p.dir, 'history', 'written');
  return history.exclusive(p, () => {
    materializeBranches(p.dir);
    return run();
  });
}

export function forkBranch(p: Project, branch: string, base: string) {
  return write(p, () => {
    if (lines(p).some((b) => b.branch === branch)) throw new Error(`Project branch "${branch}" already exists`);
    const root = baseRecord(p, branch, base);
    const capture: PackagePins = {};
    const files = sources(p, baseTree(root, true), { capture });
    if (Object.keys(capture).length) root.packages = capture;
    saveBase(p.dir, root, files);
    return { branch, base, head: base };
  });
}

export function setBranchAttr(p: Project, branch: string, expected: string, change: Change) {
  return write(p, () => {
    const b = load(p, branch);
    const state = resolve(b);
    const { tree, head } = state;
    const base = b.root.base;
    if (head !== expected) throw new Error(`Branch "${branch}" moved to ${head}. Read it with read_branch before editing again.`);
    const { path: rel, element, attr, value } = change;
    const text = retained(p, state, rel)[rel]!;
    const result = setAttr(parseTsx(text), element, attr, value);
    if (!result.ok) throw refused(result);
    const next = printTree(result.tree);
    if (printTree(parseTsx(next)) !== next) throw new Error('Invalid TSX attribute value');
    const digest = hash(next);
    if (digest === tree.get(rel)!.hash) return { branch, base, head };
    const step = { parent: b.id, path: rel, hash: digest };
    saveStep(p.dir, step, next);
    return { branch, base, head: successor(head, step) };
  });
}

const changed = ({ tree, base }: ReturnType<typeof resolve>) => [...tree].filter(([rel, obj]) => obj.hash !== base[rel]).map(([rel]) => rel);

export function listBranches(p: Project, name?: string) {
  const entry = name === undefined ? undefined : `compositions/${name}.tsx`;
  if (entry !== undefined && !composition(entry)) throw new Error('Expected a composition name');
  const branches = [];
  for (const b of lines(p)) {
    const state = resolve(b);
    const paths = changed(state);
    if (entry !== undefined) {
      if (!state.tree.has(entry) || !paths.length) continue;
      const files = retained(p, state, entry);
      if (!paths.some((rel) => Object.hasOwn(files, rel))) continue;
    }
    branches.push({ branch: b.branch, base: b.root.base, head: state.head, paths });
  }
  return { branches: branches.sort((a, b) => a.branch.localeCompare(b.branch)) };
}

// Live sync writes the room's canonical spelling. Accept that exact representation of the
// base as well as its original bytes. Never normalize the working file to excuse another edit.
function matchesBase(p: Project, state: ReturnType<typeof resolve>, rel: string, data: Buffer) {
  const pack = sourcePackageFile(rel);
  if (pack) return hash(data) === state.root.packages?.[pack.name]?.hashes[pack.path];
  const id = state.base[rel]!;
  const actual = hash(data);
  if (actual === id) return true;
  const base = branchText(p.dir, rel, id, state.local ? 'base' : undefined);
  return hash(formatFile(rel, parseFile(rel, base))) === actual;
}

// The registry holds the project lock and records this operation as one edit. Publish only a single
// file so a failed rename can never leave half of a branch in the project.
export async function adoptBranch(p: Project, branch: string, expected: string, name: string) {
  const entry = `compositions/${name}.tsx`;
  const state = resolve(load(p, branch));
  if (state.head !== expected) throw new Error('The branch moved. Compare its latest version before using it.');
  const paths = changed(state);
  if (paths.length !== 1) throw new Error('Choose a branch that changes exactly one TSX file');
  const rel = paths[0]!;
  const files = retained(p, state, entry);
  if (!Object.hasOwn(files, rel)) throw new Error('The changed file is outside the reviewed composition');
  files['moga.json'] = settings(p, state);
  const result = await compileTsxSources(entry, files);
  const error = result.diagnostics.find((d) => d.severity === 'error');
  if (!result.composition || error) throw new Error(`Cannot compile branch composition: ${error?.message ?? entry}`);

  // An editor can change even an uncommitted dependency. Check actual bytes after the compiler awaits.
  if (load(p, branch).head !== expected) throw new Error('The branch moved. Compare its latest version before using it.');
  const dependencies = Object.keys(files).map((path) => {
    const file = checkedPath(p.dir, ...path.split('/'));
    noteRead(file);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile() || !matchesBase(p, state, path, fs.readFileSync(file)))
      throw new Error(`${path} changed since the branch started. Compare again from the current project.`);
    return file;
  });
  const file = checkedPath(p.dir, ...rel.split('/'));
  publish(file, files[rel]!, () => dependencies.forEach(checkWrite));
  noteWrite(file);
  for (const notify of atomicWrites) notify(file);
  return { branch, head: state.head, paths };
}
