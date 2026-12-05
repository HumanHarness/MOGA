// A conversation's files (chats/<id>.json, chats/<id>.context) are written whole: beside the file, then renamed over it
// (ops/write-atomic.ts), so a process ended mid-save (a crash, memory running out, a full disk) leaves the conversation
// as it was, never cut. Nothing follows these files with fs.watch (the Studio hears a turn through its stream), so the
// rename that stops Linux's recursive watch reporting a file (ops/project.ts writeJSON) loses nothing here. One that
// cannot be read anyway (cut short by an older MOGA, which wrote in place) is left out of a list, not the list's end.
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../ops/write-atomic.ts';

/** How often a streaming turn saves its conversation: the whole of it each time, which grows with it, so not more than
 * once a second (the Studio follows a turn live, not from the file); the turn's end always saves. */
export const SAVE_MS = 1000;

export function writeWhole(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileAtomic(file, text);
}

/** A conversation file's JSON, or nothing when it cannot be read. */
export function readOr<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return undefined;
  }
}
