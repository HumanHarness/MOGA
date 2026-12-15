// A portable branch starts with the tracked TSX and settings at its base. Thereafter each record
// names its predecessor and one replacement. The filename hashes the exact text, including for JSON.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sourcePackageFile } from '../core/source-package-file.ts';
import { get } from './history.ts';
import { Project } from './project.ts';
import { atomicWrites } from './write-atomic.ts';

export type PackagePins = Record<string, { hashes: Record<string, string>; sources: string[] }>;
export type Root = { branch: string; base: string; tree: Record<string, string>; packages?: PackagePins };
export type Edit = { path: string; hash: string };
export type Step = Edit & { parent: string };
export type BranchRecord = Root | Step;
export const hash = (bytes: string | Buffer) => crypto.createHash('sha256').update(bytes).digest('hex');
const digest = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const part = (s: string) => s && !/[\\/:\0]/.test(s) && s !== '.' && s !== '..';
export const trackedTsx = (rel: string) => /^(compositions|components)\/.+\.tsx$/.test(rel) && rel.split('/').every(part);
export const composition = (rel: string) => rel.startsWith('compositions/') && trackedTsx(rel);

// Check each component, even for a path made entirely of known names and validated hashes.
export function checkedPath(dir: string, ...parts: string[]) {
  let file = dir;
  for (const name of parts) {
    if (!part(name)) throw new Error('Invalid project branch path');
    file = path.join(file, name);
    try {
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error('A project branch cannot follow a symbolic link');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return file;
}

function bytes(file: string, id: string, rel: string) {
  if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`Missing branch object for ${rel}`);
  const data = fs.readFileSync(file);
  if (hash(data) !== id) throw new Error(`Hash mismatch for ${rel}`);
  return data.toString('utf8');
}

export function branchText(dir: string, rel: string, id: string, local?: 'base' | 'edit') {
  if (!digest(id)) throw new Error('Invalid branch object hash');
  const file = local
    ? checkedPath(dir, 'history', ...(local === 'edit' ? ['branches'] : []), 'objects', id)
    : checkedPath(dir, '.branches', 'objects', id + '.txt');
  return bytes(file, id, rel);
}

export function publish(file: string, text: string | Uint8Array, beforeRename?: () => void) {
  const tmp = file + '.' + crypto.randomBytes(8).toString('hex') + '.tmp';
  fs.writeFileSync(tmp, text, { flag: 'wx', flush: true });
  try {
    beforeRename?.();
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function put(dir: string, folder: 'records' | 'objects', text: string, id = hash(text)) {
  if (!digest(id) || hash(text) !== id) throw new Error('Invalid branch object');
  const file = checkedPath(dir, '.branches', folder, id + (folder === 'records' ? '.json' : '.txt'));
  if (fs.existsSync(file)) bytes(file, id, file);
  else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    publish(file, text);
    for (const notify of atomicWrites) notify(file);
  }
  return id;
}

/** Feedback and branches keep the same exact sources, without making feedback a branch. */
export function saveSource(dir: string, text: string) {
  return put(dir, 'objects', text);
}

function validate(r: BranchRecord) {
  if (r && typeof r === 'object' && 'branch' in r) {
    if (
      typeof r.branch !== 'string' ||
      Array.from(r.branch).length > 120 ||
      !/^\S(?:.*\S)?$/.test(r.branch) ||
      typeof r.base !== 'string' ||
      !/^[a-z0-9]+$/.test(r.base) ||
      digest(r.base)
    )
      throw new Error('Invalid project branch record');
    if (!digest(r.tree?.['moga.json'])) throw new Error('Missing base project settings');
    for (const [name, id] of Object.entries(r.tree))
      if ((name !== 'moga.json' && !trackedTsx(name)) || !digest(id)) throw new Error('Invalid branch base tree');
    for (const [name, pin] of Object.entries(r.packages ?? {})) {
      if (!pin || !Array.isArray(pin.sources) || !pin.hashes) throw new Error('Invalid branch package');
      for (const [file, id] of Object.entries(pin.hashes))
        if (!digest(id) || sourcePackageFile('packages/' + name + '/' + file)?.name !== name) throw new Error('Invalid branch package file');
      for (const key of pin.sources)
        if (typeof key !== 'string' || !key.endsWith('.tsx') || !digest(pin.hashes[key])) throw new Error('Invalid branch package source');
    }
  } else if (!r || !digest(r.parent) || typeof r.path !== 'string' || !composition(r.path) || !digest(r.hash)) throw new Error('Invalid branch composition');
}

export function baseRecord(p: Project, branch: string, base: string): Root {
  checkedPath(p.dir, 'history', 'commits.jsonl');
  const c = get(p, base);
  if (c.id !== base) throw new Error('Supply the full base commit from history');
  const tree = Object.fromEntries(
    Object.keys(c.tree)
      .sort()
      .filter((k) => k === 'moga.json' || trackedTsx(k))
      .map((k) => [k, c.tree[k]!]),
  );
  const root = { branch, base, tree };
  validate(root);
  return root;
}

function copyBase(dir: string, root: Root) {
  for (const [rel, id] of Object.entries(root.tree)) put(dir, 'objects', branchText(dir, rel, id, 'base'), id);
}
function* packageSources(root: Root) {
  for (const [name, pin] of Object.entries(root.packages ?? {}))
    for (const key of pin.sources) yield { rel: 'packages/' + name + '/' + key, id: pin.hashes[key]! };
}
export function saveBase(dir: string, root: Root, files: Record<string, string>) {
  copyBase(dir, root);
  for (const { rel, id } of packageSources(root)) put(dir, 'objects', files[rel]!, id);
  put(dir, 'records', JSON.stringify(root));
}

export function saveStep(dir: string, step: Step, text: string) {
  put(dir, 'objects', text, step.hash);
  put(dir, 'records', JSON.stringify(step));
}

const names = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^[a-f0-9]{64}\.json$/.test(f)) : []);

// Keep the old local files. A marker for their exact contents lets an interrupted migration resume,
// and a write from an old client creates a fresh line of work even if it reuses the same name.
function* legacy(dir: string) {
  for (const file of names(checkedPath(dir, 'history', 'branches'))) {
    const raw = fs.readFileSync(checkedPath(dir, 'history', 'branches', file), 'utf8');
    const marker = checkedPath(dir, 'history', 'branches', hash(raw) + '.migrated');
    if (fs.existsSync(marker)) continue;
    const { branch, base, edits } = JSON.parse(raw) as { branch: string; base: string; edits: Edit[] };
    if (typeof branch !== 'string' || file !== hash(branch) + '.json' || typeof base !== 'string' || !Array.isArray(edits))
      throw new Error('Invalid project branch record');
    const root = baseRecord(new Project(dir), branch, base);
    let parent = hash(JSON.stringify(root));
    const steps = edits.map(({ path, hash: id }) => {
      const step = { parent, path, hash: id };
      validate(step);
      if (!Object.hasOwn(root.tree, path)) throw new Error('Invalid branch composition');
      parent = hash(JSON.stringify(step));
      return step;
    });
    yield { root, steps, marker };
  }
}

export function materializeBranches(dir: string): void {
  const pending = [...legacy(dir)];
  // Verify and stage every object before exposing a single record. A lost local edit must
  // not advertise its base as the branch's head to a remote reader.
  for (const { root, steps } of pending) {
    copyBase(dir, root);
    for (const step of steps) put(dir, 'objects', branchText(dir, step.path, step.hash, 'edit'), step.hash);
  }
  for (const { root, steps, marker } of pending) {
    for (const record of [root, ...steps]) put(dir, 'records', JSON.stringify(record));
    publish(marker, '1');
  }
}

function readRecord(dir: string, file: string): BranchRecord {
  const record: BranchRecord = JSON.parse(bytes(checkedPath(dir, '.branches', 'records', file), file.slice(0, -5), file));
  validate(record);
  return record;
}

/** Before saving, every branch in the snapshot must have its parent records and the source bytes it names.
 * A pull skips this check so it can restore a file missing from this copy. */
export function checkBranchSnapshot(dir: string, files: Record<string, unknown>) {
  const need = (rel: string) => {
    if (!Object.hasOwn(files, rel)) throw new Error(`Missing branch dependency: ${rel}`);
  };
  for (const rel of Object.keys(files)) {
    if (!rel.startsWith('.branches/records/')) continue;
    const record = readRecord(dir, path.basename(rel));
    if ('branch' in record) {
      for (const { id } of packageSources(record)) need(`.branches/objects/${id}.txt`);
      for (const id of Object.values(record.tree)) need(`.branches/objects/${id}.txt`);
    } else {
      need(`.branches/records/${record.parent}.json`);
      need(`.branches/objects/${record.hash}.txt`);
    }
  }
}

// A read-only visit never has to migrate a project. Prefer a portable record if already published.
export function branchRecords(dir: string) {
  const records = new Map<string, { record: BranchRecord; local: boolean }>();
  for (const { root, steps } of legacy(dir)) for (const record of [root, ...steps]) records.set(hash(JSON.stringify(record)), { record, local: true });
  for (const file of names(checkedPath(dir, '.branches', 'records'))) {
    records.set(file.slice(0, -5), { record: readRecord(dir, file), local: false });
  }
  return records;
}
