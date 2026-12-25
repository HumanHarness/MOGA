// Where the file a TSX name meant is now (issue #2680). TSX names a file by its path; the media table keeps where each
// file was (MediaEntry.was), so a name that still says an old place is read as the new one: in the films, which are
// written so (ops/media-follow.ts), and in what history kept of them, so going back to an earlier text does not go back
// to a place that is empty (ops/history.ts). The table itself is no part of history.
import fs from 'node:fs';
import path from 'node:path';
import { leftPlaces, renameMedia } from '../core/media-names.ts';
import { formatFile, parseFile } from '../core/sync-patch.ts';
import { isTree, isTsxPath } from '../core/tsx-tree.ts';
import { fingerprint, mediaTable, tsxSrc } from './media-ids.ts';

/** A name in TSX as the media table has paths: in the project from its folder, one outside it absolute. */
export const asKept = (dir: string, name: string) => {
  const at = name.replace(/^\/(?=media\/)/, '');
  return at.startsWith('../') ? path.resolve(dir, at) : at;
};

/** Where the file that was at a path is now, for each path no file of the table is at. */
export const gone = (dir: string): Map<string, string> =>
  leftPlaces(Object.values(mediaTable(dir)), (old, e) => {
    const f = path.resolve(dir, old);
    const print = fs.existsSync(f) ? fingerprint(f) : null;
    return !!print && (print.bytes !== e.bytes || print.hash !== e.hash);
  });

/** A name in TSX as it is to be written now; undefined when it stays. */
export function nowNamed(dir: string, left = gone(dir)): (name: string) => string | undefined {
  return (name) => {
    const now = left.get(asKept(dir, name));
    return now === undefined ? undefined : tsxSrc(dir, now);
  };
}

/** A parsed file with its names as they are now; anything that is no TSX tree as it is. */
export function withNamesNow<T>(dir: string, v: T): T {
  if (!isTree(v)) return v;
  const left = gone(dir);
  return left.size ? (renameMedia(v, nowNamed(dir, left)) as T) : v;
}

/** What history kept of a file, as it goes back now: TSX with its names as they are now, anything else as it was. */
export function textNow(dir: string, file: string, kept: Buffer): string | Buffer {
  if (!isTsxPath(file)) return kept;
  const v = parseFile(file, kept.toString('utf8'));
  const now = withNamesNow(dir, v);
  return now === v ? kept : formatFile(file, now);
}
