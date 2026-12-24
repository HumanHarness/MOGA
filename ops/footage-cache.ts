// How much disk the stills of video layers may take (out/footage/<clip>@<fps>/, ops/references.ts), and which go when
// they take more: as After Effects' and Premiere's disk cache, 10 % of the disk the project is on, at least 4 GiB and at
// most 64 GiB (MOGA_FOOTAGE_CACHE_MB sets it). The whole disk, not what is free, so the cache never shrinks from its own
// growth. Every still is made again when it is asked for, so going is safe; a clip's stills go together, the one used
// longest ago first, and never one asked for in the last IN_USE_MS (a render reading it, the stage playing it). The
// budget is decided with every other cache's (ops/disk-budget.ts). Several processes make and play stills of the same
// folder (the Studio, each agent's MCP server, the CLI), so before letting any go a sweep counts the folder again from
// the disk, and a clip another process used lately (its folder's time) stays; what a killed process was writing goes.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { footageBudget, IN_USE_MS, leftBehind, noteHeld, within } from './disk-budget.ts';

export { footageBudget, IN_USE_MS };
/** Swept down to this share of the budget, so the next few stretches do not sweep again at once. */
const DOWN_TO = 0.9;

type Clip = { bytes: number; used: number };
/** How long this process's count of a folder stands before a sweep counts it again from the disk, for what the others added. */
const RECOUNT_MS = 10 * 60_000;
const recounted = new Map<string, number>();
/** Each out/footage folder this process knows of: its clips' folders, with their bytes and when each was last asked. */
const roots = new Map<string, Map<string, Clip>>();
/** What a clip's stills going asks of the code that made them (forgetting a list of its stills). */
let onGone: (out: string) => void = () => {};
export function onClipGone(fn: (out: string) => void) {
  onGone = fn;
}

/** A writer or sweep publishes its owner in one rename. An abandoned owner can only be
 * unlinked by its unique name, and rmdir never removes a new (nonempty) claim. */
export function claimProxy(out: string): (() => void) | null {
  const lock = out + '.writer';
  const token = `.part-${process.pid}.${randomUUID()}`;
  const candidate = path.join(path.dirname(out), token);
  if (fs.existsSync(lock)) {
    try {
      for (const name of fs.readdirSync(lock)) {
        if (!leftBehind(name, Date.now())) return null;
        fs.unlinkSync(path.join(lock, name));
      }
      fs.rmdirSync(lock);
    } catch {
      return null;
    }
  }
  fs.mkdirSync(candidate);
  try {
    fs.writeFileSync(path.join(candidate, token), '');
    fs.renameSync(candidate, lock);
  } catch (e) {
    fs.rmSync(candidate, { force: true, recursive: true });
    if (fs.existsSync(lock)) return null;
    throw e;
  }
  return () => {
    fs.rmSync(path.join(lock, token), { force: true });
    try {
      fs.rmdirSync(lock);
    } catch {
      // Another claimant may already have taken the empty directory.
    }
  };
}

/** A native decoder may keep a proxy open for longer than IN_USE_MS without opening it again. */
export function proxyInUse(out: string) {
  return fs.readdirSync(out).some((name) => /^\.part-\d+\.reader-/.test(name) && !leftBehind(name, Date.now()));
}

/** A clip folder's bytes; a temporary file or stretch no process is finishing goes (leftBehind). */
const sizeOf = (d: string, now = Date.now()) => {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    const st = fs.statSync(f, { throwIfNoEntry: false });
    if (!st) continue;
    if (leftBehind(e.name, st.mtimeMs, now)) fs.rmSync(f, { recursive: true, force: true });
    else n += e.isDirectory() ? sizeOf(f, now) : st.size;
  }
  return n;
};

/** The clips under one out/footage folder, read from disk once (a clip's last use is its folder's time until asked). */
function clipsOf(root: string): Map<string, Clip> {
  let m = roots.get(root);
  if (m) return m;
  m = new Map();
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const d = path.join(root, e.name);
    try {
      if (e.name.endsWith('.proxy.writer') || e.name.startsWith('.part-')) {
        if (leftBehind(e.name, Date.now())) fs.rmSync(d, { recursive: true, force: true });
        continue;
      }
      m.set(d, { bytes: sizeOf(d), used: fs.statSync(d).mtimeMs });
    } catch {}
  }
  roots.set(root, m);
  return m;
}

/** A clip's stills were asked for now (out: its folder). Its folder's time says so on disk too, for the next run. */
export function usedClip(out: string, now = Date.now()) {
  const c = clipsOf(path.dirname(out)).get(out);
  if (c) {
    // the folder's time at most once a minute: every frame asks
    if (now - c.used > 60_000) fs.promises.utimes(out, now / 1000, now / 1000).catch(() => {});
    c.used = now;
  } else clipsOf(path.dirname(out)).set(out, { bytes: 0, used: now });
}

/** Stills of `bytes` were added to a clip's folder: over the budget, the clips used longest ago go. Returns them. */
export function addedToClip(out: string, bytes: number, now = Date.now()): string[] {
  const root = path.dirname(out);
  const clips = clipsOf(root);
  const c = clips.get(out) ?? { bytes: 0, used: now };
  c.bytes += bytes;
  c.used = now;
  clips.set(out, c);
  return sweep(root, now);
}

/** Lets go of one clip's folder, unless a proxy is being written or read there. Whether it went. */
export function letGoClip(d: string): boolean {
  try {
    const release = d.endsWith('.proxy') ? claimProxy(d) : () => {};
    if (!release) return false;
    try {
      if (d.endsWith('.proxy') && proxyInUse(d)) return false;
      fs.rmSync(d, { recursive: true, force: true });
    } finally {
      release();
    }
  } catch {
    return false;
  }
  roots.get(path.dirname(d))?.delete(d);
  onGone(d);
  return true;
}

/** When this process last asked for a clip's stills, which its folder's time follows by up to a minute. */
export const clipUsed = (d: string): number => roots.get(path.dirname(d))?.get(d)?.used ?? 0;

/** Sweeps one out/footage folder down under its budget; the clip folders it removed. */
export function sweep(root: string, now = Date.now(), budget = within(path.dirname(root), 'footage', footageBudget(root))): string[] {
  const sum = (m: Map<string, Clip>) => [...m.values()].reduce((n, c) => n + c.bytes, 0);
  const known0 = sum(clipsOf(root));
  noteHeld(path.dirname(root), 'footage', known0);
  if (known0 <= budget && now - (recounted.get(root) ?? now) < RECOUNT_MS) return [];
  // over by this process's count, or not counted for a while: count again from the disk, keeping each clip's later use
  recounted.set(root, now);
  const known = roots.get(root)!;
  roots.delete(root);
  const clips = clipsOf(root);
  for (const [d, c] of clips) c.used = Math.max(c.used, known.get(d)?.used ?? 0);
  let total = sum(clips);
  if (total <= budget) return [];
  const gone: string[] = [];
  for (const [d, c] of [...clips].sort((a, b) => a[1].used - b[1].used)) {
    if (total <= budget * DOWN_TO) break;
    if (now - c.used < IN_USE_MS || !letGoClip(d)) continue;
    total -= c.bytes;
    gone.push(d);
  }
  noteHeld(path.dirname(root), 'footage', total);
  return gone;
}

/** Forgets what is known of the folders (tests). */
export function forgetFootage() {
  roots.clear();
  recounted.clear();
}
