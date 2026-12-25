// What an agent's operation writes, noted before each file is replaced, so one whose process ends before it is done is put
// back by whoever takes the project's lock next (docs/decisions/shared-serve.md#loss, rule 6): the agent was never answered
// and its call is made again (mcp/forward.ts), which must find the project as it was. Nobody makes a person's again: what
// that left stays, as made outside MOGA (#2046). An operation is done when its commit is in the history, or, when all it
// wrote is what the history does not keep (feedback), when its call is in the list of those made. Both files are beside
// undo's (history-recovery.ts), on this device and outside the project. They are not flushed: a power cut ends the caller
// as well.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { journal } from './history-recovery.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** `base`: the last commit when it was written. `before`: what the file held, by its name in history's store, or in
 * whole (`was`, base64) for a file the history does not keep; null when there was no file. `body`: what replaces it. */
type Line = { call: string; base: string | null; file: string; before: string | null; was?: string; body: string };

const noteOf = (dir: string) => journal(dir) + '.writes';
const madeOf = (dir: string) => journal(dir) + '.made';
/** Only the last calls are ever sent again. */
const MADE_BYTES = 64 * 1024;
const digest = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
const linesOf = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').slice(0, -1) : []);

/** Notes one write of an operation that holds the project's lock. A browser tab has no process to lose apart from its caller's. */
export function noteWrite(dir: string, line: Line) {
  if (typeof process.kill !== 'function') return;
  const note = noteOf(dir);
  fs.mkdirSync(path.dirname(note), { recursive: true });
  fs.appendFileSync(note, JSON.stringify(line) + '\n');
}
/** What a file the history does not keep held, for its line. */
export const heldThere = (was: Buffer | null) => (was ? { before: digest(was), was: was.toString('base64') } : { before: null });
export const noted = (dir: string) => fs.existsSync(noteOf(dir));
export const dropNote = (dir: string) => fs.rmSync(noteOf(dir), { force: true });

/** Says that a call is done though the history has no commit of it. Under the project's lock. */
export function noteMade(dir: string, call: string) {
  if (typeof process.kill !== 'function') return;
  const file = madeOf(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if ((fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MADE_BYTES) {
    const lines = linesOf(file);
    writeFileAtomic(file, lines.slice(lines.length >> 1).join('\n') + '\n');
  }
  fs.appendFileSync(file, call + '\n');
}
export const wasMade = (dir: string, call: string) => linesOf(madeOf(dir)).includes(call);

/** Puts back what a lost operation wrote, under the project's lock. A file that holds anything but what it wrote there was
 * changed since by someone else and stays, and so does everything once the operation is done. */
export function recoverWrites(dir: string, head: string | null) {
  if (!noted(dir)) return;
  const wrote = new Map<string, { first: Line; bodies: Set<string> }>();
  for (const text of linesOf(noteOf(dir))) {
    const l = JSON.parse(text) as Line;
    if (l.base !== head || wasMade(dir, l.call)) continue;
    const w = wrote.get(l.file) ?? { first: l, bodies: new Set() };
    wrote.set(l.file, w);
    w.bodies.add(l.body);
  }
  for (const [file, { first, bodies }] of wrote) {
    const abs = path.join(dir, file);
    if (!fs.existsSync(abs) || !bodies.has(digest(fs.readFileSync(abs)))) continue;
    if (first.before === null) fs.rmSync(abs);
    else writeFileAtomic(abs, first.was !== undefined ? Buffer.from(first.was, 'base64') : fs.readFileSync(path.join(dir, 'history', 'objects', first.before)));
  }
  dropNote(dir);
}
