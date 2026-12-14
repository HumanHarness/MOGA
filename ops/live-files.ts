// The files of a project that live sync carries, as they are on disk (ops/live-copy.ts reads them to measure what
// changed here).
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, type Change, type Files } from '../core/sync-patch.ts';
import { branchHash } from '../core/branch-file.ts';
import { logError } from '../core/log.ts';
import { checkedPath, hash, materializeBranches, publish } from './branch-migrate.ts';
import { LIVE_ROOTS } from './sync-kinds.ts';

/** Every file under the project's live roots that `carries` takes (documents always, media when the copy moves bytes). */
export function livePaths(dir: string, carries: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    let st: fs.Stats;
    try {
      // Never follow a link into another project when collecting private branch sources.
      st = rel === '.branches' || rel.startsWith('.branches/') ? fs.lstatSync(path.join(dir, rel)) : fs.statSync(path.join(dir, rel));
      if (st.isSymbolicLink?.()) return;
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

// A broken local branch must not prevent opening or syncing the rest of the project. Keep the room's
// version untouched and report the failure in live_sync_status. An explicit cloud_save still fails.
export class LiveBranches {
  error?: string;

  private failed(error: unknown) {
    this.error ??= 'Some project branches could not sync (' + logError('sync.branch', error) + ')';
  }

  migrate(dir: string) {
    try {
      materializeBranches(dir);
    } catch (error) {
      this.failed(error);
    }
  }

  /** Removing a local file never removes it for every other copy. Restore a missing file from the agreed bytes. */
  load(out: Files, dir: string, rel: string, known: unknown) {
    try {
      const file = checkedPath(dir, ...rel.split('/'));
      if (fs.existsSync(file)) {
        const text = fs.readFileSync(file, 'utf8');
        if (hash(text) === branchHash(rel)) {
          out[rel] = text;
          return;
        }
        if (known === undefined) throw new Error(`Branch file hash mismatch: ${rel}`);
      }
      if (known !== undefined) this.write(dir, rel, known);
    } catch (error) {
      this.failed(error);
    }
    if (known !== undefined) out[rel] = known;
  }

  write(dir: string, rel: string, text: unknown): boolean {
    try {
      if (typeof text !== 'string' || hash(text) !== branchHash(rel)) throw new Error(`Branch file hash mismatch: ${rel}`);
      const file = checkedPath(dir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      publish(file, text);
      return true;
    } catch (error) {
      this.failed(error);
      return false;
    }
  }
}
