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
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zipSync } from 'fflate';
import { checkSchema, componentFiles, componentsDir, moduleCode, SOURCES } from './components.ts';
import {
  checkFileType,
  checkTag,
  contentHash,
  MANIFEST,
  checkDescribed,
  checkLicense,
  MAX_BYTES,
  MAX_FILES,
  NAME,
  PREFIX,
  PREVIEW,
  PREVIEWS,
  readAny,
  readPackage,
  sha,
  VERSION,
  type Manifest,
  type Described,
} from './package-format.ts';

import type { Project } from './project.ts';
import { tag as tagItems } from './organize.ts';
import { describeImported } from './item-tags.ts';
import { normaliseTags } from './tags.ts';
import { download, type Download } from './download.ts';
import { jsonText, sortedKeys } from '../core/json-tables.ts';
import { writeFileAtomic } from './write-atomic.ts';

export { contentHash, EXT, fileName, readPackage, type Manifest } from './package-format.ts';

/** What moga.json "packages" keeps for each imported component, by the tag it lives under. */
export type PackageRecord = {
  name: string;
  version: string;
  /** what was published: which package this is */
  hash: string;
  /** the copy here as MOGA wrote it, where that is not what was published: its components in today's format */
  written?: string;
  url?: string;
};

/** A component folder's files (no dot files, no node_modules), by their path inside it. */
export function folderFiles(dir: string): Record<string, Uint8Array> {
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

export const hashesOf = (files: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, sha(b)]));

/** Builds a component's files alone, in an empty project, so an import of the project it came from is caught. */
export function buildsAlone(tag: string, files: Record<string, Uint8Array>): void {
  // the web version's file system starts without one
  fs.mkdirSync(os.tmpdir(), { recursive: true });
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

export type PackOptions = {
  name?: string;
  version: string;
  title?: string;
  description?: string;
  license?: string;
  /** What the Marketplace finds it by (tags.ts). */
  tags?: string[];
  /** What it shows, as describe said it. */
  described?: Described;
  /** Standalone covers, light.png and dark.png: shown on its card, outside the hash. */
  previews?: Record<string, Uint8Array>;
};

/** Packs components/<tag>/ into one package (its bytes and manifest), checked first: it has a source and a schema, and
 * it builds without the project around it. */
export function packComponent(projectDir: string, tag: string, o: PackOptions): { bytes: Uint8Array; manifest: Manifest } {
  const f = componentFiles(projectDir, tag);
  if (!fs.existsSync(f.dir)) throw new Error(`component "${tag}" does not exist (search kind component lists them)`);
  if (!f.name) throw new Error(`${tag}: no ${SOURCES.join(', ')}`);
  if (!fs.existsSync(f.schema)) throw new Error(`${tag}: no schema.json`);
  const schema = checkSchema(tag, JSON.parse(fs.readFileSync(f.schema, 'utf8')));
  const name = o.name ?? tag;
  if (!NAME.test(name)) throw new Error(`invalid package name "${name}": lowercase letters, digits and -, with an optional @scope/ (e.g. @acme/price-ticker)`);
  if (!VERSION.test(o.version || '')) throw new Error(`invalid version "${o.version}": use major.minor.patch, e.g. 1.0.0`);
  const files = folderFiles(f.dir);
  for (const rel of Object.keys(files)) checkFileType(`${tag}/${rel}`);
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
    license: checkLicense(o.license ?? 'MIT'),
    ...(normaliseTags(o.tags).length ? { tags: normaliseTags(o.tags) } : {}),
    ...(checkDescribed(o.described) ? { described: checkDescribed(o.described) } : {}),
    files: hashes,
    hash: contentHash(hashes),
  };
  const entries: Record<string, Uint8Array> = { [MANIFEST]: new TextEncoder().encode(JSON.stringify(manifest, null, 2) + '\n') };
  for (const rel of Object.keys(files).sort()) entries[PREFIX + rel] = files[rel];
  for (const [name, b] of Object.entries(o.previews ?? {})) {
    if (!PREVIEWS.includes(name)) throw new Error(`unknown preview ${name}: give ${PREVIEWS.join(' and ')}`);
    entries[PREVIEW + name] = b;
  }
  // the same folder always packs to the same bytes
  return { bytes: zipSync(entries, { level: 6, mtime: new Date(1980, 0, 2) }), manifest };
}

/** The component packages recorded in moga.json, by tag (a source package's record is under its name, which starts
 * with @, as a tag never does: source-packages.ts). */
export const records = (p: Project): Record<string, PackageRecord> =>
  Object.fromEntries(Object.entries((p.config as { packages?: Record<string, PackageRecord> }).packages ?? {}).filter(([k]) => !k.startsWith('@')));

/** Writes one record into moga.json (undefined: removes it), keeping everything else there as it was. */
export function setRecord(p: Project, tag: string, rec: PackageRecord | undefined): void {
  const file = path.join(p.dir, 'moga.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const all = { ...json.packages };
  if (rec) all[tag] = rec;
  else delete all[tag];
  if (Object.keys(all).length) json.packages = sortedKeys(all);
  else delete json.packages;
  writeFileAtomic(file, jsonText('moga.json', json));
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
  // Undo can leave the empty directory. Any remaining entry still gets the normal overwrite protection.
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    const now = folderHash(p.dir, tag);
    if (rec && now === m.hash) {
      // the files are this package's: a record that says otherwise (another version, or a hash from before the files
      // last changed) is put right, so the copy no longer reads as changed here
      if (rec.version !== m.version || rec.name !== m.name || rec.hash !== m.hash)
        setRecord(p, tag, { ...rec, name: m.name, version: m.version, hash: m.hash });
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
  // its tags come with it, beside any it had here
  if (m.tags?.length) tagItems(p, [{ kind: 'component', name: tag }], { add: m.tags });
  describeImported(p, { kind: 'component', name: tag }, m.described);
  setRecord(p, tag, { name: m.name, version: m.version, hash: m.hash, ...(o.url ? { url: o.url } : {}) });
  return { ...base, ...(replaced ? { replaced } : {}) };
}

/** A package from a web address: https anywhere, http only on this computer (a local server while testing). Downloaded
 * as every download is (download.ts) and checked whole (every file's hash and the package hash) before it is handed on. */
export async function fetchPackage(url: string, o: { project?: string; onProgress?: (d: Download) => void; signal?: AbortSignal } = {}): Promise<Uint8Array> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`not a web address: ${url}`);
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('a package is fetched over https');
  return download(u.href, { label: path.basename(u.pathname) || u.host, maxBytes: MAX_BYTES * 2, check: (b) => void readAny(b), ...o });
}
