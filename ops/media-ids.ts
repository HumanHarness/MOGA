// Media by id (DP1): a file brought into the project gets a short id that documents name it by ("media:coffee"), as an
// After Effects project names its footage: the file can be renamed or filed elsewhere and every reference still holds.
// library/media.json { "<id>": { path, bytes, hash } }: path is relative to the project (media/…) or absolute for a
// video linked where it is. The stage, renders and bundles see the file's current path (resolveMedia); a document
// read with an old path (/media/x.webp) gets the file's id (mediaIds), written by its next edit. A file moved outside
// MOGA is found again by its size and hash under media/ (a linked video that moved is relinked: relink_reference).
import { configSpaceFor, lookOf, type Look } from './input-look.ts';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_SPACE, configSpaceOf, interpretation } from '../core/colour-interpretations.ts';
import type { MediaInfo } from './media-meta.ts';
import { relPath } from './rel.ts';
import { coded } from '../core/error-code.ts';
import { recordedColour } from './camera-metadata.ts';
import { placeholders } from './placeholder.ts';
import { jsonText } from '../core/json-tables.ts';
import { wasAt } from '../core/media-names.ts';
import { atomicWrites } from './write-atomic.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** What a person said about a file, kept with its id (set_media_info): what it is for, its loop, tempo and key, and
 * who made it; a package carries it (media-meta.ts). */
export type MediaGiven = Pick<MediaInfo, 'use' | 'loop' | 'bpm' | 'key' | 'credit'>;
/** The package a file came in from (hub_import, import_package), with the licence it carries. */
export type MediaFrom = { package: string; version: string; license: string };
/** Why a file's bytes are only on the device that added it, said on its entry so every copy shows it
 * (sync.md#media-quota): over-quota, refused for want of space (with how much more it needs); kept, kept off the cloud
 * on purpose; locked, an end-to-end encrypted project's file waiting for that device to hold the key (sync.md#e2ee).
 * Removed once its upload is under way. */
export type MediaUpload = { device: string; state: 'over-quota' | 'kept' | 'locked'; need?: number };
/** colour: what the file was recorded in when its tags do not say, a colour interpretation's id
 * (core/colour-interpretations.ts; interpret_media) or ocio:<space> of the project's colour configuration: the engine
 * reads it from here and draws the file's frames from it (docs/decisions/colour.md sections 5 and 7). detected: the
 * camera interpretation the file's own metadata named when it came in, kept whatever is chosen after, so the library
 * can say what the camera said beside what the project reads it as. */
export type MediaEntry = {
  path: string;
  /** Where the file was before it moved, the newest last: TSX names files by path, so one that still says an old place
   * is pointed at the new one (ops/media-follow.ts), whichever copy moved it and whenever the name comes. */
  was?: string[];
  bytes: number;
  hash: string;
  info?: MediaGiven;
  from?: MediaFrom;
  upload?: MediaUpload;
  colour?: string;
  detected?: string;
};
type Table = Record<string, MediaEntry>;

/** "media:<id>": a file by its id. */
/** Use the same source name in a timeline row as its import and preview job. */
export function videoPath(dir: string, src: string) {
  const id = MEDIA_REF.exec(src);
  return id ? (pathOf(dir, id[1]) ?? src) : src.replace(/^\/(media\/)/, '$1');
}
export const MEDIA_REF = /^media:([\p{L}\p{N}_-]{1,48})$/u;
/** An id alone (not a path). */
export const MEDIA_ID = /^[\p{L}\p{N}_-]{1,48}$/u;
/** Where a project keeps its media table. */
export const mediaTableFile = (dir: string) => path.join(dir, 'library', 'media.json');
const tableFile = mediaTableFile;
// read once per change of the file: a stage doc is resolved on every frame request
// (one replaced within a tick of the clock has the same time, so its inode and size say it too, and this process's own
// replacements say so themselves: an inode let go is given to the next file)
const cache = new Map<string, { stamp: string; table: Table }>();
atomicWrites.add((f) => cache.delete(f));

export function mediaTable(dir: string): Table {
  const f = tableFile(dir);
  const st = fs.statSync(f, { throwIfNoEntry: false });
  if (!st) return {};
  const stamp = `${st.ino}:${st.size}:${st.mtimeMs}`;
  const hit = cache.get(f);
  if (hit?.stamp === stamp) return hit.table;
  const table = JSON.parse(fs.readFileSync(f, 'utf8')) as Table;
  cache.set(f, { stamp, table });
  return table;
}
function save(dir: string, t: Table) {
  const f = tableFile(dir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeFileAtomic(f, jsonText('library/media.json', t));
  cache.delete(f);
}

/** A file's fingerprint without reading all of a long video: its size and the first and last megabyte. */
export function fingerprint(f: string): { bytes: number; hash: string } {
  const bytes = fs.statSync(f).size;
  const fd = fs.openSync(f, 'r');
  try {
    return printed(bytes, (from, n) => {
      const buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, from);
      return buf;
    });
  } finally {
    fs.closeSync(fd);
  }
}
function printed(bytes: number, read: (from: number, n: number) => Buffer) {
  const h = crypto.createHash('sha256');
  const n = Math.min(bytes, 1 << 20);
  h.update(read(0, n));
  const m = Math.min(bytes - n, 1 << 20);
  if (m) h.update(read(bytes - m, m));
  return { bytes, hash: h.digest('hex').slice(0, 16) };
}
const printOf = (from: string | Buffer) => (typeof from === 'string' ? fingerprint(from) : printed(from.length, (at, n) => from.subarray(at, at + n)));

const abs = (dir: string, p: string) => (path.isAbsolute(p) ? p : path.join(dir, p));
/** How a project names a file: media/… inside it, the absolute path outside. */
function rel(dir: string, f: string): string {
  // "/media/x" is how the stage asks for a project file (unless this computer has such a file, a disk mounted at
  // /media); any other absolute path is a file on this computer
  const disk = path.isAbsolute(f) && (!f.startsWith('/media/') || fs.existsSync(f));
  const full = disk ? path.resolve(f) : path.resolve(dir, f.replace(/^\//, ''));
  const r = relPath(dir, full);
  return r.startsWith('..') || path.isAbsolute(r) ? full : r;
}
/** Projects whose other copies name files too (live sync, sync.md#media-ids): a copy only sees its own table when it
 * names a file, so two copies bringing in files with the same name at once would both take the stem, and the room keeps
 * one key for both. There each new id carries a part of the file's hash, which no other file's id can. A copy says so
 * when it starts (live-copy.ts); a project with a room says so through `withCopies`, set by live-sync.ts. Model:
 * formal/media-ids (ChipKeepsFile). */
const copied = new Set<string>();
let roomed: (dir: string) => boolean = () => false;
export function namesWithCopies(dir: string) {
  copied.add(path.resolve(dir));
}
export function withCopies(has: (dir: string) => boolean) {
  roomed = has;
}

/** A readable id from a file name: its stem, lower case, spaces as -, kept short; in a project with other copies, then
 * the start of its hash (logo-04af); -2, -3… when taken. */
function newId(dir: string, t: Table, f: string, hash: string): string {
  const stem =
    path
      .basename(f)
      .replace(/\.[^.]+$/, '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'file';
  const base = copied.has(path.resolve(dir)) || roomed(dir) ? `${stem}-${hash.slice(0, 4)}` : stem;
  if (!t[base]) return base;
  for (let k = 2; ; k++) if (!t[`${base}-${k}`]) return `${base}-${k}`;
}

// each table's ids by path, made once per table read: the library asks for the id of every file it lists
const byPath = new WeakMap<Table, Map<string, string>>();
function idAt(t: Table, r: string): string | undefined {
  let m = byPath.get(t);
  if (!m) {
    m = new Map();
    for (const [id, e] of Object.entries(t)) if (!m.has(e.path)) m.set(e.path, id);
    byPath.set(t, m);
  }
  return m.get(r);
}

/** By project folder, the files another copy's entries name whose bytes the room does not have yet (ops/live-beside.ts
 * expecting). A file a person deleted keeps its entry too, and nothing on disk tells the two apart. */
export const onTheWay = new Map<string, Set<string>>();

/** Whether the project has another file at this path that is still on its way from another copy: put there, `from`
 * would be taken for that file. from: what is to go there. */
export function awaited(dir: string, p: string, from: string | Buffer): boolean {
  const r = rel(dir, p);
  const e = onTheWay.get(path.resolve(dir))?.has(r) ? entryAt(dir, r) : undefined;
  if (!e || fs.existsSync(abs(dir, r))) return false;
  const print = printOf(from);
  return print.bytes !== e.bytes || print.hash !== e.hash;
}

/** The id the project has for a path already; none is given. */
export const mediaIdAt = (dir: string, p: string): string | undefined => idAt(mediaTable(dir), rel(dir, p));

/** The id of the file at p (media/x.webp, /media/x.webp or an absolute path), given one if it has none; undefined
 * when there is no such file. */
export function idOf(dir: string, p: string): string | undefined {
  return identifyMedia(dir, p)?.id;
}

/** The table has the file a TSX name is at (media/…), so it is followed when it moves: a file no entry is at may be one
 * the table has elsewhere, moved here by hand, and otherwise is given an id. */
export function known(dir: string, p: string) {
  const r = rel(dir, p);
  const t = mediaTable(dir);
  if (!r.startsWith('media/') || idAt(t, r)) return;
  for (const [id, e] of Object.entries(t)) if (!path.isAbsolute(e.path) && !fs.existsSync(abs(dir, e.path))) pathOf(dir, id);
  identifyMedia(dir, r);
}

/** Only report automatic colour on the call that assigned it. Re-importing a manual choice stays quiet. */
export function identifyMedia(dir: string, p: string, importingVideo?: { original?: string }): { id: string; autoColour?: true } | undefined {
  const r = rel(dir, p);
  const had = idAt(mediaTable(dir), r);
  if (had) return { id: had };
  const f = abs(dir, r);
  if (!fs.statSync(f, { throwIfNoEntry: false })?.isFile()) return undefined;
  const t = { ...mediaTable(dir) };
  const print = fingerprint(f);
  const id = newId(dir, t, r, print.hash);
  // Only the first import may infer an interpretation. A person may since have cleared it.
  const colour = importingVideo && recordedColour(f, importingVideo.original);
  t[id] = { path: r, ...print, ...(colour ? { colour, detected: colour } : {}) };
  save(dir, t);
  return colour ? { id, autoColour: true } : { id };
}

/** After an import set a file's interpretation from its camera's metadata, in a project with a colour configuration:
 * the config's one space that reads the file as that camera's curve and gamut do (ops/input-look.ts configSpaceFor),
 * so the file is read the config's way, as its other files are; the camera's own interpretation when no space, or
 * more than one, does. Returns what the file is read as now. */
export async function readDetectedInConfig(dir: string, id: string): Promise<string | undefined> {
  const e = mediaTable(dir)[id];
  if (!e?.detected || e.colour !== e.detected) return e?.colour;
  const space = await configSpaceFor(dir, e.detected);
  if (space === undefined) return e.colour;
  const colour = CONFIG_SPACE + space;
  setColour(dir, id, colour);
  return colour;
}

/** What else starts when a file is taken in, set by the module that does it (ops/waveform.ts: its waveform, as work
 * for later), which this one cannot import without a cycle. */
export const onTakenIn: { peaks?: (dir: string, file: string) => void } = {};

/** A file taken into the project (import_file, link_reference): identifyMedia, then a camera its metadata names is then
 * read the config's way when the project's config has the one space that draws it (readDetectedInConfig); then what
 * else starts with it (onTakenIn). */
export async function takeIn(dir: string, p: string, importingVideo?: { original?: string }): Promise<{ id: string; autoColour?: true } | undefined> {
  const r = broughtIn(dir, p, importingVideo);
  onTakenIn.peaks?.(dir, abs(dir, p));
  if (r?.autoColour) await readDetectedInConfig(dir, r.id);
  return r;
}

/** The id of a file just brought in at p. One put where a deleted or replaced file was takes that one's id, as every
 * document names it, and its entry then says what the file is now: it is found by that when it moves (pathOf). */
export function broughtIn(dir: string, p: string, importingVideo?: { original?: string }): ReturnType<typeof identifyMedia> {
  const r = identifyMedia(dir, p, importingVideo);
  const t = mediaTable(dir);
  const e = r && t[r.id];
  if (!e) return r;
  const print = fingerprint(abs(dir, e.path));
  if (print.bytes !== e.bytes || print.hash !== e.hash) save(dir, { ...t, [r.id]: { ...e, ...print } });
  return r;
}

/** What names a file by its path follows it (ops/file-moved.ts), which this module cannot import without a cycle. */
export const onMoved: { follow?: (dir: string, from: string, to: string) => void } = {};

/** Where the file of an id is now: its recorded path, or (moved outside MOGA) the file under media/ or beside its old
 * place with the same size and hash, recorded from then on. Undefined for an id the project does not have. */
export function pathOf(dir: string, id: string): string | undefined {
  const t = mediaTable(dir);
  const e = t[id];
  if (!e) return undefined;
  if (fs.existsSync(abs(dir, e.path))) return e.path;
  // a linked video that moved is listed (missing_references) and pointed at again (relink_reference), not looked for
  if (path.isAbsolute(e.path)) return e.path;
  const found = find(dir, e);
  if (!found) return e.path;
  save(dir, { ...t, [id]: placed(e, found) });
  onMoved.follow?.(dir, e.path, found);
  return found;
}
const rootsOf = (dir: string, e: MediaEntry) => [path.join(dir, 'media'), path.dirname(abs(dir, e.path))];
/** What `pathOf` reads to find a file the table names where it is not: the folders it looks in and what they hold. A
 * file put there, or written over one there, can be the one it finds, so whatever was made from its path then is made
 * again when one of these changes (Project.inputs). Nothing for a file where the table says. */
export function lookedIn(dir: string, e: MediaEntry): string[] {
  if (path.isAbsolute(e.path) || fs.existsSync(abs(dir, e.path))) return [];
  const out = new Set<string>();
  const walk = (d: string, depth: number) => {
    out.add(d);
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const x of list) {
      if (x.name.startsWith('.') || out.size > 20_000) continue;
      if (!x.isDirectory()) out.add(path.join(d, x.name));
      else if (depth < 4) walk(path.join(d, x.name), depth + 1);
    }
  };
  for (const r of rootsOf(dir, e)) walk(r, 0);
  return [...out];
}
function find(dir: string, e: MediaEntry): string | undefined {
  const roots = rootsOf(dir, e);
  // the same bytes at a path another id names are that id's file: this one was not moved there
  const named = new Set(Object.values(mediaTable(dir)).map((x) => x.path));
  let seen = 0;
  const walk = (d: string, depth: number): string | undefined => {
    let list: fs.Dirent[];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return undefined;
    }
    for (const x of list) {
      if (x.name.startsWith('.') || ++seen > 20_000) continue;
      const f = path.join(d, x.name);
      if (x.isDirectory()) {
        if (depth < 4) {
          const r = walk(f, depth + 1);
          if (r) return r;
        }
      } else if (fs.statSync(f).size === e.bytes && !named.has(rel(dir, f)) && fingerprint(f).hash === e.hash) return rel(dir, f);
    }
    return undefined;
  };
  for (const r of roots) {
    const hit = walk(r, 0);
    if (hit) return hit;
  }
  return undefined;
}

/** Where a file named either way is: "media:<id>" (or a bare id) as its current path, a path as it is (without the
 * leading / the stage asks with). */
export function filePath(dir: string, x: string): string {
  const m = MEDIA_REF.exec(x) ?? (MEDIA_ID.test(x) ? [x, x] : null);
  const at = m ? pathOf(dir, m[1]) : undefined;
  return at ?? x.replace(/^\/(?=media\/)/, '');
}

/** Where the file an element's compiled `src` names is, as the engine reads it (engine/src/media/mod.rs `path_in`): a
 * video linked from outside the project by its absolute path, anything else under the project's folder. */
export function srcFile(dir: string, src: string): string {
  return path.isAbsolute(src) && fs.existsSync(src) ? src : path.join(dir, src);
}

/** A file's path (the media table's, or an absolute one) as TSX names it: from the project's folder, a linked video's too. */
export const tsxSrc = (dir: string, p: string) => (path.isAbsolute(p) ? path.relative(dir, p).split(path.sep).join('/') : p);

/** Records that the file of an id now lives at `to` (after MOGA moved or renamed it). */
export function moved(dir: string, id: string, to: string) {
  const t = mediaTable(dir);
  if (!t[id]) throw coded('media/missing', { name: id }, `no media "${id}"`);
  save(dir, { ...t, [id]: placed(t[id], rel(dir, to)) });
}
/** An entry with its file at `to`, and where it was kept. */
function placed(e: MediaEntry, to: string): MediaEntry {
  if (e.path === to) return e;
  return { ...e, path: to, was: wasAt(to, e.was ?? [], [e.path]) };
}
/** Moves the file of an id from its path to another in the project. Another device may have deleted it a moment ago, or
 * its bytes are still on their way from one: then nothing is here to move, and that is what the person is told. */
export function moveMedia(dir: string, id: string, from: string, to: string) {
  if (!fs.existsSync(abs(dir, from))) throw coded('media/missing', { name: id }, `${from} is not on this device: it was deleted, or is still on its way here`);
  fs.mkdirSync(path.dirname(abs(dir, to)), { recursive: true });
  fs.renameSync(abs(dir, from), abs(dir, to));
  moved(dir, id, to);
}

/** Points an id at another file (relink_media: a missing file replaced, or downloaded again): its path, size and
 * fingerprint are that file's, and what a person said about it stays. */
export function repoint(dir: string, id: string, to: string) {
  const t = mediaTable(dir);
  if (!t[id]) throw coded('media/missing', { name: id }, `no media "${id}"`);
  const r = rel(dir, to);
  save(dir, { ...t, [id]: { ...placed(t[id], r), ...fingerprint(abs(dir, r)) } });
}

/** Drops an id (one given to a file that turned out to be another id's). */
export function forget(dir: string, id: string) {
  const { [id]: _gone, ...t } = mediaTable(dir);
  save(dir, t);
}

/** A value with every "media:<id>" string as the file's current path: /media/… (as the stage asks the server), or
 * the absolute path of a linked video. An id the project does not have is left as it is (lint names it). */
export function resolveMedia<T>(dir: string, v: T): T {
  if (!Object.keys(mediaTable(dir)).length) return v;
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') {
      const m = MEDIA_REF.exec(x);
      if (!m) return x;
      const p = pathOf(dir, m[1]);
      return p === undefined ? x : path.isAbsolute(p) ? p : '/' + p;
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y)]));
    return x;
  };
  return walk(v) as T;
}

/** A document read from disk with each path to a file the project has (/media/x.webp, media/x.webp, a linked video's
 * absolute path) as "media:<id>". Only a whole string that is such a path: code layers' pages keep theirs. */
export function mediaIds<T>(dir: string, v: T, linked: string[] = []): T {
  let changed = false;
  const walk = (x: unknown, key = ''): unknown => {
    if (typeof x === 'string') {
      if (key === 'html') return x;
      const inside = /^\/?media\/[^\0]+$/.test(x) && !x.includes('..');
      const outside = path.isAbsolute(x) && linked.includes(path.resolve(x));
      if (!inside && !outside) return x;
      const id = idOf(dir, x);
      if (!id) return x;
      changed = true;
      return `media:${id}`;
    }
    if (Array.isArray(x)) return x.map((y) => walk(y));
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, walk(y, k)]));
    return x;
  };
  const out = walk(v) as T;
  return changed ? out : v;
}

/** The ids a value names ("media:<id>" strings). */
export function idsIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    const m = MEDIA_REF.exec(v);
    if (m) out.add(m[1]);
  } else if (Array.isArray(v)) v.forEach((x) => idsIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => idsIn(x, out));
  return out;
}

/** What a person said about the file of an id (use, loop, bpm, key, credit); empty when nothing. */
export const givenOf = (dir: string, id: string): MediaGiven => mediaTable(dir)[id]?.info ?? {};

/** Records what a person says about the file of an id: each field given replaces the one before, null removes it. */
export function setGiven(dir: string, id: string, patch: { [K in keyof MediaGiven]?: MediaGiven[K] | null }): MediaGiven {
  const t = { ...mediaTable(dir) };
  const e = t[id];
  if (!e) throw coded('media/missing', { name: id }, `no media ${id}`);
  const info: Record<string, unknown> = { ...e.info };
  for (const [k, v] of Object.entries(patch))
    if (v === null) delete info[k];
    else if (v !== undefined) info[k] = v;
  const { info: _old, ...rest } = e;
  t[id] = { ...rest, ...(Object.keys(info).length ? { info: info as MediaGiven } : {}) };
  save(dir, t);
  return t[id].info ?? {};
}

/** The colour interpretation of the file at p (media/x.mov, /media/x.mov or a linked video's absolute path), if it has
 * one. */
export function colourAt(dir: string, p: string): string | undefined {
  const t = mediaTable(dir);
  const id = idAt(t, rel(dir, p));
  return id ? t[id]!.colour : undefined;
}

/** Every file the project interprets, by its path (media/x.mov, or a linked video's absolute path): what a host that
 * reads no project files hands its engine (protocol `interpret`; the native engine reads library/media.json itself). */
export function colourTable(dir: string): Record<string, string> {
  return Object.fromEntries(Object.values(mediaTable(dir)).flatMap((e) => (e.colour ? [[e.path, e.colour] as const] : [])));
}

/** A listed file with its colour interpretation (interpret_media), when it has one. */
export function withColour<T extends { path: string }>(dir: string, r: T): T & { colour?: string; detected?: string } {
  const t = mediaTable(dir);
  const id = idAt(t, rel(dir, r.path));
  const e = id ? t[id] : undefined;
  return { ...r, ...(e?.colour ? { colour: e.colour } : {}), ...(e?.detected ? { detected: e.detected } : {}) };
}

/** What a search hit says of a file recorded in camera Log ("· Sony S-Log3 / S-Gamut3.Cine") or in a space of the
 * project's colour configuration ("· ARRI LogC4 (colour configuration)"), or nothing. */
export function logLine(dir: string, p: string): string {
  const colour = colourAt(dir, p);
  const space = configSpaceOf(colour);
  if (space !== undefined) return ` · ${space} (colour configuration)`;
  const it = interpretation(colour ?? '');
  return it ? ` · ${it.maker} ${it.name}` : '';
}

/** The words search finds a file recorded in camera Log or a config's space by: its maker, its curve and gamut, or
 * the space's name. */
export function logWords(dir: string, p: string): string[] {
  const colour = colourAt(dir, p);
  const space = configSpaceOf(colour);
  if (space !== undefined) return ['ocio', ...space.split(/[\s/_-]+/).filter(Boolean)];
  const it = interpretation(colour ?? '');
  return it ? ['log', it.id, it.maker, ...it.name.split(/[\s/]+/).filter(Boolean)] : [];
}

/** Records what the file of an id was recorded in (a colour interpretation's id, or ocio:<space> of the project's
 * colour configuration), or, null, that its tags say. */
export function setColour(dir: string, id: string, colour: string | null): void {
  const t = { ...mediaTable(dir) };
  if (!t[id]) throw new Error(`no media ${id}`);
  const { colour: _was, ...rest } = t[id];
  t[id] = colour ? { ...rest, colour } : rest;
  save(dir, t);
}

/** Records the package the file of an id came in from. */
export function setFrom(dir: string, id: string, from: MediaFrom): void {
  const t = { ...mediaTable(dir) };
  if (!t[id]) throw coded('media/missing', { name: id }, `no media ${id}`);
  t[id] = { ...t[id], from };
  save(dir, t);
}

/** The entry of the file at rel (media/…), if the project has one. */
export const entryAt = (dir: string, rel: string): MediaEntry | undefined => {
  const t = mediaTable(dir);
  const id = idAt(t, rel.replace(/^\//, ''));
  return id ? t[id] : undefined;
};

/** Says on the file's entry why its bytes are only here (or, null, that they are on their way): the room carries it to
 * every copy. False when the file has no entry or it already said so. */
export function setUpload(dir: string, rel: string, upload: MediaUpload | null): boolean {
  const t = { ...mediaTable(dir) };
  const id = idAt(t, rel.replace(/^\//, ''));
  if (!id) return false;
  const was = t[id]!.upload;
  if (JSON.stringify(was ?? null) === JSON.stringify(upload)) return false;
  const { upload: _, ...rest } = t[id]!;
  t[id] = upload ? { ...rest, upload } : rest;
  save(dir, t);
  return true;
}

type Listed = { kind: string; name: string; media?: string; duration?: number; placeholder?: string };

/** How many placeholders are worked out at once, each a run of ffmpeg. */
const AT_ONCE = 4;
/** How long one listing works them out for; the rest come on a later one. */
const WORK_MS = 1500;

/** Set where a Studio listens (server/http.ts): a listing then answers with the placeholders there are, the missing ones
 * are worked out after it, and `tell` says when some are in. Unset (the CLI, a test), a listing waits for them. */
export const placeholdersLater: { tell?: (dir: string) => void } = {};
/** The folders whose placeholders are being worked out after a listing. */
const working = new Set<string>();

type Still = { row: Listed; file: string; at: number; look?: Look };

async function workOut(ph: ReturnType<typeof placeholders>, left: Still[]): Promise<boolean> {
  let made = false;
  const until = Date.now() + WORK_MS;
  const next = async () => {
    for (let s = left.shift(); s && Date.now() < until; s = left.shift()) {
      const p = await ph.get(s.file, s.at, s.look);
      if (!p) continue;
      s.row.placeholder = p;
      made = true;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  ph.save();
  return made;
}

/** The library's rows with their placeholders (ops/placeholder.ts), drawn in their colour interpretation: a
 * picture's, and a video's of the frame 40% in (the one its card shows). */
export async function withPlaceholders<T extends Listed>(rows: T[], dir: string, outDir: string): Promise<T[]> {
  const ph = placeholders(outDir);
  const left: Still[] = [];
  for (const row of rows) {
    if (row.kind !== 'reference' && !(row.kind === 'media' && row.media === 'image')) continue;
    const file = path.resolve(dir, row.name);
    const look = await lookOf(dir, colourAt(dir, file));
    const had = ph.known(file, look?.key);
    if (had) row.placeholder = had.placeholder ?? undefined;
    else left.push({ row, file, at: row.kind === 'reference' ? +((row.duration ?? 0) * 0.4).toFixed(2) : 0, look });
  }
  if (!left.length) return rows;
  const { tell } = placeholdersLater;
  if (!tell) await workOut(ph, left);
  else if (!working.has(outDir)) {
    working.add(outDir);
    // rows of its own: the ones answered are on their way out already
    void workOut(
      ph,
      left.map((s) => ({ ...s, row: { ...s.row } })),
    )
      .then((made) => made && tell(dir))
      .catch(() => {}) // none kept (a folder deleted meanwhile): the next listing tries again
      .finally(() => working.delete(outDir));
  }
  return rows;
}
