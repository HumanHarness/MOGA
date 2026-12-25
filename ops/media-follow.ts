// TSX names a file by its path, so what moves a file writes its new path in every composition, part and component that
// names it (issue #2680): move_media, a file found again after it was moved by hand, and one relinked. The media table
// keeps where each file was (MediaEntry.was), so a name that still says an old place is followed whenever it comes: an
// element another copy added before it heard of the move. Each copy works it out from the table alone, the same way, so
// copies that both write it write the same text.
import fs from 'node:fs';
import path from 'node:path';
import { renameMedia } from '../core/media-names.ts';
import { printTree } from '../core/tsx-tree.ts';
import { gone, nowNamed } from './media-now.ts';
import { tsxFiles } from './tsx-files.ts';
import { parseTsx } from './tsx-format-reader.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** Writes `to`'s names in every TSX file that names something it gives another name for; the files written. */
export function renameInFilms(dir: string, names: Iterable<string>, to: (name: string) => string | undefined): string[] {
  const words = [...names].map((n) => path.basename(n));
  if (!words.length) return [];
  return tsxFiles(dir).filter((rel) => {
    const text = fs.readFileSync(path.join(dir, rel), 'utf8');
    // most films name none of them: only one that may is read whole
    if (!words.some((w) => text.includes(w) || text.includes(JSON.stringify(w).slice(1, -1)))) return false;
    let tree;
    try {
      tree = parseTsx(text);
    } catch {
      return false; // half written by a person: their own to finish
    }
    const next = renameMedia(tree, to);
    if (next === tree) return false;
    writeFileAtomic(path.join(dir, rel), printTree(next));
    return true;
  });
}

/** Points every name of a place a file has left at where the file is now; the files written. */
export function followMoves(dir: string): string[] {
  const left = gone(dir);
  return renameInFilms(dir, left.keys(), nowNamed(dir, left));
}
