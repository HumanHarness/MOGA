// The files of a project that live sync carries, as they are on disk (ops/live-copy.ts reads them to measure what
// changed here).
import fs from 'node:fs';
import path from 'node:path';
import { applyAll, formatFile, type Change, type Files, type FromRoom, type ProjectSupport } from '../core/sync-patch.ts';
import { NAME, sourcePackageFile } from '../core/source-package-file.ts';
import { copyHash, sourceHash } from './source-packages.ts';
import { branchHash } from '../core/branch-file.ts';
import { logError } from '../core/log.ts';
import { checkedPath, hash, materializeBranches, publish } from './branch-migrate.ts';
import { snapshotHashes } from './cloud.ts';
import { LIVE_ROOTS, projectDependency, sourceGroup, unsupported } from './sync-kinds.ts';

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

// Older rooms carried package records and token settings, but none of their dependencies. One
// verified snapshot may supply those files. A room which ever accepted them owns their absence too.
export class SnapshotJoin {
  pending = new Set<string>();
  upgrading = false;

  // A 0.3 agreement has no baseline for these files. The unchanged files of its bound save
  // are snapshot inputs, not offline edits to be replayed over a newer room.
  resume(dir: string, id: string, shadow: Files, agreed: ProjectSupport, read: (files: string[]) => Files): Files {
    if (agreed.projectFiles && agreed.projectSources) return shadow;
    const hashes = snapshotHashes(dir, id);
    if (!hashes) return shadow;
    const paths = Object.keys(hashes).filter((rel) => {
      if (rel in shadow || !unsupported(rel, agreed) || !(projectDependency(rel) || sourceGroup(rel))) return false;
      const file = liveFile(dir, rel);
      return file && fs.existsSync(file) && 'sha256-' + hash(fs.readFileSync(file)) === hashes[rel];
    });
    this.upgrading = !!paths.length;
    return { ...shadow, ...read(paths) };
  }

  base(dir: string, id: string, base: Files, state: Extract<FromRoom, { t: 'state' }>): Files {
    const { files: room, dependencies, sources } = state;
    this.upgrading = false;
    type Config = { tokens?: string; packages?: Record<string, { hash: string; written?: string }> };
    const here = base['moga.json'] as Config | undefined;
    const there = room['moga.json'] as Config | undefined;
    if (!here || !there) return base;
    const hashes = snapshotHashes(dir, id);
    const present = new Set(Object.keys(room).map((f) => sourcePackageFile(f)?.name));
    const supply = new Set<string>();
    for (const [name, pkg] of Object.entries(here.packages ?? {})) {
      const theirs = there.packages?.[name];
      if (dependencies || present.has(name) || !pkg?.hash || !theirs || copyHash(pkg) !== copyHash(theirs)) continue;
      if (!name.startsWith('@') || !NAME.test(name) || !liveFile(dir, 'packages/' + name)) continue;
      if (sourceHash(dir, name) === copyHash(pkg)) supply.add(name);
    }
    const out = { ...base };
    for (const rel of Object.keys(base)) {
      const group = sourceGroup(rel);
      if (group ? sources?.includes(group) : dependencies || !projectDependency(rel)) continue;
      if (rel in room) continue;
      const pkg = sourcePackageFile(rel);
      if (pkg) {
        if (!supply.has(pkg.name)) continue;
      } else {
        if (!hashes?.[rel] || (rel.endsWith('.tokens.json') && (here.tokens !== rel || there.tokens !== rel))) continue;
        const file = liveFile(dir, rel);
        if (!file || !fs.existsSync(file) || 'sha256-' + hash(fs.readFileSync(file)) !== hashes[rel]) continue;
      }
      delete out[rel];
      this.pending.add(rel);
    }
    return out;
  }
}

/** A copy of these paths' files from a set of files (the room's, as a copy last heard them), with these changes on top. */
export function pickFiles(from: Files, files: Iterable<string>, on: Change[] = []): Files {
  const out: Files = {};
  for (const f of files) if (from[f] !== undefined) out[f] = structuredClone(from[f]);
  applyAll(out, on);
  return out;
}

/** The files picked from `from` (next, by their names in `files`) with every other file these changes name: one put
 * under another name here is a change to its entry in the media table too, which nothing else may have changed. A file
 * named in `files` and not in `next` is one the project does not have, and is removed from disk. */
export function widen(next: Files, files: Set<string>, from: Files, changes: Change[]): Files {
  for (const { file } of changes) {
    if (files.has(file)) continue;
    files.add(file);
    if (from[file] !== undefined) next[file] = structuredClone(from[file]);
  }
  return next;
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

/** Puts the room's version of a document at its place on disk, or takes it away when the room has none. */
export function placeDocument(rel: string, at: string, want: unknown): void {
  if (want === undefined) return fs.rmSync(at, { force: true });
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, formatFile(rel, want));
}
