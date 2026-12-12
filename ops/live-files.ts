// The files of a project that live sync carries, as they are on disk (ops/live-copy.ts reads them to measure what
// changed here).
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, type Change, type Files } from '../core/sync-patch.ts';
import { LIVE_ROOTS } from './sync-kinds.ts';

/** Every file under the project's live roots that `carries` takes (documents always, media when the copy moves bytes). */
export function livePaths(dir: string, carries: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    let st: fs.Stats;
    try {
      st = fs.statSync(path.join(dir, rel));
    } catch {
      return;
    }
    if (st.isDirectory()) for (const n of fs.readdirSync(path.join(dir, rel)) as string[]) walk(`${rel}/${n}`);
    else if (carries(rel)) out.push(rel);
  };
  for (const f of LIVE_ROOTS) walk(f);
  return out;
}

/** A copy of these paths' files from a set of files (the room's, as a copy last heard them), with these changes on top. */
export function pickFiles(from: Files, files: Iterable<string>, on: Change[] = []): Files {
  const out: Files = {};
  for (const f of files) if (from[f] !== undefined) out[f] = structuredClone(from[f]);
  applyAll(out, on);
  return out;
}
