// Turns in flight in this process, by project folder: the start screen marks the projects the AI is still working in,
// and a project closed to be deleted or taken off the list stops them first (stopTurnsIn), as the stop button does.
import path from 'node:path';
import { turnEnded, turns as liveTurns } from '../ops/live-sync.ts';

/** A turn at work: its project's folder, its conversation, and how it is stopped (Chats.stop for its conversation). */
export type Turn = { readonly dir: string; readonly stop?: () => void; readonly chat?: string };
const turns = new Set<Turn>();
/** Heard each time a turn ends. */
const ended = new Set<() => void>();
const folderKey = (dir: string) => path.resolve(dir);

/** A turn of `chat` starts in this project, stopped by `stop`: returns it, to end it with. */
export function startWorking(dir: string, stop?: () => void, chat?: string): Turn {
  const t = { dir: folderKey(dir), stop, chat };
  turns.add(t);
  return t;
}
/** A turn started with startWorking ends. */
export function stopWorking(t: Turn) {
  turns.delete(t);
  for (const f of ended) f();
  // live sync sends the conversation whole now that its turn is over
  turnEnded(t.dir);
}
/** True while a chat turn runs in this project in this process (a window left for the start screen goes on with it). */
export function workingIn(dir: string): boolean {
  const k = folderKey(dir);
  return [...turns].some((t) => t.dir === k);
}
/** Whether a turn of this conversation runs in this process. */
export const turnRuns = (chat: string) => [...turns].some((t) => t.chat === chat);
liveTurns.running = (dir) => workingIn(dir);

/** The folders of the projects a chat turn runs in, in this process. */
export function workingFolders(): string[] {
  return [...new Set([...turns].map((t) => t.dir))];
}

/** Stops every turn in this project, as the stop button stops one, and resolves once they have all ended (their
 * versions settled); rejects after `ms` when one has not. */
export function stopTurnsIn(dir: string, ms = 15_000): Promise<void> {
  const k = folderKey(dir);
  for (const t of turns) if (t.dir === k) t.stop?.();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ended.delete(check);
      reject(new Error('the AI did not stop answering in this project: try again in a moment'));
    }, ms);
    function check() {
      if (workingIn(k)) return;
      ended.delete(check);
      clearTimeout(timer);
      resolve();
    }
    ended.add(check);
    check();
  });
}
