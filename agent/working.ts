// Turns in flight in this process, by project folder: the start screen marks the projects the AI is still working in.
import path from 'node:path';

const working = new Map<string, number>();
const folderKey = (dir: string) => path.resolve(dir);
/** A turn starts in this project: returns its folder's key, to end it with. */
export function startWorking(dir: string): string {
  const k = folderKey(dir);
  working.set(k, (working.get(k) ?? 0) + 1);
  return k;
}
/** A turn started with startWorking ends. */
export function stopWorking(k: string) {
  if ((working.get(k) ?? 0) > 1) working.set(k, working.get(k)! - 1);
  else working.delete(k);
}
/** True while a chat turn runs in this project in this process (a window left for the start screen goes on with it). */
export function workingIn(dir: string): boolean {
  return (working.get(folderKey(dir)) ?? 0) > 0;
}
/** The folders of the projects a chat turn runs in, in this process. */
export function workingFolders(): string[] {
  return [...working.keys()];
}
