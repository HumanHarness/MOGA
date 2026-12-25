// Missing files (FR1), as After Effects and Premiere name offline footage: a file an element (or an asset) names that is
// not in the project and not coming (a sample's video lost from the browser's storage, a picture deleted by hand, a
// linked video moved away). They are listed with where they are used (missingMedia) and pointed at a file again
// (relinkMedia): the id stays, so every element that names "media:<id>" shows the new file with no document changed.
// One that came from MOGA Hub (a package, or the project package the project was opened from) can be downloaded again
// (refetchMedia). Files still to come from the web are media-later's, and files only on another device (their entry
// says why, ops/media-machine.ts) are media-state's `elsewhere`: neither is missing.
import fs from 'node:fs';
import path from 'node:path';
import { docLayers } from '../core/core.ts';
import type { MissingFile, MissingUse, Relinked } from '../core/library.ts';
export type { MissingFile, MissingUse, Relinked } from '../core/library.ts';
import type { Doc } from '../core/types.ts';
import { download, type Download } from './download.ts';
import { hubUrl, info, parseRef } from './hub.ts';
import { addLater, dropLater, fetchLater, mediaLater } from './media-later.ts';
import { liveMedia } from './media-away.ts';
import { idOf, known, mediaTable, MEDIA_REF, pathOf, repoint, type MediaFrom } from './media-ids.ts';
import { readAny } from './package-format.ts';
import type { Project } from './project.ts';
import { mediaNames } from '../core/media-names.ts';
import { tsxFiles } from './tsx-files.ts';
import { parseTsx } from './tsx-format-reader.ts';
import { followMoves } from './media-follow.ts';
import { nowNamed } from './media-now.ts';
import { kindInMedia, mediaKind, type MediaKind } from './references.ts';
import { relPath } from './rel.ts';
import { writeFileAtomic } from './write-atomic.ts';

const abs = (dir: string, p: string) => (path.isAbsolute(p) ? p : path.join(dir, ...p.split('/')));
const isFile = (f: string) => !!fs.statSync(f, { throwIfNoEntry: false })?.isFile();
/** A path as a document names a project file (/media/x.webp, media/x.webp), as the project names it (media/x.webp). */
const asRel = (s: string) => s.replace(/^\/(?=media\/)/, '');
const pathLike = (s: string) => (/^\/?media\/[^\0]+$/.test(s) && !s.includes('..')) || path.isAbsolute(s);

/** The project a package came from, as moga.json "from" names it (a project opened from a project package). */
function projectFrom(p: Project): { package: string; version: string } | undefined {
  const f = (p.config as { from?: { package?: unknown; version?: unknown } }).from;
  return f && typeof f.package === 'string' && typeof f.version === 'string' ? { package: f.package, version: f.version } : undefined;
}

/** Every string a value holds that names a file: "media:<id>" or a path. */
function named(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    if (MEDIA_REF.test(v) || pathLike(v)) out.add(v);
  } else if (Array.isArray(v)) v.forEach((x) => named(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'html') named(x, out);
  return out;
}

/** The files the project's compositions and assets name that are not there, each with where it is used. */
export function missingMedia(p: Project): MissingFile[] {
  const dir = p.dir;
  const table = mediaTable(dir);
  // still to come: from the web it was opened from, or left in the cloud by live sync (the web version), not missing
  const coming = new Set([...mediaLater(dir).map((x) => x.path), ...Object.keys(liveMedia(dir).away ?? {})]);
  const linked = new Set((p.config.references ?? []).map((r) => path.resolve(dir, r)));
  const fromProject = projectFrom(p);
  const found = new Map<string, MissingFile>();
  // whether a name is a missing file: undefined when it is there (or coming), else its entry (made once)
  const check = (s: string): MissingFile | undefined => {
    if (found.has(s)) return found.get(s);
    const ref = MEDIA_REF.exec(s);
    let at: string | undefined, id: string | undefined;
    if (ref) {
      id = ref[1];
      // an id the project does not have is lint's media/unknown: there is no file it was to point at
      if (!table[id]) return undefined;
      at = pathOf(dir, id);
    } else {
      // a linked video by its path is named by its id once read; a plain absolute path that is no link is not a file
      if (path.isAbsolute(s) && !s.startsWith('/media/') && !linked.has(path.resolve(s))) return undefined;
      at = path.isAbsolute(s) && !s.startsWith('/media/') ? path.resolve(s) : asRel(s);
    }
    if (!at || isFile(abs(dir, at)) || coming.has(at)) return undefined;
    // a linked video is outside media/; anything under it is a file of some kind
    const kind = path.isAbsolute(at) ? mediaKind(at) : kindInMedia(at);
    if (!kind) return undefined;
    const e = id ? table[id] : Object.values(table).find((x) => x.path === at);
    // its bytes are only on another device, which says why (media-machine.ts elsewhere): not missing
    if (e?.upload) return undefined;
    const outside = path.isAbsolute(at);
    const from = outside ? undefined : (e?.from ?? fromProject);
    const m: MissingFile = {
      src: s,
      ...(id ? { id } : {}),
      path: at,
      name: path.basename(at),
      kind,
      bytes: e?.bytes ?? 0,
      ...(outside ? { linked: true as const } : {}),
      ...(from ? { from: { package: from.package, version: from.version } } : {}),
      uses: [],
    };
    found.set(s, m);
    return m;
  };
  const useOf = (m: MissingFile, use: MissingUse) => {
    const same = m.uses.find((u) => 'composition' in u && 'composition' in use && u.composition === use.composition);
    if (same && 'composition' in same && 'composition' in use) same.elements.push(...use.elements.filter((x) => !same.elements.includes(x)));
    else if (!m.uses.some((u) => 'asset' in u && 'asset' in use && u.asset === use.asset)) m.uses.push(use);
  };
  for (const n of p.list('compositions')) {
    let d: Doc;
    try {
      d = p.get('compositions', n) as Doc;
    } catch {
      continue;
    }
    const seen = new Set<string>();
    for (const { layer: l } of docLayers(d))
      for (const s of named(l.props)) {
        const m = check(s);
        if (!m) continue;
        useOf(m, { composition: n, elements: [l.id] });
        seen.add(s);
      }
    // named outside any element (the composition's own fields)
    for (const s of named({ ...d, elements: [] })) {
      const m = check(s);
      if (m && !seen.has(s)) useOf(m, { composition: n, elements: [] });
    }
  }
  for (const file of tsxFiles(dir)) {
    let names;
    try {
      names = mediaNames(parseTsx(fs.readFileSync(path.join(dir, file), 'utf8')));
    } catch {
      continue;
    }
    // a part is of the film its folder is named after
    const composition = file.replace(/^compositions\//, '').replace(/(\/.*)?\.tsx$/, '');
    for (const { element, name } of names) {
      const at = name.startsWith('../') ? path.resolve(dir, name) : asRel(name);
      if (isFile(abs(dir, at))) {
        known(dir, at);
        continue;
      }
      // found again a moment ago, by another name of it in this file
      if (nowNamed(dir)(name) !== undefined) continue;
      const id = Object.entries(mediaTable(dir)).find(([, e]) => e.path === at)?.[0];
      const m = check(id ? `media:${id}` : name);
      if (m) useOf(m, { composition, elements: element ? [element] : [] });
    }
  }
  for (const [n, a] of Object.entries(p.assets()))
    for (const s of named(a.props)) {
      const m = check(s);
      if (m) useOf(m, { asset: n });
    }
  // one file named both by its id and by an old path is listed once, by its id
  const out = [...found.values()].filter((m) => m.uses.length);
  return out.filter((m) => m.id || !out.some((x) => x.id && x.path === m.path)).sort((a, b) => a.path.localeCompare(b.path));
}

/** The missing file a name (media:<id>, a bare id, or a path) is, or an error that says why it is not one. */
function missingOne(p: Project, media: string): MissingFile {
  const all = missingMedia(p);
  const id = MEDIA_REF.exec(media)?.[1] ?? (mediaTable(p.dir)[media] ? media : undefined);
  const hit = id ? all.find((m) => m.id === id) : all.find((m) => m.src === media || m.path === asRel(media) || m.name === media);
  if (!hit) throw new Error(`${media} is not a missing file of this project (missing_media lists them)`);
  return hit;
}

export type Replacement = { path: string } | { bytes: Uint8Array; name: string };

/** Where a file brought in to stand for a missing one goes: beside where the missing one was (media/…), under its own
 * name, or with -2, -3… when another file has that name. */
function placeFor(dir: string, was: string, name: string, bytes: Uint8Array): string {
  const folder = was.startsWith('media/') ? path.posix.dirname(was) : 'media';
  const stem = name.replace(/\.[^.]+$/, ''),
    ext = path.extname(name);
  for (let k = 1; ; k++) {
    const rel = `${folder}/${k === 1 ? name : `${stem}-${k}${ext}`}`;
    const f = abs(dir, rel);
    if (!isFile(f)) return rel;
    // the same bytes already there: that file is it
    const have = fs.readFileSync(f);
    if (have.length === bytes.length && Buffer.compare(have, Buffer.from(bytes)) === 0) return rel;
  }
}

/** Puts the replacement in the project and points the missing file's id at it. A file named by an old path (no id)
 * gets an id; rewrite names the documents that still name it by that path, to be written with media:<id>. */
function relinkOne(p: Project, m: MissingFile, r: Replacement, rewrite: (from: string, to: string) => void): { src: string; id: string; path: string } {
  const dir = p.dir;
  const name = 'name' in r ? r.name : path.basename(r.path);
  if (!/^[^/\\\0]{1,128}$/.test(name) || name.startsWith('.')) throw new Error(`not a file name: ${name}`);
  const kind = kindInMedia(name);
  if (kind !== m.kind) throw new Error(`${m.name} is ${a(m.kind)}: relink it to ${a(m.kind)} too, not ${a(kind)}`);
  let to: string;
  if ('path' in r && m.linked && kind === 'video') {
    // a linked video stays linked, at its new place
    to = path.resolve(r.path);
    const f = path.join(dir, 'moga.json');
    const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
    const refs = ((cfg.references ?? []) as string[]).filter((x) => path.resolve(dir, x) !== path.resolve(m.path));
    cfg.references = [...new Set([...refs, to])];
    writeFileAtomic(f, JSON.stringify(cfg, null, 2) + '\n');
    p.config.references = cfg.references;
  } else {
    const inside = 'path' in r ? relPath(dir, path.resolve(r.path)) : '';
    if ('path' in r && inside.startsWith('media/') && !inside.startsWith('..')) to = inside;
    else {
      const bytes = 'bytes' in r ? r.bytes : fs.readFileSync(r.path);
      to = placeFor(dir, m.path, name, bytes);
      const f = abs(dir, to);
      if (!isFile(f)) {
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, bytes);
      }
    }
  }
  // a file the web was still to bring is not brought over the one chosen
  if (!m.linked) dropLater(dir, m.path);
  if (m.id) {
    repoint(dir, m.id, to);
    return { src: `media:${m.id}`, id: m.id, path: to };
  }
  const id = idOf(dir, to)!;
  rewrite(m.src, `media:${id}`);
  return { src: `media:${id}`, id, path: to };
}

const a = (k: MediaKind) =>
  ({ video: 'a video', image: 'a picture', audio: 'a sound', subtitle: 'a subtitle file', lut: 'a colour look (.cube)', file: 'a file' })[k];

/**
 * Points a missing file at another: the id stays, so every element that shows it shows the new file. Given by path, the
 * other missing files whose names are in the same folder are relinked too (as an editor finds the rest of a moved
 * folder), and listed in also.
 */
export function relinkMedia(p: Project, media: string, r: Replacement, rewrite: (from: string, to: string) => void): Relinked {
  const m = missingOne(p, media);
  if ('path' in r && !isFile(r.path)) throw new Error(`no file at ${r.path}`);
  const done = relinkOne(p, m, r, rewrite);
  const also: Relinked['also'] = [];
  if ('path' in r)
    for (const o of missingMedia(p)) {
      const f = path.join(path.dirname(path.resolve(r.path)), o.name);
      if (o.kind === kindInMedia(f) && isFile(f)) also.push(relinkOne(p, o, { path: f }, rewrite));
    }
  followMoves(p.dir);
  return { ...done, name: path.basename(done.path), also };
}

/** Downloads a missing file again from where it came: the web the project was opened from (still listed to come), or
 * the MOGA Hub package it came in (or the project package the project was opened from). */
export async function refetchMedia(
  p: Project,
  media: string,
  o: { onProgress?: (d: Download) => void; signal?: AbortSignal } = {},
): Promise<{ src: string; path: string }> {
  const m = missingOne(p, media);
  if (m.linked) throw new Error(`${m.name} is a video linked where it was on this computer: relink it to where it is now`);
  if (!m.from) throw new Error(`${m.name} did not come from MOGA Hub, so it cannot be downloaded again: relink it to a file`);
  const { name, version } = parseRef(`${m.from.package}@${m.from.version}`);
  const pkg = await info(name);
  const v = pkg.versions.find((x) => x.version === version) ?? pkg.versions.find((x) => x.version === pkg.version);
  if (!v || v.state !== 'listed') throw new Error(`${name}@${version} is no longer on MOGA Hub: relink ${m.name} to a file`);
  const bytes = await download(`${hubUrl()}/v1/blobs/${v.hash}`, { label: `${name}@${v.version}`, project: path.resolve(p.dir), signal: o.signal });
  const { manifest, files, remote } = readAny(bytes);
  // the file at the same place in the package, else the one of the same name (a bundle files it under its own folder)
  const keys = Object.keys(manifest.files).filter((k) => k.startsWith('media/'));
  const key = keys.find((k) => k === m.path) ?? keys.find((k) => path.posix.basename(k) === m.name);
  if (!key) throw new Error(`${name}@${v.version} does not hold ${m.name}: relink it to a file`);
  if (files[key]) {
    const f = abs(p.dir, m.path);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, files[key]);
  } else {
    addLater(p.dir, [
      { path: m.path, size: remote[key].size, from: { hub: hubUrl(), package: manifest.hash, sha256: manifest.files[key], chunks: remote[key].chunks } },
    ]);
    await fetchLater(p.dir, { only: m.path, onProgress: o.onProgress, signal: o.signal });
  }
  if (m.id) repoint(p.dir, m.id, m.path);
  return { src: m.src, path: m.path };
}

/** A missing file as a row of the library (browse): where it was, marked, to relink or download again. */
export function missingRow(m: MissingFile, folderOf: (kind: string, name: string) => string) {
  const kind = m.kind === 'video' ? ('reference' as const) : ('media' as const);
  return {
    kind,
    name: m.path,
    title: m.name,
    detail: `素材 · 文件丢失 · 用在 ${m.uses.length} 处`,
    media: m.kind,
    folder: folderOf(kind, m.path),
    tags: [] as string[],
    missing: { src: m.src, refetch: !!m.from, uses: m.uses.length },
  };
}

export type { MediaFrom };
