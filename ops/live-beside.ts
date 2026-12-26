// This copy's side of two files put at one path (core/sync-beside.ts, docs/decisions/sync.md media case 13): its changes
// on their way and those not sent yet, on top of the room's project, go in beside another copy's file, and its file on
// disk is moved there before the other's is fetched over it. Its bytes may be nowhere else.
import fs from 'node:fs';
import path from 'node:path';
import { beside, landedAs, markFresh, rename, settled, type Known, type Names } from '../core/sync-beside.ts';
import { movedNames, nameNow, withMoved } from '../core/sync-names.ts';
import { applyAll, isBytes, same, type Change, type Files } from '../core/sync-patch.ts';
import { projectMove } from '../core/tsx-refactor.ts';
import type { Cached } from './cloud.ts';
import type { Flight } from './live-link.ts';
import { sameBytes } from './live-sealed.ts';
import { pickFiles, widen } from './live-files.ts';
import { comingPointer } from './media-later.ts';
import { fingerprint, onTheWay, type MediaEntry } from './media-ids.ts';

const TABLE = 'library/media.json';

/** This copy's change on its way as it goes on top of the room's project now: at the place a peer's move or file put
 * it. The change itself stays as it was sent, for its answer. */
export class Overlays {
  private readonly at = new WeakMap<Change[], Change[]>();
  /** shadow: the project the change is on. A copy started again has only the change as sent: where the room took it
   * already it is read from there, else it goes in as it did before. */
  of(flight: Flight | undefined, shadow: Files | null): Change[] {
    if (!flight) return [];
    const files = shadow ?? {};
    return this.at.get(flight.changes) ?? withMoved(files, beside(files, rename(flight.changes, landedAs(flight.changes, files))).changes);
  }

  /** The change on its way (sent; the flight, unless it landed) on top of the room's files now, and what it has under
   * another name there. dirty: the files changed here since, whose names are not free. */
  onTop(sent: Change[], flight: Flight | undefined, files: Files, dirty: Iterable<string>): { overlay: Change[]; names: Names } {
    if (!flight) return landed(sent, files);
    const moved = flight.refactor ? projectMove(files, sent, flight.refactor).changes : sent;
    const { changes, names } = beside(files, moved, dirty);
    const overlay = withMoved(files, changes);
    this.at.set(flight.changes, overlay);
    return { overlay, names };
  }
}

/** This copy's change as the room took it (files: its project with it), and what took another name there. */
export function landed(sent: Change[], files: Files): { overlay: Change[]; names: Names } {
  const names = landedAs(sent, files);
  return { overlay: nameNow(files, rename(sent, names)), names };
}

/** Another copy's files whose entries come before their bytes, noted while they are on their way (ops/media-ids.ts
 * awaited). news: what other copies changed; files: the room's project with it. */
export function expecting(dir: string, news: Change[], files: Files): void {
  const key = path.resolve(dir);
  const coming = onTheWay.get(key) ?? new Set<string>();
  const table = (files[TABLE] ?? {}) as Record<string, MediaEntry>;
  for (const c of news) {
    if (!c.path.length) coming.delete(c.file);
    if (c.file !== TABLE || 'del' in c) continue;
    for (const id of c.path.length ? [c.path[0]!] : Object.keys(table)) {
      const at = table[id]?.path;
      if (at?.startsWith('media/') && files[at] === undefined) coming.add(at);
    }
  }
  if (coming.size) onTheWay.set(key, coming);
  else onTheWay.delete(key);
}

/** What this copy knew to be there before the room's news: in the room's project, or in its own change on its way.
 * news: what comes now, when `shadow` is changed in place. */
export function known(shadow: Files, sent: Change[] = [], news: Change[] = []): Known {
  const mine = new Set(sent.filter((c) => 'value' in c && !c.path.length).map((c) => c.file));
  const added = new Set(news.filter((c) => shadow[c.file] === undefined).map((c) => c.file));
  const file = (f: string) => mine.has(f) || (shadow[f] !== undefined && !added.has(f));
  // the table as it was: copied only where it is about to change, since most of what comes is a keyframe being dragged
  const table = [...sent, ...news].some((c) => c.file === TABLE) ? pickFiles(shadow, [TABLE], sent)[TABLE] : shadow[TABLE];
  let paths: Set<string> | undefined;
  const entry = (f: string) => (paths ??= new Set(Object.values((table ?? {}) as Record<string, MediaEntry>).map((e) => e?.path))).has(f);
  const removed = new Map(news.filter((c) => 'del' in c && !c.path.length).map((c) => [c.file, shadow[c.file]]));
  return { file, entry, files: () => [...Object.keys(shadow), ...mine].filter(file), table, bytes: (f) => removed.get(f) ?? shadow[f] };
}

/** The bytes this copy's new entries name that the news removes: the same bytes another id had there, moved away by
 * another copy, are no change against the project before it, so nothing else says they are to stay (TwoMoves.tla). */
function still(dir: string, mine: Change[], was: Known, next: Files): Change[] {
  const ids = new Set(mine.flatMap((c) => (c.file === TABLE && 'value' in c && c.path[0] !== undefined ? [c.path[0]] : [])));
  if (!ids.size) return [];
  const table = pickFiles(next, [TABLE], mine)[TABLE];
  return [...ids].flatMap((id): Change[] => {
    const file = (table as Record<string, MediaEntry>)[id]?.path;
    const value = file && next[file] === undefined && !mine.some((c) => c.file === file) ? was.bytes(file) : undefined;
    return file && isBytes(value) && fs.existsSync(path.join(dir, file)) ? [{ file, path: [], value }] : [];
  });
}

/** This copy's changes not sent yet, as they go on top of the room's project (now) and its change on its way (next).
 * names: what that change has under another name already. sent: that change, or the one just answered. moved: a file here is under another name now, or
 * is to be sent again where it is. What the project names by where a file moved here was is put right in next (paths: the
 * files in it), as the room does when it takes the move. */
export function besideThese(dir: string, edits: Change[], was: Known, names: Names, now: Files, next: Files, paths: Set<string>, sent: Change[] = []) {
  const kept = still(dir, [...sent, ...edits], was, next);
  const marked = rename(markFresh([...edits, ...kept], was), names);
  // most of what is here says nothing of where a file is (a keyframe being dragged)
  const files = marked.some((c) => c.file === TABLE || 'fresh' in c || 'of' in c || 'id' in c || 'names' in c) ? { ...now, ...next } : now;
  const mine = files === now ? marked : settled(files, marked);
  const r = mine.some((c) => 'fresh' in c || 'id' in c || 'names' in c || c.file === TABLE)
    ? beside(files, mine)
    : { changes: mine, names: new Map() as Names };
  const all: Names = new Map([...names, ...r.names]);
  const follow = movedNames(files, r.changes);
  applyAll(widen(next, paths, now, follow), follow);
  return { mine: all.size ? [...r.changes, ...entries(dir, r.changes, all, next[TABLE] ?? now[TABLE])] : r.changes, moved: all.size + kept.length > 0 };
}

/** The entries of this copy's files that went to the room before their bytes did (a file that waits for the project's
 * key): each names the path its file is at now. A file is its entry's by its fingerprint, since the other copy's entry
 * names the same path. */
function entries(dir: string, mine: Change[], names: Names, table: unknown): Change[] {
  const files: Files = { [TABLE]: structuredClone(table ?? {}) };
  applyAll(
    files,
    mine.filter((c) => c.file === TABLE),
  );
  const out: Change[] = [];
  for (const [id, e] of Object.entries(files[TABLE] as Record<string, MediaEntry>)) {
    const [moved] = rename([{ file: TABLE, path: [id, 'path'], value: e.path }], names);
    if (moved!.value === e.path) continue;
    const abs = path.join(dir, e.path);
    if (fs.statSync(abs, { throwIfNoEntry: false })?.isFile() && fingerprint(abs).hash === e.hash) out.push(moved!);
  }
  return out;
}

/** Moves the files whose bytes the project wants at another path (have: as they are here, and after; want: as they are
 * to be), all at once, and answers from and to where: before anything is fetched over them, and nothing here is fetched again. */
export function moveHere(
  dir: string,
  files: Iterable<string>,
  have: Files,
  want: Files,
  coming: (file: string) => boolean,
  hashes: Record<string, Cached>,
): { from: string; to: string }[] {
  const all = [...files];
  const free = all.filter((f) => isBytes(have[f]) && !same(have[f], want[f]) && !sameBytes(have[f], want[f]) && !coming(f) && !comingPointer(dir, f));
  if (!free.length) return [];
  const steps: { part: string; from: string; to: string }[] = [];
  for (const to of all) {
    if (!isBytes(want[to]) || sameBytes(have[to], want[to])) continue;
    const k = free.findIndex((f) => sameBytes(have[f], want[to]) && fs.existsSync(path.join(dir, f)));
    if (k < 0) continue;
    const from = free.splice(k, 1)[0]!;
    const part = path.join(dir, `${from}.part-${process.pid}`);
    fs.renameSync(path.join(dir, from), part);
    steps.push({ part, from, to });
  }
  for (const { part, from, to } of steps) {
    const abs = path.join(dir, to);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.renameSync(part, abs);
    if (hashes[from]) hashes[to] = hashes[from];
    have[to] = want[to];
  }
  for (const { from } of steps) if (!steps.some((s) => s.to === from)) delete hashes[from];
  return steps;
}
