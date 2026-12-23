// Two copies that each put a new file at one path (docs/decisions/sync.md, media case 13): both files stay. A change
// that brings a file to a path its copy had nothing at says so (`fresh`: the file, or the folder it came in with, both
// new there): its entry in library/media.json, which goes first, and its bytes, which follow. Where another copy's
// file, or its entry, is at that path already with other bytes, the new one goes in beside it under a free name
// (`logo-2.png`, `robot-2/`), and what the same patch says of it (its entry, its folder and tags) names it there. The
// room does this for the change it takes, and a copy does it for its own changes on top of the room's project, so each
// keeps its file while its change is on its way. A room from before ignores `fresh`.
import { freeId } from './tsx-tree.ts';

type Seg = string;
/** A change as this module reads one (core/sync-patch.ts Change). */
type Patch = { file: string; path: Seg[] } & ({ value: unknown; fresh?: string[] } | { del: true } | { order: string[] });
type Files = Record<string, unknown>;
/** Files and folders (ending in /) under another path now: from, to. */
export type Names = Map<string, string>;

const MEDIA = 'media/';
const TABLE = 'library/media.json';
/** Up to this size an entry's hash is the start of the whole file's (ops/media-ids.ts fingerprint). */
const WHOLE = 1 << 20;
type Pointer = { $bytes: { size: number; sha256: string } };
type Entry = { path: string; bytes: number; hash: string };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isBytes = (v: unknown): v is Pointer => isObj(v) && isObj(v.$bytes);
const isEntry = (v: unknown): v is Entry => isObj(v) && typeof v.path === 'string';
const sameBytes = (a: unknown, b: unknown) => isBytes(a) && isBytes(b) && a.$bytes.size === b.$bytes.size && a.$bytes.sha256 === b.$bytes.sha256;
const samePrint = (a: Entry, b: Entry) => a.bytes === b.bytes && a.hash === b.hash;
/** Whether an entry is of these bytes, as far as it can say: of a long file it cannot. */
const isPrint = (e: Entry, v: Pointer) => e.bytes === v.$bytes.size && e.bytes <= WHOLE && v.$bytes.sha256.replace(/^sha256-/, '').startsWith(e.hash);
const tableOf = (files: Files) => Object.entries(isObj(files[TABLE]) ? files[TABLE] : {}).filter((x): x is [string, Entry] => isEntry(x[1]));

/** A file a change puts at a path: by its bytes, or by its entry (with its id). */
type Put = { file: string; bytes: Pointer } | { file: string; id: string; entry: Entry };
/** table: the entries the change is on, for one that only names an entry's new path. */
function puts(c: Patch, table: unknown): Put[] {
  if (!('value' in c)) return [];
  if (!c.path.length && isBytes(c.value)) return [{ file: c.file, bytes: c.value }];
  if (c.file !== TABLE) return [];
  const [id, key] = c.path;
  if (id === undefined) return isObj(c.value) ? Object.entries(c.value).flatMap(([k, e]) => (isEntry(e) ? [{ file: e.path, id: k, entry: e }] : [])) : [];
  if (key === undefined) return isEntry(c.value) ? [{ file: c.value.path, id, entry: c.value }] : [];
  const e = isObj(table) ? table[id] : undefined;
  return key === 'path' && typeof c.value === 'string' && isEntry(e) ? [{ file: c.value, id, entry: { ...e, path: c.value } }] : [];
}

/** What was there before a change: files, and the paths entries name. */
export type Known = { file: (path: string) => boolean; entry: (path: string) => boolean; files: () => Iterable<string>; table: unknown };

/** The changes, those that put a file at a path under media/ with nothing there before saying what is new: the file, or
 * its folder in media/ when nothing of it was there. Bytes are new where no file was: their own entry went first. */
export function markFresh<C extends Patch>(changes: C[], was: Known): C[] {
  const folders = new Map<string, boolean>();
  const isNew = (folder: string, entries: boolean) => {
    const key = `${entries} ${folder}`;
    if (!folders.has(key)) {
      const named = entries && isObj(was.table) ? Object.values(was.table).flatMap((e) => (isEntry(e) && was.entry(e.path) ? [e.path] : [])) : [];
      folders.set(key, ![...was.files(), ...named].some((f) => f.startsWith(folder)));
    }
    return folders.get(key)!;
  };
  return changes.map((c) => {
    const fresh = new Set<string>();
    for (const p of puts(c, was.table)) {
      const entry = 'entry' in p;
      if (!p.file.startsWith(MEDIA) || was.file(p.file) || (entry && was.entry(p.file))) continue;
      const cut = p.file.indexOf('/', MEDIA.length) + 1;
      fresh.add(cut > 0 && isNew(p.file.slice(0, cut), entry) ? p.file.slice(0, cut) : p.file);
    }
    return fresh.size ? { ...c, fresh: [...fresh].sort() } : c;
  });
}

/** What a change says is new that has this file: the file, or its folder. The hint comes from another device. */
function freshOf(c: Patch, file: string): string | undefined {
  const fresh: unknown = 'fresh' in c ? c.fresh : undefined;
  const has = (f: unknown): f is string => typeof f === 'string' && (f === file || (f.endsWith('/') && f.length > MEDIA.length && file.startsWith(f)));
  return file.startsWith(MEDIA) && Array.isArray(fresh) ? fresh.find(has) : undefined;
}

/** Whether what these files have at the path is another file than the one put there. */
function taken(files: Files, table: [string, Entry][], p: Put): boolean {
  const there = files[p.file];
  if ('bytes' in p) return isBytes(there) && !sameBytes(there, p.bytes);
  const at = table.filter(([, e]) => e.path === p.file);
  if (at.length) return !at.some(([id, e]) => id === p.id || samePrint(e, p.entry));
  return isBytes(there) && !isPrint(p.entry, there);
}

/** A path, or a string naming one as documents do (/media/x, media:media/x), under its new name. */
function named(s: string, names: Names): string {
  const [, lead, file] = /^(media:|\/)?(media\/[^]*)$/.exec(s) ?? [];
  if (file === undefined) return s;
  for (const [from, to] of names) if (file === from || (from.endsWith('/') && file.startsWith(from))) return (lead ?? '') + to + file.slice(from.length);
  return s;
}
function renamed(v: unknown, names: Names): unknown {
  if (typeof v === 'string') return named(v, names);
  if (Array.isArray(v)) return v.map((x) => renamed(x, names));
  if (!v || typeof v !== 'object' || isBytes(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [named(k, names), renamed(x, names)]));
}
/** The changes with every file that is under another name now named by it: their own files, and the values and keys of
 * documents that are its path. */
export function rename<C extends Patch>(changes: C[], names: Names): C[] {
  if (!names.size) return changes;
  return changes.map((c) => ({
    ...c,
    file: named(c.file, names),
    path: c.path.map((s) => named(s, names)),
    ...('value' in c ? { value: renamed(c.value, names) } : {}),
    ...('fresh' in c && Array.isArray(c.fresh) ? { fresh: c.fresh.map((f) => (typeof f === 'string' ? named(f, names) : f)) } : {}),
  }));
}

const split = (what: string) => {
  if (what.endsWith('/')) return [what.slice(0, -1), '/'] as const;
  const dot = what.lastIndexOf('.');
  return dot > what.lastIndexOf('/') + 1 ? ([what.slice(0, dot), what.slice(dot)] as const) : ([what, ''] as const);
};

/** The changes as they go into these files, and what took another name on the way. also: paths taken besides. */
export function beside<C extends Patch>(files: Files, changes: C[], also: Iterable<string> = []): { changes: C[]; names: Names } {
  const names: Names = new Map();
  if (!changes.some((c) => 'fresh' in c)) return { changes, names };
  const table = tableOf(files);
  for (const c of changes) {
    for (const p of puts(c, files[TABLE])) {
      const what = freshOf(c, p.file);
      if (what === undefined || names.has(what) || !taken(files, table, p)) continue;
      // free among the room's files and entries and what this patch puts there, a file or a folder alike
      const all = [
        ...Object.keys(files),
        ...table.map(([, e]) => e.path),
        ...changes.flatMap((x) => [x.file, ...puts(x, files[TABLE]).map((q) => q.file)]),
        ...also,
      ];
      const [stem, end] = split(what);
      const held = new Set(
        all.flatMap((f) => (f.startsWith(stem) ? [end === '/' ? f.slice(0, (f + '/').indexOf('/', stem.length)) : f.slice(0, f.length - end.length)] : [])),
      );
      for (const to of names.values()) held.add(split(to)[0]);
      names.set(what, freeId(stem, held) + end);
    }
  }
  return { changes: rename(changes, names), names };
}

/** The changes as the room takes them (hub/room.ts): in beside what is there, and as every copy is told them. */
export function placed<C extends Patch>(files: Files, changes: C[]): C[] {
  if (!changes.some((c) => 'fresh' in c)) return changes;
  return beside(files, changes).changes.map((c) => {
    if (!('fresh' in c)) return c;
    const change = { ...c };
    delete change.fresh;
    return change;
  });
}

/** What took another name when the room took these (sent), read from its files with them: an entry's by its id, and
 * bytes' by the bytes, in the same folder. */
export function landedAs(sent: Patch[], landed: Files): Names {
  const names: Names = new Map();
  if (!sent.some((c) => 'fresh' in c)) return names;
  const table = Object.fromEntries(tableOf(landed));
  for (const c of sent) {
    for (const p of puts(c, landed[TABLE])) {
      const what = freshOf(c, p.file);
      if (what === undefined || names.has(what)) continue;
      const rest = p.file.slice(what.length);
      let to: string | undefined;
      if ('entry' in p) to = table[p.id]?.path;
      else if (landed[p.file] !== undefined && !sameBytes(landed[p.file], p.bytes)) {
        const [stem, end] = split(what);
        const dir = stem.slice(0, stem.lastIndexOf('/') + 1);
        to = Object.keys(landed)
          .filter(
            (f) =>
              f.startsWith(dir) &&
              f.endsWith(end + rest) &&
              sameBytes(landed[f], p.bytes) &&
              !f.slice(dir.length, f.length - (end + rest).length).includes('/'),
          )
          .sort((a, b) => Number(b.startsWith(stem)) - Number(a.startsWith(stem)) || a.length - b.length || (a < b ? -1 : 1))[0];
      }
      if (to !== undefined && to !== p.file && to.endsWith(rest)) names.set(what, to.slice(0, to.length - rest.length));
    }
  }
  return names;
}
