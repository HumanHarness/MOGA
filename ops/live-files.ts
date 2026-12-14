// The files of a project that live sync carries, as they are on disk (ops/live-copy.ts reads them to measure what
// changed here).
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, type Change, type Files } from '../core/sync-patch.ts';
import { NAME, sourcePackageFile } from '../core/source-package-file.ts';
import { sourceHash } from './source-packages.ts';
import { branchHash } from '../core/branch-file.ts';
import { logError } from '../core/log.ts';
import { checkedPath, hash, materializeBranches, publish } from './branch-migrate.ts';
import { LIVE_ROOTS } from './sync-kinds.ts';

/** Every file under the project's live roots that `carries` takes (documents always, media when the copy moves bytes). */
export function livePaths(dir: string, carries: (rel: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (folder: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(dir, folder), { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw e;
    }
    for (const e of entries) {
      const f = folder ? folder + '/' + e.name : e.name;
      if (e.isDirectory()) {
        if (!folder && !LIVE_ROOTS.has(f)) continue;
        if (e.name !== 'node_modules' && e.name !== '.git' && e.name !== '.build') walk(f);
      } else if (e.isFile() && carries(f)) out.push(f);
    }
  };
  walk('');
  return out;
}

/** A write notification or a remote edit may name files the directory walk deliberately skipped. Check
 * parents as well as the last path segment before following any of them. */
export function liveFile(dir: string, rel: string): string | undefined {
  try {
    return checkedPath(dir, ...rel.split('/'));
  } catch {
    return undefined;
  }
}

// Older rooms carried the package record in moga.json but none of the files. On the first join from
// a snapshot, supply an entirely absent package as additions only if both records and the bytes agree.
// Never replace a newer or locally edited package with an old snapshot, nor copy untracked sources.
export function joinBase(dir: string, base: Files, room: Files): Files {
  const packages = (files: Files) => (files['moga.json'] as { packages?: Record<string, { hash: string }> } | undefined)?.packages;
  const here = packages(base);
  const there = packages(room);
  if (!here || !there) return base;
  const have = new Set(Object.keys(room).map((f) => sourcePackageFile(f)?.name));
  const supply = new Set<string>();
  for (const name of Object.keys(here)) {
    if (have.has(name) || !here[name]?.hash || here[name]?.hash !== there[name]?.hash) continue;
    const rel = 'packages/' + name;
    if (!name.startsWith('@') || !NAME.test(name) || !liveFile(dir, rel)) continue;
    if (sourceHash(dir, name) === here[name]?.hash) supply.add(name);
  }
  if (!supply.size) return base;
  return Object.fromEntries(Object.entries(base).filter(([f]) => !supply.has(sourcePackageFile(f)?.name ?? '')));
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
