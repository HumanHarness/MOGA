// How a cache folder is written and kept within its budget (ops/disk-budget.ts), as an Effect program behind a plain
// async API (only the render pipeline uses Effect):
// - a file is written to a temporary file that is removed if writing it fails or is stopped (acquireRelease), and only a
//   whole file is published under its name;
// - publishing, sweeping and clearing take the folder's one permit, shared by every store of that folder in this process;
//   other processes (the Studio, each agent's MCP server, the CLI) are kept safe by time instead: a file used in the last
//   IN_USE_MS is never swept, and a temporary file only once its writer is gone (leftBehind);
// - a file asked for again is touched, so a sweep lets go of the ones used longest ago first.
// The frames renders paint (out/cache/frames/, ops/render.ts) are written through it.
import { reserveCache } from './volume-cache.ts';
import fs from 'node:fs';
import path from 'node:path';
import { Effect, Semaphore } from 'effect';
import { IN_USE_MS, leftBehind, noteHeld, renderFrameBudget, within } from './disk-budget.ts';

const permits = new Map<string, Semaphore.Semaphore>();
/** The one permit of a folder: whoever publishes, sweeps or clears in it holds it. */
export function permitOf(dir: string): Semaphore.Semaphore {
  const at = path.resolve(dir);
  let permit = permits.get(at);
  if (!permit) permits.set(at, (permit = Semaphore.makeUnsafe(1)));
  return permit;
}

let nextPartial = 0;
/** Writes `file` whole: `write` fills a temporary file beside it, published under the name once it answers true (or
 * nothing); a failure or a stop removes the temporary file. Answers whether it was published. */
export const publish = (file: string, write: (tmp: string) => Promise<boolean | void> | boolean | void, claim?: { out: string; bytes: number }) =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.sync(() => fs.mkdirSync(path.dirname(file), { recursive: true }));
      const tmp = yield* Effect.acquireRelease(
        Effect.sync(() => `${file}.${process.pid}.${++nextPartial}.part`),
        (tmp) => Effect.sync(() => fs.rmSync(tmp, { force: true })),
      );
      const finish = claim
        ? yield* Effect.acquireRelease(
            Effect.sync(() => reserveCache(claim.out, tmp, claim.bytes, file)),
            (release) => Effect.sync(() => release()),
          )
        : (publish: () => void) => publish();
      if ((yield* Effect.tryPromise({ try: async () => write(tmp), catch: (e) => e })) === false) return false;
      yield* permitOf(path.dirname(file)).withPermit(Effect.sync(() => finish(() => fs.renameSync(tmp, file))));
      return true;
    }),
  );

type Entry = { file: string; size: number; time: number };
/** The files of a folder that `match`, with their sizes and when each was last used; left-behind temporary files go
 * (unless `tidy` is false). */
function entries(dir: string, match: (name: string) => boolean, now: number, tidy = true): Entry[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const file = path.join(dir, name);
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st?.isFile()) return [];
    if (leftBehind(name, st.mtimeMs, now)) {
      if (tidy) fs.rmSync(file, { force: true });
      return [];
    }
    // a live writer's temporary file is its own until it publishes it
    return !/(\.part|\.tmp)$/.test(name) && match(name) ? [{ file, size: st.size, time: st.mtimeMs }] : [];
  });
}

/** Lets go of the files used longest ago until the folder holds at most `budget` bytes (down to `low` of it, so the
 * next few writes do not sweep again), never one used in the last IN_USE_MS. What it holds after, and what went. */
export function sweepFolder(dir: string, budget: number, o: { match?: (name: string) => boolean; low?: number; now?: number } = {}) {
  const now = o.now ?? Date.now();
  const files = entries(dir, o.match ?? (() => true), now).sort((a, b) => a.time - b.time);
  let bytes = files.reduce((n, f) => n + f.size, 0);
  let removed = 0,
    freed = 0;
  if (bytes > budget)
    for (const f of files) {
      if (bytes <= budget * (o.low ?? 1)) break;
      if (now - f.time < IN_USE_MS) continue;
      fs.rmSync(f.file, { force: true });
      bytes -= f.size;
      freed += f.size;
      removed++;
    }
  return { bytes, removed, freed };
}

/** A cache folder of files named by their content (a frame's key, then `ext`): each made once, kept while there is room.
 * `held` hears what it holds after each settle (disk-budget.ts noteHeld, for the caches' total). */
export function cacheFolder(dir: string, budget: () => number, ext = '', held?: (bytes: number) => void, out?: string) {
  const at = path.resolve(dir);
  const locked = <A, E>(e: Effect.Effect<A, E>) => permitOf(at).withPermit(e);
  const fileOf = (key: string) => path.join(at, key + ext);
  return {
    dir: at,
    file: fileOf,
    /** Whether `key` is there; if so it is used now, so the last to go. */
    has(key: string): boolean {
      const file = fileOf(key);
      if (!fs.existsSync(file)) return false;
      const now = new Date();
      try {
        fs.utimesSync(file, now, now);
      } catch {
        return false; // swept a moment ago
      }
      return true;
    },
    /** Publishes `key` whole with `bytes`; `then` once it is. */
    put: (key: string, bytes: Buffer, then?: () => void) =>
      Effect.runPromise(publish(fileOf(key), (tmp) => fs.writeFileSync(tmp, bytes), out ? { out, bytes: bytes.length } : undefined)).then(() => then?.()),
    /** Sweeps the folder down to 80 % of its budget once past it; what it holds after and what went. */
    settle: () =>
      Effect.runPromise(locked(Effect.sync(() => sweepFolder(at, budget(), { low: 0.8 })))).then((r) => {
        held?.(r.bytes);
        return r;
      }),
    /** Removes everything not in use (`dry`: only says what would go); bytes and files that went. */
    clear: (dry = false) =>
      Effect.runPromise(
        locked(
          Effect.sync(() => {
            if (!dry) return sweepFolder(at, 0);
            const now = Date.now();
            const idle = entries(at, () => true, now, false).filter((f) => now - f.time >= IN_USE_MS);
            return { bytes: 0, removed: idle.length, freed: idle.reduce((n, f) => n + f.size, 0) };
          }),
        ),
      ),
  };
}

/** Where a project's renders and previews keep the frames they painted. */
export const frameCacheDir = (projectDir: string) => path.join(projectDir, 'out', 'cache', 'frames');
/** A project's frame cache, within renderFrameBudget and what the caches' total leaves it. */
export function frameCache(projectDir: string, ext = '') {
  const out = path.join(projectDir, 'out');
  return cacheFolder(
    frameCacheDir(projectDir),
    () => within(out, 'frames', renderFrameBudget(projectDir)),
    ext,
    (bytes) => noteHeld(out, 'frames', bytes),
    out,
  );
}
