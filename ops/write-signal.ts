// How the processes that write a project tell live sync (ops/live-sync.ts writes.watch), the same on every system and
// with no folder watcher (a Mac's drops some of a burst's events, Linux's stops hearing a folder put in place by a
// rename): an operation that wrote ends by stamping history/written (registry.runOp). Live sync in the same process
// hears it at once; in another process (the CLI, an agent's MCP server, the app beside it) within POLL_MS, by that one
// file's stamp. A program outside MOGA (an editor, git) is found by the copy's own look at its files' stamps every few
// seconds (ops/live-stamps.ts). What is sent is still only what changed: stamps say which files to read, the room's last
// agreed files say what differs (ops/live-copy.ts flush).
import fs from 'node:fs';
import path from 'node:path';
import { stamp } from './memo.ts';
import { atomicWrites } from './write-atomic.ts';

/** The file an operation stamps when it wrote the project (history/ is each copy's own, never synced). */
export const WRITTEN = path.join('history', 'written');
/** How often another process's stamp is looked for (ms): one stat. */
export const POLL_MS = 250;

const here = new Set<(dir: string) => void>();

/** An operation wrote the project in `dir`: live sync here and in every other process looks at its files. */
export function signalWrite(dir: string): void {
  const f = path.join(dir, WRITTEN);
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, `${process.pid} ${Date.now()}\n`);
  } catch {
    // a project being deleted, or one this process may not write: its copies look on their own a moment later
  }
  const root = path.resolve(dir);
  for (const h of here) h(root);
}

/** Calls `f` each time an operation, in this process or another, says it wrote the project in `dir`. Answers how to
 * stop. */
export function onWritten(dir: string, f: () => void): () => void {
  const root = path.resolve(dir);
  const mine = (d: string) => d === root && f();
  here.add(mine);
  const file = path.join(dir, WRITTEN);
  let was = stamp(file);
  const t = setInterval(() => {
    const now = stamp(file);
    if (now === was) return;
    was = now;
    f();
  }, POLL_MS);
  t.unref?.();
  return () => {
    here.delete(mine);
    clearInterval(t);
  };
}

/** How this MOGA hears of the files written in a project: the web version's file system tells every write; on a
 * computer, an operation in any process (the app, the CLI, an agent's MCP server) says it wrote (ops/write-signal.ts),
 * and what this process writes beside a file and renames over it (a conversation as it is saved) is told at once. No
 * folder watcher: live sync finds what anything else wrote (an editor, git) by its files' stamps (ops/live-stamps.ts).
 * Answers how to stop listening. */
export const writes: { watch: (dir: string, f: (abs: string) => void) => () => void } = {
  watch(dir, f) {
    const marker = path.join(path.resolve(dir), WRITTEN);
    const stop = onWritten(dir, () => f(marker));
    const root = path.resolve(dir) + path.sep;
    const heard = (file: string) => path.resolve(file).startsWith(root) && f(path.resolve(file));
    atomicWrites.add(heard);
    return () => {
      stop();
      atomicWrites.delete(heard);
    };
  },
};
