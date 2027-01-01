// Source packages (docs/decisions/tsx-format.md#refs): components in the engine's format, kept whole in a project's
// packages/<name>/ and imported there by name (`import Card from '@moga/callouts/arrow-note.tsx'`). The format is in
// package-format.ts (kind "source"). Packing takes a folder's .tsx files and what they read (fonts.css, the files they
// import); importing writes the folder and records it in moga.json "packages" under its name, which a component's tag
// can never be (a tag has no @):
//   { "@moga/callouts": { name, version, hash, url? } }
// The copy is pinned by its hash: a render never fetches it, and a copy changed here is the project's from then on
// (an import over it needs replace). A package of an earlier format is here in today's, so its record also says what
// MOGA wrote (written): `hash` is which package it is, copyHash what an unchanged copy of it holds.
import fs from 'node:fs';
import path from 'node:path';
import {
  checkFileType,
  contentHash,
  PRESET_EXT,
  readAny,
  sha,
  skillHead,
  SOURCE_COMPONENT,
  SOURCE_SKILL,
  zipPackage,
  type SourceManifest,
} from './package-format.ts';
import { checkLicense } from './package-format.ts';
import { folderFiles, importPackage, type PackageRecord } from './packages.ts';
import type { Project } from './project.ts';

// the format version source packages are written in today (moga.json "format")
import { behind, FORMAT } from '../core/format-version.ts';
import { upgrade, type TsxFile } from '../core/tsx-upgrade.ts';
import { printTree } from '../core/tsx-tree.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { jsonText, sortedKeys } from '../core/json-tables.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** A package's files with its components in today's format; one that does not parse is left for the engine's check to
 * name. */
export function upgradedFiles(files: Record<string, Uint8Array>, said: unknown): Record<string, Uint8Array> {
  if (!behind(said)) return files;
  const reader = tsxReader();
  const read: TsxFile[] = [];
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.endsWith('.tsx')) continue;
    try {
      read.push({ path, tree: reader.tree(new TextDecoder().decode(bytes)) });
    } catch {}
  }
  const was = new Map(read.map((f) => [f.path, JSON.stringify(f.tree)]));
  const out = { ...files };
  for (const f of upgrade(read, said, Object.keys(files)).files)
    if (was.get(f.path) !== JSON.stringify(f.tree)) out[f.path] = new TextEncoder().encode(printTree(f.tree));
  return out;
}

/** What an unchanged copy of a package holds here. */
export const copyHash = (r: Pick<PackageRecord, 'hash' | 'written'>) => r.written ?? r.hash;

const hashOf = (files: Record<string, Uint8Array>) => contentHash(Object.fromEntries(Object.entries(files).map(([rel, b]) => [rel, sha(b)])));

/** A record of the package it names, whose copy here holds `written`. */
function recorded(rec: PackageRecord, written: string): PackageRecord {
  const { written: _, ...r } = rec;
  return written === r.hash ? r : { ...r, written };
}

/** Where a source package lives in a project: packages/@scope/name/. */
export const sourceDir = (projectDir: string, name: string) => path.join(projectDir, 'packages', ...name.split('/'));

const isSource = (key: string) => key.startsWith('@');

/** The source packages recorded in moga.json, by name. */
export const sourceRecords = (p: Project): Record<string, PackageRecord> =>
  Object.fromEntries(Object.entries((p.config as { packages?: Record<string, PackageRecord> }).packages ?? {}).filter(([k]) => isSource(k)));

function setSourceRecord(p: Project, name: string, rec: PackageRecord | undefined): void {
  const file = path.join(p.dir, 'moga.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const all = { ...json.packages };
  if (rec) all[name] = rec;
  else delete all[name];
  if (Object.keys(all).length) json.packages = sortedKeys(all);
  else delete json.packages;
  writeFileAtomic(file, jsonText('moga.json', json));
  (p.config as { packages?: unknown }).packages = json.packages;
}

/** The hash of what is in packages/<name>/ now, or null when the folder is gone. */
export function sourceHash(projectDir: string, name: string): string | null {
  const dir = sourceDir(projectDir, name);
  if (!fs.existsSync(dir)) return null;
  return hashOf(folderFiles(dir));
}

type Packages = Record<string, PackageRecord>;

/** Before MOGA rewrites the packages in place (a conversion of the project): answers their records as they are after
 * it. A copy that was changed here before it still is one that was. */
export function rewriting(projectDir: string, packages: Packages = {}): () => Packages {
  const whole = Object.keys(packages).filter((name) => isSource(name) && sourceHash(projectDir, name) === copyHash(packages[name]!));
  return () => ({ ...packages, ...Object.fromEntries(whole.map((name) => [name, recorded(packages[name]!, sourceHash(projectDir, name)!)])) });
}

/** The records of another version of the project, for the copies here: history keeps no package's files, so what a copy
 * of the same package holds is what the project says now. */
export const heldNow = (then: Packages, now: Packages): Packages =>
  Object.fromEntries(Object.entries(then).map(([name, r]) => [name, now[name]?.hash === r.hash ? recorded(r, copyHash(now[name])) : r]));

export type SourceStatus = PackageRecord & { modified: boolean; missing: boolean };
/** Every source package here: what it is and whether it was changed here since (modified) or its folder is gone. */
export function sourceStatus(p: Project): SourceStatus[] {
  return Object.values(sourceRecords(p)).map((r) => {
    const now = sourceHash(p.dir, r.name);
    return { ...r, modified: now !== null && now !== copyHash(r), missing: now === null };
  });
}

export type SourceMeta = { name: string; version: string; title: string; description: string; license?: string; tags?: string[] };

/**
 * A folder packed as a source package: each top-level .tsx is a component (none when it is a skill alone), and every other file the package may hold
 * comes too (fonts.css, files the components import); hidden files and `skip`ped folders (a generator's) stay out.
 */
export function packSource(
  dir: string,
  meta: SourceMeta,
  o: { skip?: string[]; previews?: Record<string, Uint8Array> } = {},
): { bytes: Uint8Array; manifest: SourceManifest } {
  if (!meta.name.startsWith('@')) throw new Error(`a source package is named @scope/name, as a composition imports it: ${meta.name}`);
  const skip = new Set(o.skip ?? []);
  const files = Object.fromEntries(Object.entries(folderFiles(dir)).filter(([rel]) => !skip.has(rel.split('/')[0]!)));
  for (const rel of Object.keys(files)) checkFileType(rel, rel.startsWith('media/'));
  const named = (ext: string) =>
    Object.keys(files)
      .filter((rel) => !rel.includes('/') && rel.endsWith(ext))
      .map((rel) => rel.slice(0, -ext.length))
      .filter((c) => SOURCE_COMPONENT.test(c))
      .sort();
  const components = named('.tsx');
  const presets = named(PRESET_EXT);
  if (!components.length && !presets.length && !files[SOURCE_SKILL]) throw new Error(`${dir} has no components (.tsx files at its top) and no ${SOURCE_SKILL}`);
  const hashes = Object.fromEntries(Object.entries(files).map(([rel, b]) => [rel, sha(b)]));
  const manifest: SourceManifest = {
    format: 1,
    kind: 'source',
    name: meta.name,
    version: meta.version,
    title: meta.title,
    description: meta.description,
    license: checkLicense(meta.license ?? 'MIT'),
    engine: FORMAT,
    components,
    ...(presets.length ? { presets } : {}),
    ...(meta.tags?.length ? { tags: meta.tags } : {}),
    files: hashes,
    hash: contentHash(hashes),
  };
  return { bytes: zipPackage(manifest, files, o.previews), manifest };
}

export type SourceImport = {
  name: string;
  version: string;
  hash: string;
  /** where it is, from the project: packages/@scope/name */
  folder: string;
  components: string[];
  /** the presets it holds, by their files from the project (apply_preset's preset) */
  presets?: string[];
  /** the skill it carries, by name (search skill:<name>) */
  skill?: string;
  /** Already here, the same: nothing was written. */
  already?: boolean;
  /** Another version of it was replaced. */
  replaced?: { version: string; modified: boolean };
};

/**
 * Writes a source package into packages/<name>/ and records it. The same content already there is left (already);
 * another version replaces the one here when it was not changed here since, else only with replace. (The engine's
 * check of every file before it comes in is tsx-format.md#gate, not built yet.)
 */
export function importSource(p: Project, bytes: Uint8Array, o: { replace?: boolean; url?: string } = {}): SourceImport {
  const { manifest: m, files } = readAny(bytes);
  if (m.kind !== 'source') throw new Error(`this package is a ${m.kind}, not a source package`);
  const dir = sourceDir(p.dir, m.name);
  const rec = sourceRecords(p)[m.name];
  const folder = path.relative(p.dir, dir).split(path.sep).join('/');
  const presets = m.presets?.length ? { presets: m.presets.map((c) => `${folder}/${c}${PRESET_EXT}`) } : {};
  const skill = skillHead(m, files[SOURCE_SKILL])?.name;
  const base = { name: m.name, version: m.version, hash: m.hash, folder, components: m.components, ...presets, ...(skill ? { skill } : {}) };
  // written in a format before today's: its components come in written in today's (core/tsx-upgrade.ts)
  const today = upgradedFiles(files, m.engine);
  const copy = recorded({ name: m.name, version: m.version, hash: m.hash }, hashOf(today));
  let replaced: SourceImport['replaced'];
  if (fs.existsSync(dir)) {
    const now = sourceHash(p.dir, m.name);
    if (now === copyHash(copy)) {
      if (!rec || rec.version !== m.version || rec.hash !== m.hash || copyHash(rec) !== now)
        setSourceRecord(p, m.name, { ...copy, ...(rec?.url ? { url: rec.url } : {}) });
      return { ...base, already: true };
    }
    const modified = now !== m.hash && (!rec || now !== copyHash(rec));
    if (modified && !o.replace)
      throw new Error(
        rec
          ? `packages/${m.name}/ was changed here since ${m.name}@${rec.version} was imported; replace: true drops the changes`
          : `packages/${m.name}/ is already here and is not a package this project imported; replace: true overwrites it`,
      );
    if (rec) replaced = { version: rec.version, modified };
  }
  // write beside, then swap, so a failure leaves the folder as it was
  const next = `${dir}.importing-${process.pid}`;
  fs.rmSync(next, { recursive: true, force: true });
  for (const [rel, b] of Object.entries(today)) {
    const f = path.join(next, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, b);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(next, dir);
  setSourceRecord(p, m.name, { ...copy, ...(o.url ? { url: o.url } : {}) });
  return { ...base, ...(replaced ? { replaced } : {}) };
}

/** A package's file dropped on the project (import_file): a component comes in as import_package brings it, under its
 * own tag; a layer or a preset (pack_layer, pack_preset) stays whole in its package. */
export function importPackageFile(
  project: Project,
  bytes: Uint8Array,
  o: { replace?: boolean },
): { kind: 'component' | 'layer' | 'preset'; name: string; path: string } {
  if (readAny(bytes).manifest.kind !== 'source') {
    const { tag } = importPackage(project, bytes, o);
    return { kind: 'component', name: tag, path: `components/${tag}` };
  }
  const { name, folder, presets } = importSource(project, bytes, o);
  return presets ? { kind: 'preset', name, path: presets[0]! } : { kind: 'layer', name, path: folder };
}
