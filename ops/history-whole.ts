// A file changed outside MOGA that does not parse is a version like any other (Commit.broken). Taking it back is about
// that file alone: it gets its last version that parses, however many that do not came after it, and whatever else was
// changed in the same commit stays (ops/revert.ts takes back a whole commit, and has to read the file as it is now).
import fs from 'node:fs';
import path from 'node:path';
import { unreadable } from '../core/unsound.ts';
import { brokenNow, commits, objectFile } from './history.ts';
import { movedFiles } from './version-files.ts';
import type { Project } from './project.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** The file's last version that parses, in today's format, before the one it has: null when it has none, as it was new or was not there. */
export function wholeBefore(p: Project, file: string): Buffer | null {
  for (const c of commits(p).reverse()) {
    const x = c.changes.find((y) => y.path === file);
    if (!x) continue;
    if (!x.before) return null;
    const body = fs.readFileSync(objectFile(p, x.before));
    if (unreadable(file, body)) continue;
    const moved = c.parent && movedFiles(p, c.parent)[file];
    return moved ? Buffer.from(moved) : body;
  }
  return null;
}

/** Gives each of these files that does not parse now its last version that does. One that parses again meanwhile, or
 * has no such version, stays as it is: MOGA never removes what someone wrote. The caller records it as a commit. */
export function restoreWhole(p: Project, files: string[]): string[] {
  const broken = brokenNow(p);
  const plan = [...new Set(files)].filter((f) => broken.has(f)).map((f) => [f, wholeBefore(p, f)] as const);
  return plan.flatMap(([f, body]) => {
    if (!body) return [];
    writeFileAtomic(path.join(p.dir, f), body);
    return [f];
  });
}
