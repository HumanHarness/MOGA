// How much disk the stills of video layers may take (out/footage/<clip>@<fps>/, ops/references.ts), and which go when
// they take more: as After Effects' and Premiere's disk cache, 10 % of the disk the project is on, at least 4 GiB and at
// most 64 GiB (MOGA_FOOTAGE_CACHE_MB sets it). The whole disk, not what is free, so the cache never shrinks from its own
// growth. Every still is made again when it is asked for, so going is safe; a clip's stills go together, the one used
// longest ago first, and never one asked for in the last IN_USE_MS (a render reading it, the stage playing it). The
// same budget holds across every project this process opened.
import fs from 'node:fs';
import path from 'node:path';

const GIB = 1024 ** 3;
/** A clip's stills asked for this recently are in use: never swept. */
export const IN_USE_MS = 5 * 60_000;
/** Swept down to this share of the budget, so the next few stretches do not sweep again at once. */
const DOWN_TO = 0.9;

/** The bytes the stills may take on the disk holding `dir`: 10 % of its size, rounded down to 256 MiB, 4–64 GiB. */
export function footageBudget(dir: string): number {
  const mb = Number(process.env.MOGA_FOOTAGE_CACHE_MB);
  if (mb > 0) return mb * 1024 ** 2;
  let total = 0;
  try {
    const s = fs.statfsSync(dir);
    total = s.blocks * s.bsize;
  } catch {}
  if (!total) return 4 * GIB;
  const tenth = Math.floor(total / 10 / (256 * 1024 ** 2)) * 256 * 1024 ** 2;
  return Math.min(64 * GIB, Math.max(4 * GIB, tenth));
}

type Clip = { bytes: number; used: number };
/** Each out/footage folder this process knows of: its clips' folders, with their bytes and when each was last asked. */
const roots = new Map<string, Map<string, Clip>>();
/** What a clip's stills going asks of the code that made them (forgetting a list of its stills). */
let onGone: (out: string) => void = () => {};
export function onClipGone(fn: (out: string) => void) {
  onGone = fn;
}

const sizeOf = (d: string) => {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    n += e.isDirectory() ? sizeOf(f) : (fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0);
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

/** Sweeps one out/footage folder down under its budget; the clip folders it removed. */
export function sweep(root: string, now = Date.now(), budget = footageBudget(root)): string[] {
  const clips = clipsOf(root);
  let total = [...clips.values()].reduce((n, c) => n + c.bytes, 0);
  if (total <= budget) return [];
  const gone: string[] = [];
  for (const [d, c] of [...clips].sort((a, b) => a[1].used - b[1].used)) {
    if (total <= budget * DOWN_TO) break;
    if (now - c.used < IN_USE_MS) continue;
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      continue;
    }
    clips.delete(d);
    total -= c.bytes;
    gone.push(d);
    onGone(d);
  }
  return gone;
}

/** Forgets what is known of the folders (tests). */
export function forgetFootage() {
  roots.clear();
}
