// Two copies that each put a new file at one path (docs/decisions/sync.md, media case 13): both files stay. A change
// that brings a file to a path its copy had nothing at says so (`fresh`: the file, or the folder it came in with, both
// new there): its entry in library/media.json, which goes first, and its bytes, which follow. Where another copy's
// file, or its entry, is at that path already with other bytes, the new one goes in beside it under a free name
// (`logo-2.png`, `robot-2/`), and what the same patch says of it (its entry, its folder and tags) names it there. The
// room does this for the change it takes, and a copy does it for its own changes on top of the room's project, so each
// keeps its file while its change is on its way. A room from before ignores `fresh`.
import { renameInValue } from './media-names.ts';
import { markNames, nameNow } from './sync-names.ts';
import type { Change } from './sync-patch.ts';
import { freeId, isTsxPath } from './tsx-tree.ts';

type Seg = string;
/** A change as this module reads one (core/sync-patch.ts Change). */
type Patch = { file: string; path: Seg[] } & (
  | { value: unknown; fresh?: string[]; id?: string; moved?: true; names?: Record<string, string> }
  | { del: true; of?: string; ids?: string[] }
  | { order: string[] }
);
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

/** The entries the changes move elsewhere, by id: where each was is free for another file of theirs. */
function movedAway(changes: Patch[], table: unknown): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const c of changes) {
    const [id, key] = c.path;
    const e = c.file === TABLE && id !== undefined && key === 'path' && isObj(table) ? table[id] : undefined;
    if (isEntry(e) && 'value' in c && c.value !== e.path) out.set(id!, e);
  }
  return out;
}

/** A change that puts a media file's bytes at its path. */
const isWhole = (c: Patch) => 'value' in c && !c.path.length && c.file.startsWith(MEDIA) && isBytes(c.value);
/** Where the file these bytes replace is now, when another copy moved it: they go there. */
function follows(c: Patch, table: unknown): string | undefined {
  const e = isWhole(c) && 'id' in c && typeof c.id === 'string' && isObj(table) ? table[c.id] : undefined;
  return isEntry(e) && e.path.startsWith(MEDIA) && e.path !== c.file ? e.path : undefined;
}

/** What was there before a change: files, and the paths entries name. */
export type Known = {
  file: (path: string) => boolean;
  entry: (path: string) => boolean;
  files: () => Iterable<string>;
  table: unknown;
  bytes: (path: string) => unknown;
};

/** The changes, those that put a file at a path under media/ with nothing there before saying what is new: the file, or
 * its folder in media/ when nothing of it was there; and those that remove or replace a file there saying which (`of` its
 * bytes, `ids` and `id` what named it). Bytes are new where no file was: their own entry went first. */
export function markFresh<C extends Change>(all: C[], was: Known): C[] {
  const changes = markNames(all, was.table);
  const away = movedAway(changes, was.table);
  const left = new Set([...away.values()].map((e) => e.path));
  const to = new Map(
    changes.flatMap((c) =>
      'value' in c && c.file === TABLE && c.path[1] === 'path' && away.has(c.path[0]!) ? [[c.value, away.get(c.path[0]!)!.path] as const] : [],
    ),
  );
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
    const old = 'del' in c && !c.path.length && c.file.startsWith(MEDIA) ? was.bytes(c.file) : undefined;
    if (isBytes(old)) {
      const ids = tableOf({ [TABLE]: was.table }).flatMap(([id, e]) => (e.path === c.file ? [id] : []));
      return { ...c, of: old.$bytes.sha256, ...(ids.length ? { ids } : {}) };
    }
    const fresh = new Set<string>();
    for (const p of puts(c, was.table)) {
      const entry = 'entry' in p;
      if (!p.file.startsWith(MEDIA) || (!(entry && left.has(p.file)) && (was.file(p.file) || (entry && was.entry(p.file))))) continue;
      const cut = p.file.indexOf('/', MEDIA.length) + 1;
      fresh.add(cut > 0 && isNew(p.file.slice(0, cut), entry) ? p.file.slice(0, cut) : p.file);
    }
    // a file deleted here, and another brought in under its name since, takes its id: it replaces that file too
    const id = isWhole(c) && !left.has(c.file) ? tableOf({ [TABLE]: was.table }).find(([, e]) => e.path === c.file)?.[0] : undefined;
    const marks = { ...(fresh.size ? { fresh: [...fresh].sort() } : {}), ...(id !== undefined && ![...fresh].some((f) => f.endsWith('/')) ? { id } : {}) };
    const from = to.get(c.file);
    const moved = isWhole(c) && from !== undefined && sameBytes(was.bytes(from), (c as { value: unknown }).value);
    return fresh.size || 'id' in marks || moved ? { ...c, ...marks, ...(moved ? { moved: true as const } : {}) } : c;
  });
}

/** What a change says is new that has this file: the file, or its folder. The hint comes from another device. */
function freshOf(c: Patch, file: string): string | undefined {
  const fresh: unknown = 'fresh' in c ? c.fresh : undefined;
  const has = (f: unknown): f is string => typeof f === 'string' && (f === file || (f.endsWith('/') && f.length > MEDIA.length && file.startsWith(f)));
  return file.startsWith(MEDIA) && Array.isArray(fresh) ? fresh.find(has) : undefined;
}

/** Whether what these files have at the path is another file than the one put there. away: the entries that leave their
 * places in the same change; what one leaves behind is not another file. */
function taken(files: Files, table: [string, Entry][], p: Put, away: Map<string, Entry>): boolean {
  const there = files[p.file];
  if ('bytes' in p) return isBytes(there) && !sameBytes(there, p.bytes);
  const at = table.filter(([id, e]) => e.path === p.file && !away.has(id));
  if (at.length) return !at.some(([id, e]) => id === p.id || samePrint(e, p.entry));
  if ([...away.values()].some((e) => e.path === p.file)) return false;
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
    ...('value' in c ? { value: isTsxPath(c.file) ? renameInValue(c.path, c.value, (s) => named(s, names)) : renamed(c.value, names) } : {}),
    ...('names' in c && isObj(c.names) ? { names: Object.fromEntries(Object.entries(c.names).map(([n, id]) => [named(n, names), id])) } : {}),
    ...('fresh' in c && Array.isArray(c.fresh) ? { fresh: c.fresh.map((f) => (typeof f === 'string' ? named(f, names) : f)) } : {}),
  }));
}

const split = (what: string) => {
  if (what.endsWith('/')) return [what.slice(0, -1), '/'] as const;
  const dot = what.lastIndexOf('.');
  return dot > what.lastIndexOf('/') + 1 ? ([what.slice(0, dot), what.slice(dot)] as const) : ([what, ''] as const);
};

/** The changes as they go into these files, and what took another name on the way. also: paths taken besides. */
export function beside<C extends Change>(files: Files, changes: C[], also: Iterable<string> = []): { changes: C[]; names: Names } {
  const names: Names = new Map();
  if (!changes.some((c) => 'fresh' in c || 'id' in c)) return { changes: nameNow(files, changes), names };
  const table = tableOf(files);
  const away = movedAway(changes, files[TABLE]);
  for (const c of changes) {
    const to = follows(c, files[TABLE]);
    if (to !== undefined) names.set(c.file, to);
    for (const p of puts(c, files[TABLE])) {
      const what = freshOf(c, p.file);
      if (what === undefined || names.has(what) || !taken(files, table, p, away)) continue;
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
  return { changes: nameNow(files, rename(changes, names)), names };
}

/** The changes as the room takes them (hub/room.ts): in beside what is there, and as every copy is told them. */
export function placed(files: Files, changes: Change[]): Change[] {
  const all = settled(files, changes);
  const said = (c: Change) => 'fresh' in c || 'of' in c || 'id' in c || 'moved' in c || 'names' in c || (c.file === TABLE && c.path[1] === 'was');
  if (!all.some(said)) return all;
  return beside(files, all).changes.map((c) => {
    if (!said(c)) return c;
    const change = { ...c };
    if ('value' in change) {
      delete change.fresh;
      delete change.id;
      delete change.moved;
      delete change.names;
    }
    if ('of' in change) {
      delete change.of;
      delete change.ids;
    }
    return change;
  });
}

/** The changes with what they say of files at other paths than when they were made: in the room, and in a copy whose
 * changes are not sent yet. */
export const settled = (files: Files, changes: Change[]): Change[] => moves(files, stillThere(files, withNew(files, changes)));

/** The changes with what replaced a file where it was going along when they move it (formal/media-ids/Replaced.tla). */
function withNew(files: Files, changes: Change[]): Change[] {
  if (!changes.some((c) => 'moved' in c)) return changes;
  const table = tableOf(files);
  const now = new Map<string, Pointer>(); // by the path it goes to
  const gone = new Map<string, string>(); // by the path it leaves: the bytes there
  for (const [id, e] of movedAway(changes, files[TABLE])) {
    const to = changes.find((c) => c.file === TABLE && c.path[0] === id && c.path[1] === 'path');
    const there = files[e.path];
    if (!to || !('value' in to) || !isBytes(there) || table.some(([x, o]) => x !== id && o.path === e.path)) continue;
    now.set(to.value as string, there);
    gone.set(e.path, there.$bytes.sha256);
  }
  return changes.map((c): Change => {
    if ('del' in c && c.of !== undefined && gone.has(c.file)) return { ...c, of: gone.get(c.file)! };
    return 'moved' in c && now.has(c.file) && !c.path.length ? { ...c, value: now.get(c.file)! } : c;
  });
}

/** The changes without the removals of a file that is another one now: put there meanwhile by a copy that knew the one
 * removed was gone, or replacing it; or the same bytes brought in there again once the one removed was moved, which only
 * the ids tell apart (formal/media-ids/TwoMoves.tla Whose). */
const stillThere = (files: Files, changes: Change[]): Change[] => {
  const table = changes.some((c) => 'ids' in c) ? tableOf(files) : [];
  const other = (c: Change) => {
    if (!('del' in c) || c.of === undefined || c.path.length || !isBytes(files[c.file])) return false;
    if ((files[c.file] as Pointer).$bytes.sha256 !== c.of) return true;
    const ids: unknown = c.ids; // from another device
    const here = Array.isArray(ids) ? table.filter(([, e]) => e.path === c.file) : [];
    return here.length > 0 && !here.some(([id]) => (ids as unknown[]).includes(id));
  };
  return changes.some(other) ? changes.filter((c) => !other(c)) : changes;
};

/** A file moved while another copy changed what is where it was, or where it went (formal/media-ids/TwoMoves.tla). A move
 * is whole in one change (ops/live-keep.ts batch): the entry's new path, the bytes there, the old path gone.
 * - Moved by two copies at once, the later move is where it goes, and the earlier one's file, which no id names from then
 *   on, goes with it. The change says nothing of it: its copy moved the file from elsewhere.
 * - The path it leaves is not removed where another id names the same bytes there by now (`stillThere`). */
function moves(files: Files, changes: Change[]): Change[] {
  if (!changes.some((c) => c.file === TABLE)) return changes;
  const table = tableOf(files);
  const put = new Map(changes.flatMap((c) => ('value' in c && !c.path.length && isBytes(c.value) ? [[c.file, c.value] as const] : [])));
  const paths = new Map(changes.flatMap((c) => puts(c, files[TABLE]).flatMap((p) => ('entry' in p ? [[p.id, p.file] as const] : []))));
  const moved = table.filter(([id, e]) => paths.has(id) && paths.get(id) !== e.path && put.has(paths.get(id)!));
  if (!moved.length) return changes;
  const named = new Set([...paths.values(), ...table.flatMap(([id, e]) => (paths.has(id) ? [] : [e.path]))]);
  const isMoved = (file: string) => moved.some(([id]) => sameBytes(files[file], put.get(paths.get(id)!)));
  const said = new Set(changes.map((c) => c.file));
  const left = new Set(moved.map(([, e]) => e.path).filter((f) => f.startsWith(MEDIA) && !said.has(f) && !named.has(f) && isMoved(f)));
  return [...changes, ...[...left].map((file): Change => ({ file, path: [], del: true }))];
}

/** What took another name when the room took these (sent), read from its files with them: an entry's by its id, and
 * bytes' by the bytes, in the same folder. */
export function landedAs(sent: Patch[], landed: Files): Names {
  const names: Names = new Map();
  if (!sent.some((c) => 'fresh' in c || 'id' in c)) return names;
  const table = Object.fromEntries(tableOf(landed));
  for (const c of sent) {
    const at = follows(c, landed[TABLE]);
    if (at !== undefined && 'value' in c && sameBytes(landed[at], c.value)) names.set(c.file, at);
    for (const p of puts(c, landed[TABLE])) {
      const what = freshOf(c, p.file);
      if (what === undefined || names.has(what)) continue;
      const rest = p.file.slice(what.length);
      let to: string | undefined;
      if ('entry' in p) {
        to = table[p.id]?.path;
        // a file moved, not a new one: where its entry names another place than one beside, the move is not there yet
        const [stem, end] = split(what);
        if (c.path.length > 1 && to !== undefined && !(to.startsWith(stem + '-') && /^\d+$/.test(to.slice(stem.length + 1, to.length - (end + rest).length))))
          continue;
      }
      if ('bytes' in p && landed[p.file] !== undefined && !sameBytes(landed[p.file], p.bytes)) {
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
