// Packages (FR1.2): a project's own component packed into one file anyone can import into another project, from a
// file, a web address or (later) the online library. A package is one version that never changes: its name, version
// and content hash belong together.
//   <name>-<version>.mogapkg  a zip:
//     moga-package.json       { format: 1, kind: "component", name, version, tag, title, description, license,
//                               files: { "<path in the component's folder>": "<sha256 hex>" }, hash: "sha256-<hex>" }
//     component/<path>        the component's folder as it was packed (component.tsx, schema.json, its own modules)
// Importing copies the folder into components/<tag>/ and records it in moga.json "packages":
//   { "<tag>": { name, version, hash, url? } }
// so the project never reads the package again: renders and previews stay offline, and a newer version or a package
// taken down changes nothing already made. A folder whose files no longer hash to its record has been changed here
// (modified: it is the project's own from then on, and importing over it needs replace).
// A package must build alone: it may import its own files, nothing from the project it came from, so it draws the same
// in every project it goes to.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { checkSchema, checkTag, componentFiles, componentsDir, moduleCode, SOURCES } from './components.ts';
import type { Project } from './project.ts';

export const EXT = '.mogapkg';
const MANIFEST = 'moga-package.json';
const PREFIX = 'component/';
/** Big enough for a component with its own modules and a few pictures, small enough to read in one go. */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 200;
const NAME = /^(@[a-z0-9][a-z0-9-]{0,38}\/)?[a-z0-9][a-z0-9-]{0,63}$/;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?$/;

export type Manifest = {
  format: 1;
  kind: 'component';
  /** lowercase, with an optional @scope/: @m3e/shape-morph */
  name: string;
  /** semver: 1.2.0 */
  version: string;
  /** The tag it was packed as, and is imported as unless asked otherwise. */
  tag: string;
  title: string;
  description: string;
  license: string;
  /** Each file in the component's folder, by its path there, with the sha256 of its bytes. */
  files: Record<string, string>;
  /** sha256 of every path and file hash together (contentHash): the one value that names this content. */
  hash: string;
};
/** What moga.json "packages" keeps for each imported component, by the tag it lives under. */
export type PackageRecord = { name: string; version: string; hash: string; url?: string };

const sha = (b: Uint8Array | string) => crypto.createHash('sha256').update(b).digest('hex');

/** The hash of a set of files: their paths and the hashes of their bytes, in path order. Packing and checking a
 * folder here use the same function, so an unchanged folder hashes to its package's hash. */
export function contentHash(files: Record<string, string>): string {
  const lines = Object.keys(files)
    .sort()
    .map((p) => `${p}\0${files[p]}\n`)
    .join('');
  return 'sha256-' + sha(lines);
}

/** A component folder's files (no dot files, no node_modules), by their path inside it. */
function folderFiles(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) out[path.relative(dir, f).split(path.sep).join('/')] = new Uint8Array(fs.readFileSync(f));
    }
  };
  walk(dir);
  return out;
}

const hashesOf = (files: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, sha(b)]));

/** Builds a component's files alone, in an empty project, so an import of the project it came from is caught. */
function buildsAlone(tag: string, files: Record<string, Uint8Array>): void {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pkg-'));
  try {
    fs.writeFileSync(path.join(tmp, 'moga.json'), '{}\n');
    for (const [rel, b] of Object.entries(files)) {
      const f = path.join(tmp, 'components', tag, ...rel.split('/'));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, b);
    }
    try {
      moduleCode(tmp, tag);
    } catch (e) {
      throw new Error(
        `${(e as Error).message.replace(/^[^:]+: /, `${tag}: `)} (a package must build on its own: it may import its own files, not the project's packages)`,
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export type PackOptions = { name?: string; version: string; title?: string; description?: string; license?: string };

/** Packs components/<tag>/ into one package (its bytes and manifest), checked first: it has a source and a schema, and
 * it builds without the project around it. */
export function packComponent(projectDir: string, tag: string, o: PackOptions): { bytes: Uint8Array; manifest: Manifest } {
  const f = componentFiles(projectDir, tag);
  if (!fs.existsSync(f.dir)) throw new Error(`component "${tag}" does not exist (list_components lists them)`);
  if (!f.name) throw new Error(`${tag}: no ${SOURCES.join(', ')}`);
  if (!fs.existsSync(f.schema)) throw new Error(`${tag}: no schema.json`);
  const schema = checkSchema(tag, JSON.parse(fs.readFileSync(f.schema, 'utf8')));
  const name = o.name ?? tag;
  if (!NAME.test(name)) throw new Error(`invalid package name "${name}": lowercase letters, digits and -, with an optional @scope/ (e.g. @acme/price-ticker)`);
  if (!VERSION.test(o.version || '')) throw new Error(`invalid version "${o.version}": use major.minor.patch, e.g. 1.0.0`);
  const files = folderFiles(f.dir);
  const count = Object.keys(files).length;
  const size = Object.values(files).reduce((n, b) => n + b.length, 0);
  if (count > MAX_FILES) throw new Error(`${tag}: ${count} files; a package holds at most ${MAX_FILES}`);
  if (size > MAX_BYTES) throw new Error(`${tag}: ${(size / 1048576).toFixed(1)} MB; a package holds at most ${MAX_BYTES / 1048576} MB`);
  buildsAlone(tag, files);
  const hashes = hashesOf(files);
  const manifest: Manifest = {
    format: 1,
    kind: 'component',
    name,
    version: o.version,
    tag,
    title: o.title ?? schema.title,
    description: o.description ?? schema.description,
    license: o.license ?? 'MIT',
    files: hashes,
    hash: contentHash(hashes),
  };
  const entries: Record<string, Uint8Array> = { [MANIFEST]: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n') };
  for (const rel of Object.keys(files).sort()) entries[PREFIX + rel] = files[rel];
  // the same folder always packs to the same bytes
  return { bytes: zipSync(entries, { level: 6, mtime: new Date(1980, 0, 2) }), manifest };
}

/** The file name a package is written as: @acme/price-ticker 1.0.0 → acme-price-ticker-1.0.0.mogapkg */
export const fileName = (m: Pick<Manifest, 'name' | 'version'>) => `${m.name.replace(/^@/, '').replace('/', '-')}-${m.version}${EXT}`;

/** Reads a package and checks it is whole and what it says: every file listed, none added, each hash and the
 * content hash as written. Anything else is refused before a byte reaches a project. */
export function readPackage(bytes: Uint8Array): { manifest: Manifest; files: Record<string, Uint8Array> } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error('not a MOGA package: it is not a zip file');
  }
  const raw = entries[MANIFEST];
  if (!raw) throw new Error(`not a MOGA package: it has no ${MANIFEST}`);
  let m: Manifest;
  try {
    m = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error(`not a MOGA package: ${MANIFEST} is not JSON`);
  }
  if (m.format !== 1) throw new Error(`this package is format ${JSON.stringify(m.format)}; this MOGA reads format 1 (update MOGA)`);
  if (m.kind !== 'component') throw new Error(`this package holds a ${JSON.stringify(m.kind)}; this MOGA imports components`);
  if (!NAME.test(m.name || '') || !VERSION.test(m.version || '')) throw new Error('the package has no valid name and version');
  checkTag(m.tag);
  if (!m.files || typeof m.files !== 'object') throw new Error('the package lists no files');
  const files: Record<string, Uint8Array> = {};
  for (const [key, b] of Object.entries(entries)) {
    if (key === MANIFEST || key.endsWith('/')) continue;
    if (!key.startsWith(PREFIX)) throw new Error(`the package holds a file outside its component: ${key}`);
    const rel = key.slice(PREFIX.length);
    if (!rel || rel.startsWith('/') || rel.split('/').some((s) => s === '..' || s === '' || s.startsWith('.')) || rel.includes('\\'))
      throw new Error(`the package holds a file with an unsafe path: ${key}`);
    if (!(rel in m.files)) throw new Error(`the package holds ${rel}, which its manifest does not list`);
    if (sha(b) !== m.files[rel]) throw new Error(`${rel} is not the file the package was made with (its hash differs)`);
    files[rel] = b;
  }
  for (const rel of Object.keys(m.files)) if (!files[rel]) throw new Error(`the package lists ${rel} but does not hold it`);
  if (contentHash(m.files) !== m.hash) throw new Error('the package hash does not match its files');
  if (!SOURCES.some((s) => files[s])) throw new Error(`the package has no ${SOURCES.join(', ')}`);
  if (!files['schema.json']) throw new Error('the package has no schema.json');
  return { manifest: m, files };
}

/** The packages recorded in moga.json, by tag. */
export const records = (p: Project): Record<string, PackageRecord> =>
  ((p.config as { packages?: Record<string, PackageRecord> }).packages ?? {}) as Record<string, PackageRecord>;

/** Writes one record into moga.json (undefined: removes it), keeping everything else there as it was. */
function setRecord(p: Project, tag: string, rec: PackageRecord | undefined): void {
  const file = path.join(p.dir, 'moga.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const all = { ...json.packages };
  if (rec) all[tag] = rec;
  else delete all[tag];
  if (Object.keys(all).length) json.packages = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)));
  else delete json.packages;
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  (p.config as { packages?: unknown }).packages = json.packages;
}

/** The hash of what is in components/<tag>/ now (contentHash), or null when the folder is gone. */
export function folderHash(projectDir: string, tag: string): string | null {
  const dir = path.join(componentsDir(projectDir), tag);
  return fs.existsSync(dir) ? contentHash(hashesOf(folderFiles(dir))) : null;
}

export type PackageStatus = PackageRecord & { tag: string; modified: boolean; missing: boolean };

/** Every imported package: what it is and whether it was changed here since (modified) or its folder is gone (missing). */
export function packageStatus(p: Project): PackageStatus[] {
  return Object.entries(records(p)).map(([tag, r]) => {
    const now = folderHash(p.dir, tag);
    return { tag, ...r, modified: now !== null && now !== r.hash, missing: now === null };
  });
}

export type ImportResult = {
  tag: string;
  name: string;
  version: string;
  hash: string;
  files: string[];
  /** Already here, the same: nothing was written. */
  already?: boolean;
  /** Another version of the same package was replaced. */
  replaced?: { version: string; modified: boolean };
};

/**
 * Copies a package into components/<as or its tag>/ and records it. The tag must be free, or hold this same package:
 * the same content is left as it is (already), another version of it replaces the old one when that was not changed
 * here (a changed one, or another component under that tag, needs replace, or a different as).
 */
export function importPackage(p: Project, bytes: Uint8Array, o: { as?: string; replace?: boolean; url?: string } = {}): ImportResult {
  const { manifest: m, files } = readPackage(bytes);
  const tag = o.as ?? m.tag;
  checkTag(tag);
  const dir = path.join(componentsDir(p.dir), tag);
  const rec = records(p)[tag];
  const base = { tag, name: m.name, version: m.version, hash: m.hash, files: Object.keys(files).map((f) => `components/${tag}/${f}`) };
  let replaced: ImportResult['replaced'];
  if (fs.existsSync(dir)) {
    const now = folderHash(p.dir, tag);
    if (rec && now === m.hash) {
      if (rec.version !== m.version || rec.name !== m.name) setRecord(p, tag, { ...rec, name: m.name, version: m.version, hash: m.hash });
      return { ...base, already: true };
    }
    const modified = !rec || now !== rec.hash;
    const same = rec?.name === m.name;
    if (!o.replace && (!same || modified))
      throw new Error(
        !rec
          ? `a component "${tag}" is already here and is the project's own; import with as: <another-tag>, or replace: true to overwrite it`
          : !same
            ? `components/${tag}/ holds ${rec.name}; import with as: <another-tag>, or replace: true to overwrite it`
            : `components/${tag}/ was changed here since ${rec.name}@${rec.version} was imported; import with as: <another-tag> to keep both, or replace: true to drop the changes`,
      );
    if (rec) replaced = { version: rec.version, modified };
  }
  // write beside, check it builds there, then swap, so a failure leaves the folder as it was
  const next = `${dir}.importing-${process.pid}`;
  const prev = `${dir}.previous-${process.pid}`;
  fs.rmSync(next, { recursive: true, force: true });
  for (const [rel, b] of Object.entries(files)) {
    const f = path.join(next, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, b);
  }
  const had = fs.existsSync(dir);
  if (had) fs.renameSync(dir, prev);
  fs.renameSync(next, dir);
  try {
    checkSchema(tag, JSON.parse(fs.readFileSync(path.join(dir, 'schema.json'), 'utf8')));
    moduleCode(p.dir, tag);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    if (had) fs.renameSync(prev, dir);
    throw e;
  }
  if (had) fs.rmSync(prev, { recursive: true, force: true });
  setRecord(p, tag, { name: m.name, version: m.version, hash: m.hash, ...(o.url ? { url: o.url } : {}) });
  return { ...base, ...(replaced ? { replaced } : {}) };
}

/** A package from a web address: https anywhere, http only on this computer (a local server while testing). */
export async function fetchPackage(url: string): Promise<Uint8Array> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`not a web address: ${url}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('a package is fetched over https');
  const res = await fetch(u, { headers: { 'user-agent': 'moga' } });
  if (!res.ok) throw new Error(`could not fetch the package: ${res.status} ${res.statusText}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES * 2) throw new Error('the package is too large');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES * 2) throw new Error('the package is too large');
  return bytes;
}
