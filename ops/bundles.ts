// Bundles (FR1.2): a library folder's components, skills, rules, colour looks and design tokens packed into one package, so a set of things made
// to work together (a component kit with the skill that teaches it and the rules that keep it honest) travels as one.
// The format is in package-format.ts (kind "bundle"). Packing takes what is filed in the folder and every folder below:
// project components, the project's own skills, its code rules (lint/<id>.ts), the rules written in its TASTE.md and
// its colour looks (.cube LUTs under media/luts/), its own design tokens (each as tokens/<path>.json), its compositions
// (ops/bundle-compositions.ts) and media. Anything else filed there (MOGA's own skills, rules its style brings) is left out and said so.
// Importing puts each item where it lives (components/<tag>/, skills/<name>/, lint/<id>.ts, a rule in TASTE.md,
// media/luts/<name>.cube, a token in the project's own tokens file), files
// them in a library folder of the bundle's, and records the bundle in moga.json "bundles":
//   { "<name>": { name, version, hash, url?, folder, items: { "<kind>:<name>": "<hash of that item as imported>" } } }
// Every item is checked before anything is written. One already here and the same is left; one that came from this
// bundle and was not changed since is updated; anything else under that name is the project's own and stops the
// import unless replace. Imported copies are the project's own: a new version or a deleted package changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import type { TasteRule } from '../core/types.ts';
import { componentsDir, moduleCode } from './components.ts';
import { compositionFiles, compositionNeeds, compositionSaid, inOrder, inTsx, needsInBundle, writeComposition, type Convert } from './bundle-compositions.ts';
import { mediaTypeOf } from './media-meta.ts';
import { keepMediaInfo } from './media-import.ts';
import { mediaItem } from './media-info.ts';
import { folderPath, itemsIn, moveTo, tag as tagItems, type Item } from './organize.ts';
import { describedOf, describeImported, tagReader } from './item-tags.ts';
import { normaliseTags, packageTags } from './tags.ts';
import { buildsAlone, folderFiles, hashesOf } from './packages.ts';
import {
  BUNDLE_KINDS,
  checkFileType,
  checkTag,
  contentHash,
  MAX_BYTES,
  MAX_FILES,
  NAME,
  PREVIEWS,
  readAny,
  itemOfPath,
  checkLicense,
  checkTokenNode,
  LUT_NAME,
  isMediaName,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_FILE,
  MEDIA_TYPES,
  PICTURES,
  COMPOSITION_NAME,
  zipPackage,
  TOKEN_NAME,
  RULE_ID,
  SKILL_NAME,
  VERSION,
  type BundleKind,
  type Described,
  type BundleManifest,
  type ItemsManifest,
} from './package-format.ts';
import type { Project } from './project.ts';
import { codeRuleDir, ownTasteRule, putTasteRule } from './taste.ts';
import { at as tokenAt, readOwnAt, setTokenNode } from './tokens.ts';
import { jsonText, sortedKeys } from '../core/json-tables.ts';
import { writeFileAtomic } from './write-atomic.ts';

export type BundleRecord = {
  name: string;
  version: string;
  hash: string;
  url?: string;
  folder: string;
  /** The items imported from it, each by the hash it had when imported: every item, or the ones asked for (items). */
  items: Record<string, string>;
  /** The bundle's license, which each item imported from it carries. */
  license?: string;
  /** Components imported under another tag because the project already had one by that tag (its own, or another
   * bundle's): the bundle's key to the project's (`component:light-sweep` → `component:light-sweep-backgrounds`).
   * A later version goes to the same place. */
  as?: Record<string, string>;
};
type Files = Record<string, Uint8Array>;
const keyOf = (i: { kind: string; name: string }) => `${i.kind}:${i.name}`;
/** Where a colour look lives in a project, and in a bundle; a library files it as the media file it is. */
const lutPath = (name: string) => `media/luts/${name}.cube`;
// a video is filed as the library lists it, a reference (videos are footage one also learns from): media/<path> either way
const filedAs = (i: { kind: BundleKind; name: string }): Item =>
  i.kind === 'lut'
    ? { kind: 'media', name: lutPath(i.name) }
    : i.kind === 'media'
      ? { kind: mediaTypeOf(i.name) === 'video' ? 'reference' : 'media', name: `media/${i.name}` }
      : (i as Item);

/** An item's files as they are in the project now, by the path each takes in a bundle (empty: it is not here). */
export function itemFiles(dir: string, i: { kind: BundleKind; name: string }): Files {
  const under = (base: string, at: string): Files =>
    fs.existsSync(at) ? Object.fromEntries(Object.entries(folderFiles(at)).map(([rel, b]) => [`${base}/${rel}`, b])) : {};
  if (i.kind === 'component') return under(`components/${i.name}`, path.join(componentsDir(dir), i.name));
  if (i.kind === 'composition') return compositionFiles(dir, i.name);
  if (i.kind === 'skill') return under(`skills/${i.name}`, path.join(dir, 'skills', i.name));
  if (i.kind === 'token') {
    const n = TOKEN_NAME.test(i.name) ? tokenAt(readOwnAt(dir), i.name.split('.')) : undefined;
    return n ? { [`tokens/${i.name}.json`]: new TextEncoder().encode(JSON.stringify(n, null, 2) + '\n') } : {};
  }
  if (i.kind === 'media') {
    const f = path.join(dir, 'media', ...i.name.split('/'));
    return isMediaName(i.name) && fs.existsSync(f) ? { [`media/${i.name}`]: new Uint8Array(fs.readFileSync(f)) } : {};
  }
  if (i.kind === 'lut') {
    const f = path.join(dir, 'media', 'luts', `${i.name}.cube`);
    return fs.existsSync(f) ? { [lutPath(i.name)]: new Uint8Array(fs.readFileSync(f)) } : {};
  }
  const code = path.join(codeRuleDir({ dir }), `${i.name}.ts`);
  if (fs.existsSync(code)) return { [`lint/${i.name}.ts`]: new Uint8Array(fs.readFileSync(code)) };
  const rule = ownTasteRule(dir, i.name);
  return rule ? { [`taste/${i.name}.json`]: new TextEncoder().encode(JSON.stringify(rule, null, 2) + '\n') } : {};
}
/** A media file a bundle could carry but for its name (the format names media in Latin letters). */
const isMediaFile = (rel: string) => [...MEDIA_TYPES, ...PICTURES].some((x) => rel.toLowerCase().endsWith(`.${x}`));
const hashOf = (files: Files) => (Object.keys(files).length ? contentHash(hashesOf(files)) : null);

export type Skipped = { kind: string; name: string; why: string };

/** What a folder would bundle, and what it leaves out with why. */
export const folderContents = (p: Project, folder: string) => contentsOf(p, itemsIn(p, folder));

/** What a bundle of these library items (rows as browse names them: a media file by its path under media/) would hold,
 * and what it leaves out with why. */
export function contentsOf(p: Project, picked: Item[]): { items: { kind: BundleKind; name: string }[]; skipped: Skipped[]; brought?: string[] } {
  const items: { kind: BundleKind; name: string }[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  // what a composition needs comes with it (its media, colour looks and the compositions it places), named in
  // brought when it was not picked itself
  const brought: string[] = [];
  const queue = [...picked].sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]!;
    if (seen.has(keyOf(i))) continue;
    seen.add(keyOf(i));
    if (i.kind === 'composition') {
      const it = { kind: 'composition' as const, name: i.name };
      if (!COMPOSITION_NAME.test(i.name)) {
        skipped.push({ ...it, why: 'its name: a package names compositions in Latin letters, digits, spaces, ".", "-" and "_" (rename it)' });
        continue;
      }
      const needs = compositionNeeds(p, i.name);
      if (!needs) {
        skipped.push({ ...it, why: p.list('compositions').includes(i.name) ? 'it is still in JSON: convert_project writes it in TSX' : 'it is gone' });
        continue;
      }
      if (needs.unnamed.length) {
        skipped.push({ ...it, why: `its file name: ${needs.unnamed.join(', ')}, which it uses, cannot be named in a package (rename it with move_media)` });
        continue;
      }
      items.push(it);
      for (const n of needs.items) {
        const filed: Item =
          n.kind === 'lut' ? { kind: 'media', name: lutPath(n.name) } : n.kind === 'media' ? { kind: 'media', name: `media/${n.name}` } : (n as Item);
        if (seen.has(keyOf(filed)) || queue.some((q) => keyOf(q) === keyOf(filed))) continue;
        brought.push(keyOf(n));
        queue.push(filed);
      }
      continue;
    }
    if (i.kind === 'component' || i.kind === 'skill' || i.kind === 'rule' || i.kind === 'token') {
      const it = { kind: i.kind, name: i.name };
      if (Object.keys(itemFiles(p.dir, it)).length) items.push(it);
      else
        skipped.push({
          ...it,
          why:
            i.kind === 'skill'
              ? "MOGA's own skill: every project has it"
              : i.kind === 'rule'
                ? 'it comes with the style, not this project'
                : i.kind === 'token'
                  ? "not one of this project's own tokens (a kit token: every project has it)"
                  : 'it is gone',
        });
    } else if (i.kind === 'media' && itemOfPath(i.name)?.kind === 'lut') {
      const it = { kind: 'lut' as const, name: itemOfPath(i.name)!.name };
      if (Object.keys(itemFiles(p.dir, it)).length) items.push(it);
      else skipped.push({ ...it, why: 'it is gone' });
    } else if ((i.kind === 'media' || i.kind === 'reference') && itemOfPath(i.name)?.kind === 'media') {
      // a video is filed as a reference (the library lists videos so); a file of the project's media/ either way
      const it = { kind: 'media' as const, name: itemOfPath(i.name)!.name };
      if (Object.keys(itemFiles(p.dir, it)).length) items.push(it);
      else skipped.push({ ...it, why: 'it is gone' });
    } else if ((i.kind === 'media' || i.kind === 'reference') && i.name.startsWith('media/') && isMediaFile(i.name))
      skipped.push({
        kind: i.kind,
        name: i.name,
        why: 'its file name: a package names media in Latin letters, digits, spaces, ".", "-" and "_" (rename it with move_media)',
      });
    else
      skipped.push({
        kind: i.kind,
        name: i.name,
        why: 'a bundle carries compositions, components, skills, rules, colour looks (media/luts/*.cube), tokens and media (footage, sounds, stills)',
      });
  }
  items.sort((a, b) => keyOf(a).localeCompare(keyOf(b)));
  return { items, skipped, ...(brought.length ? { brought } : {}) };
}

export type BundleOptions = { name?: string; version: string; title?: string; description?: string; license?: string; tags?: string[]; previews?: Files };

/** A bundle's items each with its tags and description here, and the tags they share most: the bundle's own unless it is given some. */
export function bundleTags<I extends { kind: BundleKind; name: string }>(
  p: Project,
  items: I[],
): { items: (I & { tags?: string[]; described?: Described })[]; tags: string[] } {
  const tagsOf = tagReader(p);
  // each with what describe said of it too, so the Marketplace and an agent read what it is
  const tagged = items.map((i) => {
    const t = tagsOf(filedAs(i));
    const d = describedOf(p, filedAs(i));
    return { ...i, ...(t.length ? { tags: t } : {}), ...(d ? { described: d } : {}) };
  });
  return {
    items: tagged,
    tags: packageTags(
      [],
      tagged.map((i) => i.tags ?? []),
    ),
  };
}

/** The folder picked items are filed in when imported: the bundle's title, or its name when the title is no folder name. */
function ownFolder(title: string, name: string): string {
  try {
    return folderPath(title.replaceAll('/', ' ')) || name;
  } catch {
    return name;
  }
}

/** What to bundle: a library folder (what is filed in it and below), or the library items picked one by one. */
export type BundleSource = { folder?: string; items?: Item[] };

/** Packs a library folder, or the items picked, into one bundle (its bytes, manifest and what it left out), checked as
 * an import checks it. Picked items have no folder of their own: an import files them in one named after the package. */
export async function packFolder(
  p: Project,
  from: string | BundleSource,
  o: BundleOptions,
): Promise<{ bytes: Uint8Array; manifest: BundleManifest; skipped: Skipped[] }> {
  const src = typeof from === 'string' ? { folder: from } : from;
  const at = src.items ? null : folderPath(src.folder ?? '');
  if (!src.items && !at) throw new Error('name the folder to bundle');
  if (src.items && !src.items.length) throw new Error('name the items to bundle');
  if (src.items && !o.name) throw new Error('give name: a bundle of picked items has no folder to take it from');
  const last = at ? at.split('/').at(-1)! : o.name!.split('/').at(-1)!;
  const name = o.name ?? last.toLowerCase();
  if (!NAME.test(name))
    throw new Error(`invalid package name "${name}": give name (lowercase letters, digits and -, with an optional @scope/), e.g. motion-kit`);
  if (!VERSION.test(o.version || '')) throw new Error(`invalid version "${o.version}": use major.minor.patch, e.g. 1.0.0`);
  const { items, skipped } = at ? folderContents(p, at) : contentsOf(p, src.items!);
  if (!items.length)
    throw new Error(
      `${at ? `folder "${at}" holds` : 'the items picked are'} no components, skills, rules, colour looks, tokens or media of this project's to bundle`,
    );
  const files: Files = {};
  for (const i of items) {
    const f = itemFiles(p.dir, i);
    if (i.kind === 'component') buildsAlone(i.name, Object.fromEntries(Object.entries(f).map(([k, b]) => [k.slice(`components/${i.name}/`.length), b])));
    if (i.kind === 'skill' && !f[`skills/${i.name}/SKILL.md`]) throw new Error(`skill ${i.name}: no SKILL.md`);
    Object.assign(files, f);
  }
  const isMedia = (rel: string) => itemOfPath(rel)?.kind === 'media';
  for (const rel of Object.keys(files)) checkFileType(rel, isMedia(rel));
  const size = Object.entries(files).reduce((n, [rel, b]) => n + (isMedia(rel) ? 0 : b.length), 0);
  const media = Object.entries(files).filter(([rel]) => isMedia(rel));
  if (Object.keys(files).length > MAX_FILES) throw new Error(`${Object.keys(files).length} files; a package holds at most ${MAX_FILES}`);
  if (size > MAX_BYTES) throw new Error(`${(size / 1048576).toFixed(1)} MB; a package holds at most ${MAX_BYTES / 1048576} MB`);
  for (const [rel, b] of media)
    if (b.length > MAX_MEDIA_FILE) throw new Error(`${rel}: ${(b.length / 1048576).toFixed(1)} MB; a media file is at most ${MAX_MEDIA_FILE / 1048576} MB`);
  if (media.reduce((n, [, b]) => n + b.length, 0) > MAX_MEDIA_BYTES) throw new Error(`a bundle's media are at most ${MAX_MEDIA_BYTES / 1048576} MB together`);
  const hashes = hashesOf(files);
  const { items: tagged, tags: shared } = bundleTags(p, items);
  const tags = o.tags !== undefined ? normaliseTags(o.tags) : shared;
  // a media item says what it is, so the Marketplace lists it with the media of its type; without ffmpeg, it does not
  const described = await Promise.all(
    tagged.map(async (i) => {
      if (i.kind === 'composition') return { ...i, ...compositionSaid(p, i.name) };
      if (i.kind !== 'media') return i;
      try {
        return { ...(await mediaItem(p, i.name)), ...(i.tags ? { tags: i.tags } : {}), ...(i.described ? { described: i.described } : {}) };
      } catch {
        return i;
      }
    }),
  );
  const manifest: BundleManifest = {
    format: 1,
    kind: 'bundle',
    name,
    version: o.version,
    title: o.title ?? last,
    description: o.description ?? '',
    license: checkLicense(o.license ?? 'MIT'),
    folder: at ?? ownFolder(o.title ?? last, last),
    items: described,
    // given, its own; else what its items share most
    ...(tags.length ? { tags } : {}),
    files: hashes,
    hash: contentHash(hashes),
  };
  for (const n of Object.keys(o.previews ?? {})) if (!PREVIEWS.includes(n)) throw new Error(`unknown preview ${n}: give ${PREVIEWS.join(' and ')}`);
  return { bytes: zipPackage(manifest, files, o.previews), manifest, skipped };
}

/** The bundles recorded in moga.json, by name. */
export const bundleRecords = (p: Project): Record<string, BundleRecord> =>
  ((p.config as { bundles?: Record<string, BundleRecord> }).bundles ?? {}) as Record<string, BundleRecord>;

function setBundleRecord(p: Project, rec: BundleRecord): void {
  const file = path.join(p.dir, 'moga.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const all = { ...json.bundles, [rec.name]: rec };
  json.bundles = sortedKeys(all);
  writeFileAtomic(file, jsonText('moga.json', json));
  (p.config as { bundles?: unknown }).bundles = json.bundles;
}

export type BundleStatus = BundleRecord & { modified: boolean; missing: string[] };

/** Every imported bundle, and whether any of its items was changed here since (modified) or is gone (missing). */
export function bundleStatus(p: Project): BundleStatus[] {
  return Object.values(bundleRecords(p)).map((r) => {
    const missing: string[] = [];
    let modified = false;
    for (const [k, h] of Object.entries(r.items)) {
      const [kind, name] = [k.slice(0, k.indexOf(':')) as BundleKind, k.slice(k.indexOf(':') + 1)];
      const now = hashOf(itemFiles(p.dir, { kind, name }));
      if (now === null) missing.push(k);
      else if (now !== h) modified = true;
    }
    return { ...r, modified, missing };
  });
}

export type BundleImport = {
  name: string;
  version: string;
  hash: string;
  folder: string;
  /** Items written for the first time, updated from an earlier version of this bundle, overwritten (replace), or already the same. */
  added: string[];
  updated: string[];
  replaced: string[];
  already: string[];
  /** Components that came in under another tag, as the project already had one by theirs: the bundle's tag → the tag
   * to use here. */
  renamed?: Record<string, string>;
  /** When only some items were asked for: the bundle's tokens they use, brought in with them though not asked for. */
  required?: string[];
  /** When only some items were asked for: the bundle's other items they name (a skill teaching a component, a rule
   * about one), left out: import them too when wanted. */
  related?: string[];
  /** What may not look as it did where it was packed: a file it uses that this project has another version of. */
  warnings?: string[];
  license: string;
};

type ItemRef = { kind: BundleKind; name: string };
/** The words of an item's text files, to find the tokens and items it names. */
const textOf = (files: Files) =>
  Object.entries(files)
    .filter(([rel]) => !/\.(png|jpe?g|webp|gif|avif|woff2?|ttf|otf|mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(rel))
    .map(([, b]) => new TextDecoder().decode(b))
    .join('\n');

/** Which of a bundle's items an ask names: "<kind>:<name>", or a name only one item has. */
export function pickItems(m: ItemsManifest, asked: string[]): ItemRef[] {
  return asked.map((a) => {
    const typed = (BUNDLE_KINDS as readonly string[]).includes(a.slice(0, a.indexOf(':')));
    const hit = m.items.filter((i) => (typed ? keyOf(i) === a : i.name === a));
    if (hit.length === 1) return hit[0];
    if (!hit.length) throw new Error(`${m.name} has no item ${a}; it holds ${m.items.map(keyOf).join(', ')}`);
    throw new Error(`${m.name} has more than one item named ${a} (${hit.map(keyOf).join(', ')}); give it as <kind>:<name>`);
  });
}

/** The items asked for, the bundle's tokens they use (and the tokens those use), and its other items they name. */
export function withNeeds(m: ItemsManifest, files: Files, picked: ItemRef[]): { items: ItemRef[]; required: string[]; related: string[] } {
  const of = (i: ItemRef) => Object.fromEntries(Object.entries(files).filter(([rel]) => belongs(rel, i)));
  const tokens = m.items.filter((i) => i.kind === 'token');
  const chosen = new Map(picked.map((i) => [keyOf(i), i]));
  const required: string[] = [];
  for (let k = 0, queue = [...picked]; k < queue.length; k++) {
    // a composition brings what it needs from the bundle: its media, colour looks and the compositions it places
    if (queue[k].kind === 'composition')
      for (const n of needsInBundle(files, queue[k].name)) {
        const it = m.items.find((x) => keyOf(x) === n);
        if (it && !chosen.has(n)) {
          chosen.set(n, it);
          required.push(n);
          queue.push(it);
        }
      }
    const text = textOf(of(queue[k]));
    for (const t of tokens)
      if (!chosen.has(keyOf(t)) && [`{${t.name}}`, `"${t.name}"`, `'${t.name}'`].some((w) => text.includes(w))) {
        chosen.set(keyOf(t), t);
        required.push(keyOf(t));
        queue.push(t);
      }
  }
  const words = textOf(Object.assign({}, ...[...chosen.values()].map(of)));
  const names = (n: string) => new RegExp(`(^|[^a-z0-9-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9-])`);
  const related = m.items.filter((i) => !chosen.has(keyOf(i)) && i.kind !== 'token' && names(i.name).test(words)).map(keyOf);
  return { items: [...chosen.values()], required, related };
}

/** Imports a bundle: every item checked first, then each put where it lives and filed in the bundle's folder. */
export async function importBundle(
  p: Project,
  bytes: Uint8Array,
  /** convert: writes a composition the bundle holds as JSON in TSX */
  o: { replace?: boolean; url?: string; folder?: string; items?: string[]; skipRemote?: boolean; convert?: Convert } = {},
): Promise<BundleImport> {
  const { manifest: m, files: packed, remote } = readAny(bytes);
  if (m.kind !== 'bundle' && m.kind !== 'media') throw new Error('this package is one component; import it with import_package');
  const compositions = m.items.filter((i) => i.kind === 'composition').map((i) => i.name);
  const files = await inTsx(packed, compositions, o.convert);
  const rec = bundleRecords(p)[m.name];
  const out: BundleImport = {
    name: m.name,
    version: m.version,
    hash: m.hash,
    folder: '',
    added: [],
    updated: [],
    replaced: [],
    already: [],
    license: m.license,
  };
  // only the items asked for, with the tokens they use
  const only = o.items?.length ? withNeeds(m, files, pickItems(m, o.items)) : null;
  if (only) Object.assign(out, { required: only.required, related: only.related });
  const remoteOf = (i: ItemRef) => Object.keys(remote).some((rel) => belongs(rel, i));
  // skipRemote (a Marketplace preview, market-preview.ts): what is kept apart on the Hub stays there, played from it
  const items = (only ? m.items.filter((i) => only.items.some((x) => keyOf(x) === keyOf(i))) : m.items).filter((i) => !o.skipRemote || !remoteOf(i));
  // the Hub copy keeps video and sound apart: an item of them comes only with its pieces (hub_import), but the rest of
  // the bundle can come alone (a project opened from the Hub brings its media after it: media-later.ts)
  if (items.some(remoteOf)) throw new Error('this is the Hub copy, its video and sound kept apart; import it from the Hub (hub_import)');
  // A component whose tag the project already uses for something else (its own, or another bundle's) comes in under
  // the tag plus the bundle's name, and every file of this bundle that names it says the new tag: two packs that both
  // hold a light-sweep both import, side by side
  const as: Record<string, string> = { ...rec?.as };
  const owned = new Set(Object.values(bundleRecords(p)).flatMap((r) => (r.name === m.name ? [] : Object.keys(r.items))));
  const filesOf = (i: ItemRef) => Object.fromEntries(Object.entries(files).filter(([rel]) => belongs(rel, i)));
  for (const item of items) {
    const k = keyOf(item);
    if (item.kind !== 'component' || as[k] || rec?.items[k]) continue;
    const now = hashOf(itemFiles(p.dir, item));
    if (now === null || now === contentHash(hashesOf(filesOf(item)))) continue;
    const base = `${item.name}-${m.name
      .split('/')
      .at(-1)!
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')}`;
    const free = (t: string) => !owned.has(`component:${t}`) && hashOf(itemFiles(p.dir, { kind: 'component', name: t })) === null;
    let tag = base;
    for (let n = 2; !free(tag); n++) tag = `${base}-${n}`;
    as[k] = `component:${tag}`;
  }
  const renames = Object.entries(as)
    .filter(([from]) => items.some((i) => keyOf(i) === from))
    .map(([from, to]) => [from.slice('component:'.length), to.slice('component:'.length)] as const);
  if (renames.length) {
    out.renamed = Object.fromEntries(renames);
    // tags are lowercase letters, digits and hyphens, so a tag is a word that no letter, digit or hyphen touches
    const word = (t: string) => new RegExp(`(^|[^a-z0-9-])${t}(?![a-z0-9-])`, 'g');
    const moved: Files = {};
    for (const [rel, b] of Object.entries(files)) {
      // a composition brings its own copy of the components it uses
      if (itemOfPath(rel)?.kind === 'composition') {
        moved[rel] = b;
        continue;
      }
      let r = rel;
      let text = /\.(png|jpe?g|webp|gif|avif|woff2?|ttf|otf|cube|mp4|webm|mov|m4v|mp3|wav|m4a|aac|ogg|oga|flac|opus)$/i.test(rel)
        ? null
        : new TextDecoder().decode(b);
      for (const [from, to] of renames) {
        if (r.startsWith(`components/${from}/`)) r = `components/${to}/${r.slice(`components/${from}/`.length)}`;
        if (text !== null) text = text.replace(word(from), `$1${to}`);
      }
      moved[r] = text === null ? b : new TextEncoder().encode(text);
    }
    for (const k of Object.keys(files)) delete files[k];
    Object.assign(files, moved);
  }
  const target = (i: ItemRef): ItemRef => {
    const to = as[keyOf(i)];
    return to ? { kind: i.kind, name: to.slice(to.indexOf(':') + 1) } : i;
  };
  const plan: {
    item: { kind: BundleKind; name: string };
    files: Files;
    hash: string;
    state: 'added' | 'updated' | 'replaced' | 'already';
  }[] = [];
  const conflicts: string[] = [];
  for (const item of items.map(target)) {
    const mine = filesOf(item);
    const hash = contentHash(hashesOf(mine));
    const now = hashOf(itemFiles(p.dir, item));
    const k = keyOf(item);
    if (item.kind === 'component') {
      checkTag(item.name);
      buildsAlone(item.name, Object.fromEntries(Object.entries(mine).map(([rel, b]) => [rel.slice(`components/${item.name}/`.length), b])));
    }
    if (item.kind === 'skill' && !SKILL_NAME.test(item.name)) throw new Error(`invalid skill name ${item.name}`);
    if (item.kind === 'rule' && !RULE_ID.test(item.name)) throw new Error(`invalid rule id ${item.name}`);
    if (item.kind === 'lut' && !LUT_NAME.test(item.name)) throw new Error(`invalid look name ${item.name}`);
    if (item.kind === 'media' && !isMediaName(item.name)) throw new Error(`invalid media name ${item.name}`);
    if (item.kind === 'composition' && !COMPOSITION_NAME.test(item.name)) throw new Error(`invalid composition name ${item.name}`);
    if (item.kind === 'token') checkTokenNode(item.name, new TextDecoder().decode(mine[`tokens/${item.name}.json`] ?? new Uint8Array()));
    const state = now === null ? 'added' : now === hash ? 'already' : rec?.items[k] === now ? 'updated' : o.replace ? 'replaced' : null;
    if (!state) conflicts.push(k);
    else plan.push({ item, files: mine, hash, state });
  }
  if (conflicts.length)
    throw new Error(
      `already here and the project's own (or changed since it was imported): ${conflicts.join(', ')}. Import with replace: true to overwrite them`,
    );
  // compositions last: each is copied in once the media it names and the compositions it places are here
  const order = inOrder(files, compositions);
  const last = (x: (typeof plan)[number]) => (x.item.kind === 'composition' ? 1 + order.indexOf(x.item.name) : 0);
  const warnings: string[] = [];
  for (const x of [...plan].sort((a, b) => last(a) - last(b))) {
    out[x.state].push(keyOf(x.item));
    if (x.state === 'already') continue;
    if (x.item.kind === 'composition') warnings.push(...(await writeComposition(p, x.item.name, x.files, { package: m.name, version: m.version })));
    else write(p, x.item, x.files);
  }
  if (warnings.length) out.warnings = [...new Set(warnings)];
  for (const x of plan) if (x.item.kind === 'component') moduleCode(p.dir, x.item.name);
  // a media file keeps what it is, where it came from and its description
  keepMediaInfo(
    p,
    m,
    plan.filter((x) => x.item.kind === 'media').map((x) => x.item.name),
  );
  const folder = folderPath(o.folder ?? m.folder);
  if (folder) moveTo(p, items.map(target).map(filedAs), folder);
  // each item's tags come with it, beside any it had here
  for (const i of items) {
    if (i.tags?.length) tagItems(p, [filedAs(target(i))], { add: i.tags });
    describeImported(p, filedAs(target(i)), i.described);
  }
  out.folder = folder;
  // a few items at a time add to what came from this bundle before; the whole bundle is all of it
  const kept = only && rec ? rec.items : {};
  const asKept = Object.fromEntries(Object.entries(as).filter(([from]) => (only && rec?.as?.[from]) || items.some((i) => keyOf(i) === from)));
  // a composition shares the components, pages and translations already here, so what came in is not always what the
  // package holds: the record says what it is here, and only a later change counts as one
  const came = (x: (typeof plan)[number]) => (x.item.kind === 'composition' ? hashOf(itemFiles(p.dir, x.item))! : x.hash);
  const now = { ...kept, ...Object.fromEntries(plan.map((x) => [keyOf(x.item), came(x)])) };
  setBundleRecord(p, {
    name: m.name,
    version: m.version,
    hash: m.hash,
    ...(o.url ? { url: o.url } : {}),
    folder,
    items: sortedKeys(now),
    ...(m.license ? { license: m.license } : {}),
    ...(Object.keys(asKept).length ? { as: asKept } : {}),
  });
  return out;
}

const belongs = (rel: string, i: { kind: BundleKind; name: string }) =>
  i.kind === 'composition'
    ? rel.startsWith(`compositions/${i.name}/`)
    : i.kind === 'component'
      ? rel.startsWith(`components/${i.name}/`)
      : i.kind === 'skill'
        ? rel.startsWith(`skills/${i.name}/`)
        : i.kind === 'lut'
          ? rel === lutPath(i.name)
          : i.kind === 'media'
            ? rel === `media/${i.name}`
            : i.kind === 'token'
              ? rel === `tokens/${i.name}.json`
              : rel === `lint/${i.name}.ts` || rel === `taste/${i.name}.json`;

function write(p: Project, i: { kind: BundleKind; name: string }, files: Files): void {
  if (i.kind === 'token') {
    setTokenNode(p, i.name, checkTokenNode(i.name, new TextDecoder().decode(files[`tokens/${i.name}.json`])));
    return;
  }
  if (i.kind === 'rule' && files[`taste/${i.name}.json`]) {
    const rule = JSON.parse(new TextDecoder().decode(files[`taste/${i.name}.json`])) as TasteRule;
    if (rule?.id !== i.name) throw new Error(`taste/${i.name}.json is not the rule ${i.name}`);
    fs.rmSync(path.join(codeRuleDir(p), `${i.name}.ts`), { force: true });
    putTasteRule(p.dir, rule);
    return;
  }
  if (i.kind === 'component' || i.kind === 'skill')
    fs.rmSync(path.join(p.dir, i.kind === 'component' ? 'components' : 'skills', i.name), { recursive: true, force: true });
  for (const [rel, b] of Object.entries(files)) {
    const f = path.join(p.dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, b);
  }
}
