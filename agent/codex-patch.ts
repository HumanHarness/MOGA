// What Codex's apply_patch left in the project's compositions (issue #1789). Codex tells MOGA of a patch once it has
// landed, and its own hooks before a tool run only once the person has trusted each, so a patch cannot be refused as
// Claude Code's edits are (tsx-guard.ts). It is read as it lands instead: a composition it left unreadable is put back
// as it was, by the patch's own diff, and Codex is told where and why while its turn goes on (engines.ts).
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../ops/write-atomic.ts';
import { tsxCompositionOf, tsxRefusal } from './tsx-guard.ts';

/** A file of a `fileChange` item, as Codex's app-server gives it. */
export type PatchChange = { path: string; kind: { type: 'add' } | { type: 'delete' } | { type: 'update'; move_path?: string | null }; diff: string };

/** The text `after` was before `diff` (unified, one file) made it; null when `after` is not what the diff left. */
export function unpatched(after: string, diff: string): string | null {
  const lines = after.split('\n');
  const out: string[] = [];
  let at = 0;
  let old = 0;
  let now = 0;
  for (const line of diff.split('\n')) {
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && !old && !now) {
      old = Number(hunk[1] ?? 1);
      now = Number(hunk[3] ?? 1);
      // a hunk that leaves no line names the one before it
      const from = Number(hunk[2]) - (now ? 1 : 0);
      if (from < at) return null;
      out.push(...lines.slice(at, from));
      at = from;
      continue;
    }
    if (!old && !now) continue;
    const text = line.slice(1);
    if (line[0] === '\\') continue;
    if (line[0] !== '-') {
      if (lines[at] !== text) return null;
      at++;
      now--;
    }
    if (line[0] !== '+') {
      out.push(text);
      old--;
    }
  }
  return old || now ? null : [...out, ...lines.slice(at)].join('\n');
}

const read = (file: string) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** What each file a patch adds held as the patch began: an added file may take the place of one that is there. */
export function beforeAdds(projectDir: string, changes: PatchChange[]): Map<string, string> {
  const held = new Map<string, string>();
  for (const c of changes) {
    const text = c.kind.type === 'add' ? read(path.resolve(projectDir, c.path)) : undefined;
    if (text !== undefined) held.set(c.path, text);
  }
  return held;
}

/** Reads what a patch left: the files it wrote that stay (a moved one by both names), and what to tell Codex of each
 * composition it left unreadable, which is as it was before again. */
export function landed(projectDir: string, changes: PatchChange[], held: Map<string, string>): { wrote: string[]; refused: string[] } {
  const wrote: string[] = [];
  const refused: string[] = [];
  for (const c of changes) {
    const moved = c.kind.type === 'update' ? c.kind.move_path : undefined;
    const names = moved ? [c.path, moved] : [c.path];
    const to = path.resolve(projectDir, moved ?? c.path);
    const name = c.kind.type === 'delete' ? undefined : tsxCompositionOf(projectDir, to);
    const after = name && read(to);
    if (!name || after === undefined || !tsxRefusal(name, after)) {
      wrote.push(...names);
      continue;
    }
    const before = c.kind.type === 'add' ? held.get(c.path) : unpatched(after, c.diff);
    // not told apart from what the patch wrote, already written over, or no better: it stays, and Codex mends it
    if (before === null || before === after || (before !== undefined && tsxRefusal(name, before))) {
      wrote.push(...names);
      refused.push(tsxRefusal(name, after, 'and could not be put back; fix it now'));
      continue;
    }
    if (before === undefined || moved) fs.rmSync(to);
    if (before !== undefined) writeFileAtomic(path.resolve(projectDir, c.path), before);
    refused.push(tsxRefusal(name, after));
  }
  return { wrote, refused };
}
