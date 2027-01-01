// A composition as a bundle item (kind "composition"), laid out under compositions/<name>/ in the bundle as a small
// project of its own (ops/tsx-exchange.ts): its TSX and parts, the components, packages and pages it uses, the
// project tokens it names. Its media files and colour looks and the compositions it places go beside it, as items of
// their own. Importing one copies it into the project as import_item copies one from another project (ops/tsx-exchange.ts),
// after its media and the compositions it places are in, under its own name.
// A package published before compositions were TSX holds them as JSON: `inTsx` converts those before anything is written,
// as an older project is converted when it is opened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tsxReader } from '../core/tsx-reader.ts';
import { pageMedia } from '../core/media-names.ts';
import { mediaNamed } from '../core/tsx-values.ts';
import { tsxExchange } from './exchange.ts';
import { COMPOSITION_NAME, itemOfPath, type BundleKind } from './package-format.ts';
import { Project as ProjectClass, type Project } from './project.ts';
import { partsFolder } from './tsx-files.ts';
import { tsxImports } from './tsx-imports.ts';

type Files = Record<string, Uint8Array>;
export const compositionBase = (name: string) => `compositions/${name}/`;
const fileOf = (name: string) => `compositions/${name}.tsx`;
const COMPOSITION = /^compositions\/([^/]+)\.tsx$/;

/** What a composition needs that goes in a bundle as items of its own: the media files and colour looks it names (by
 * their place under media/, as a bundle names them), the compositions it places, and the media whose names a package
 * cannot hold. Null: there is no such composition. */
export function compositionNeeds(p: Project, name: string): { items: { kind: BundleKind; name: string }[]; unnamed: string[]; missing: string[] } | null {
  if (!tsxExchange().is(p.dir, name)) return null;
  const { media, nested } = tsxExchange().own(p, name);
  const items: { kind: BundleKind; name: string }[] = [];
  const unnamed: string[] = [];
  const missing: string[] = [];
  for (const m of [...media].sort()) {
    const it = itemOfPath(m);
    if (!fs.existsSync(path.join(p.dir, m))) missing.push(m);
    else if (it?.kind === 'media' || it?.kind === 'lut') items.push(it);
    else unnamed.push(m);
  }
  for (const c of nested) items.push({ kind: 'composition', name: c });
  return { items, unnamed, missing };
}

/** The title and description a composition gives itself, for the package's listing. */
export const compositionSaid = (p: Project, name: string) => tsxExchange().own(p, name).said;

const text = (b: Uint8Array) => new TextDecoder().decode(b);
/** A composition item's files by their path in its own folder. */
const own = (files: Files, name: string): Files => {
  const base = compositionBase(name);
  return Object.fromEntries(
    Object.entries(files)
      .filter(([rel]) => rel.startsWith(base))
      .map(([rel, b]) => [rel.slice(base.length), b]),
  );
};

/** The compositions an item's files place, and the media they name. */
function named(files: Files): { nested: Set<string>; media: Set<string> } {
  const nested = new Set<string>();
  const media = new Set<string>();
  for (const [rel, b] of Object.entries(files)) {
    if (rel.endsWith('.html')) for (const m of pageMedia(text(b))) media.add(m);
    if (!rel.endsWith('.tsx')) continue;
    const tree = tsxReader().tree(text(b));
    for (const m of mediaNamed(tree.root)) media.add(m);
    for (const im of tsxImports('/', { rel, tree })) {
      const c = COMPOSITION.exec(im.rel)?.[1];
      if (c && !files[im.rel]) nested.add(c);
    }
  }
  return { nested, media };
}

/** What a composition item needs from the bundle it is in, as "<kind>:<name>" keys: the media and colour looks it names
 * and the compositions it places. */
export function needsInBundle(files: Files, name: string): string[] {
  const { nested, media } = named(own(files, name));
  const out = new Set([...nested].map((c) => `composition:${c}`));
  for (const m of media) {
    const it = itemOfPath(m);
    if (it) out.add(`${it.kind}:${it.name}`);
  }
  return [...out].sort();
}

/** A composition's files as a bundle holds them (empty: it is not here). */
export function compositionFiles(dir: string, name: string): Files {
  if (!COMPOSITION_NAME.test(name) || !tsxExchange().is(dir, name)) return {};
  return Object.fromEntries(Object.entries(tsxExchange().own(new ProjectClass(dir), name).files).map(([rel, b]) => [compositionBase(name) + rel, b]));
}

/** `files` written into a new temp folder, for the time `use` takes. */
export async function unpacked<T>(files: Files, use: (dir: string) => T | Promise<T>): Promise<T> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-composition-'));
  try {
    for (const [rel, b] of Object.entries(files)) {
      const f = path.join(tmp, ...rel.split('/'));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, b);
    }
    return await use(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Writes composition `only` of a project in TSX (ops/registry/convert-project.ts convertItem). Given by the operations:
 * the converter reaches back to the Hub through what it uses. */
export type Convert = (project: Project, only: string) => Promise<unknown>;

/** A bundle's files with the compositions it holds as JSON (published before they were TSX) in TSX, `names` being its
 * compositions. Each is converted in a project of its own beside the bundle's components and media. */
export async function inTsx(files: Files, names: string[], convert?: Convert): Promise<Files> {
  const old = names.filter((n) => files[`${compositionBase(n)}compositions/${n}.json`]);
  if (!old.length) return files;
  if (!convert) throw new Error(`compositions ${old.join(', ')} are in JSON, and nothing here converts them`);
  const out = Object.fromEntries(Object.entries(files).filter(([rel]) => !old.some((n) => rel.startsWith(compositionBase(n)))));
  const beside = Object.fromEntries(Object.entries(files).filter(([rel]) => /^(components|media)\//.test(rel)));
  for (const name of old) {
    const item = own(files, name);
    // the compositions it places, and theirs, to be placed in its TSX; each is converted as an item of its own
    const placed = Object.assign({}, ...old.map((n) => docsOf(own(files, n)))) as Files;
    const converted = await unpacked({ ...beside, ...placed, ...item }, async (dir) => {
      const project = new ProjectClass(dir);
      await convert(project, name);
      return compositionFiles(dir, name);
    });
    Object.assign(out, converted);
  }
  return out;
}
const docsOf = (item: Files): Files => Object.fromEntries(Object.entries(item).filter(([rel]) => /^(compositions|assets)\/[^/]+\.json$/.test(rel)));

/** The compositions among these items, those another places before it. */
export function inOrder(files: Files, names: string[]): string[] {
  const out: string[] = [];
  const visit = (n: string, up: string[]) => {
    if (out.includes(n) || up.includes(n)) return;
    for (const c of named(own(files, n)).nested) if (names.includes(c)) visit(c, [...up, n]);
    out.push(n);
  };
  for (const n of names) visit(n, []);
  return out;
}

/** Copies a composition item into the project under its own name (one there already is replaced: the import decided
 * it may be), its media and the compositions it places already written as the bundle's other items. Answers what may
 * not look the same here. */
export async function writeComposition(p: Project, name: string, files: Files, from: { package: string; version: string }): Promise<string[]> {
  const item = own(files, name);
  const { nested, media } = named(item);
  return unpacked(item, (dir) => {
    // what it places and names is this project's now: the copy finds it there
    const here = [...media, ...[...nested].flatMap((n) => [fileOf(n), partsFolder(fileOf(n))])];
    for (const rel of here) {
      const at = path.join(p.dir, rel);
      if (fs.existsSync(at) && !fs.existsSync(path.join(dir, rel))) fs.cpSync(at, path.join(dir, rel), { recursive: true });
    }
    fs.rmSync(path.join(p.dir, fileOf(name)), { force: true });
    fs.rmSync(path.join(p.dir, partsFolder(fileOf(name))), { recursive: true, force: true });
    return tsxExchange().copyInto(new ProjectClass(dir), p, name, {
      from: { project: `package:${from.package}`, projectName: from.package, name, version: from.version },
    }).warnings;
  });
}
