// Live sync's documents on this copy (docs/decisions/tsx-format.md#recommend): what a file that does not parse means to
// sync, and the canonical bytes. A composition in TSX syncs as its tree (core/tsx-tree.ts); while the file on disk does
// not parse (an agent half way through, a person typing) this copy sends nothing of it and writes nothing over it: to
// sync the file is still the tree it last had, and the room's changes meanwhile go to that tree. Once it parses again,
// what was changed in it is measured from the tree its edit started from and put on top of the tree as it is now, so
// another copy's change made meanwhile is neither undone nor written over the person's typing. Checked in
// formal/tsx/Tsx.tla (Held, Rebase) and test/tsx-sync-monkey.test.ts.
// A JSON file that does not parse, an empty TSX file (it parses, as a tree with no root) and any file left with no
// bytes where sync last knew some are held the same way (#2046): what a full disk or a power cut leaves is never sent
// as the file, nor as every element removed (formal/sync/CrashWrite.tla Guard). The status says which and why.
import fs from 'node:fs';
import { log } from '../core/log.ts';
import {
  applyAll,
  diff,
  diffFiles,
  formatFile,
  hasTsxParser,
  jsonDocument,
  same,
  tsxReady,
  movedAdds,
  parseFile,
  relabel,
  type Change,
  type Files,
  type Moved,
} from '../core/sync-patch.ts';
import { isTree, isTsxPath, printTree, type TsxTree } from '../core/tsx-tree.ts';
import { writeFileAtomic } from './write-atomic.ts';
import './tsx-parse.ts'; // reads compositions' TSX into trees here (core/sync-patch.ts parseFile)

/** TypeScript's and JavaScript's project settings: named .json, written as JSON with comments. */
const JSONC = /(^|\/)[jt]sconfig(\.[^/]+)?\.json$/;
/** Why a file is held: it does not parse, or it is empty where it was not. */
export type HeldWhy = 'parse' | 'empty';

/** Whether a document's text, read as v (core/sync-patch.ts parseFile), is not one to sync or show as it is: it does not
 * parse, or it is empty where it has to hold something. */
export function unsound(f: string, v: unknown, text: string): HeldWhy | null {
  if (isTsxPath(f)) return !isTree(v) ? 'parse' : text.trim() ? null : 'empty';
  // a JSON document's value is its own text only when it does not parse (a JSON string parses to its contents);
  // TypeScript's settings, which allow comments and trailing commas (JSONC), are text
  return jsonDocument(f) && v === text && !JSONC.test(f) ? (text ? 'parse' : 'empty') : null;
}

export class TsxFiles {
  /** per file: the tree on disk as sync last had it (read, or written by sync); for another document only while it is
   * held, the value sync takes it to be */
  private last = new Map<string, unknown>();
  /** per file held now: the value its edit started from */
  private from = new Map<string, unknown>();
  /** per file held now: why */
  private why = new Map<string, HeldWhy>();
  /** per file that does not parse now: elements this copy added that went in under another id meanwhile, in the order
   * they did (formal/tsx/Tsx.tla, hmoves) */
  private moves = new Map<string, Moved[][]>();

  /** Resolves once TSX files can be read as trees (the web version loads its parser when a project's sync starts). */
  ready(): Promise<void> {
    return tsxReady();
  }

  /** Whether this copy syncs the file: a TSX file only where it can be read as its tree (not yet in the web version). */
  carries(f: string): boolean {
    return !isTsxPath(f) || hasTsxParser();
  }

  /** The files held back now (they do not parse, or are empty where they were not). */
  held(): string[] {
    return [...this.from.keys()];
  }
  /** Why each held file is held. */
  heldWhy(): Record<string, HeldWhy> {
    return Object.fromEntries(this.why);
  }

  /** Whether the file read is not one to sync as it is: a document that does not parse, an empty TSX file, or any file
   * left with no bytes where sync knew some. */
  private broken(f: string, v: unknown, text: string, known: unknown): HeldWhy | null {
    const why = unsound(f, v, text);
    // a JSON document the room has only ever had as text (written by hand with comments) is text, as any other file
    if (why && (isTsxPath(f) || known === undefined || typeof known !== 'string')) return why;
    return text === '' && typeof known === 'string' && known !== '' ? 'empty' : null;
  }

  /** A synced file read from disk (abs) into out, unless there is nothing of it to sync; a TSX file written another way
   * is written again in its canonical bytes. room: the room's value as this copy has it. */
  load(out: Files, f: string, abs: string, room: unknown): void {
    let text: string;
    try {
      text = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      // removed here: a held file deleted on purpose is let go, and its removal syncs as any other
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') this.release(f);
      throw e;
    }
    const r = this.read(f, parseFile(f, text), text, room);
    // beside it and renamed in: a full disk part way never leaves the document cut (#2046)
    if (r.canonical !== undefined) writeFileAtomic(abs, r.canonical);
    if (r.value !== undefined) out[f] = r.value;
  }

  /** What changed here (ops/live-copy.ts): from the room's files with this copy's change on its way (base) to the files
   * on disk (local). An element that change added which is under another id with the room's change (next) than in base
   * (it went in beside another under a free id, core/sync-patch.ts `add`, or back) has its new id in both first, so
   * what was changed in it since goes to it, not to the other (formal/tsx/Tsx.tla, Move); a file held meanwhile keeps
   * the move for when it parses again. */
  measure(base: Files, local: Files, here: Set<string>, next: Files, sent: Change[]): Change[] {
    const moves = movedAdds(base, next, sent);
    if (moves.length) {
      relabel(local, moves, base);
      relabel(base, moves);
      this.moved(moves);
    }
    return diffFiles(base, local, here);
  }

  /** What sync takes a file on disk to be. v: the file read (a tree, or its text when it does not parse); room: the
   * room's value as this copy has it. Answers the value, and the canonical bytes to write when the file is a tree
   * written another way. undefined value: nothing (a new file that never parsed, held while it has text). */
  read(f: string, v: unknown, text: string, room: unknown): { value: unknown; canonical?: string } {
    const tsx = isTsxPath(f);
    const known = this.last.get(f) ?? (tsx ? (isTree(room) ? room : undefined) : room);
    const why = this.broken(f, v, text, known);
    if (why) {
      if (known === undefined) {
        // a new file sync never had whole: nothing of it is sent, and one with something in it that does not parse is
        // held all the same, so the Studio says which and why (an empty new file is only not sent yet)
        if (!text.trim()) return { value: undefined };
        if (!this.from.has(f)) log('warn', 'sync.held', { data: { file: f, why: 'parse' } });
        this.from.set(f, undefined);
        this.why.set(f, 'parse');
        return { value: undefined };
      }
      if (!this.from.has(f)) {
        // a copy: the room's value may be changed in place as its changes come in, and this is where the edit started
        this.from.set(f, structuredClone(known));
        if (!tsx) this.last.set(f, known);
        log('warn', 'sync.held', { data: { file: f, why } });
      }
      this.why.set(f, why);
      return { value: known };
    }
    const from = this.from.get(f);
    const last = this.last.get(f);
    let value = v;
    if (from !== undefined && last !== undefined) {
      // the moves made meanwhile, made in the tree the edit started from and in the file alike, so what was changed
      // in an element this copy added lands on it under its new id
      const was = { [f]: structuredClone(from) };
      const now = { [f]: structuredClone(v) };
      for (const step of this.moves.get(f) ?? []) {
        relabel(now, step, was);
        relabel(was, step);
      }
      // an element added meanwhile under an id the tree took meanwhile goes in beside it (`add`), not over it
      const files = { [f]: structuredClone(last) };
      applyAll(files, diff(f, was[f], now[f]));
      value = files[f];
    }
    this.from.delete(f);
    this.moves.delete(f);
    this.why.delete(f);
    if (!tsx) {
      this.last.delete(f);
      // what another copy changed meanwhile is in the file too, so the next read of it is this value
      return { value, ...(value !== v && !same(value, v) ? { canonical: formatFile(f, value) } : {}) };
    }
    this.last.set(f, value);
    const bytes = printTree(value as TsxTree);
    return { value, ...(bytes !== text ? { canonical: bytes } : {}) };
  }

  /** Before sync writes a file: false when it is held; then the value written is what sync takes the file to be until
   * it is whole again, and the bytes on disk stay as they are. */
  write(f: string, want: unknown): boolean {
    const held = this.from.has(f);
    if (isTsxPath(f)) {
      if (isTree(want)) this.last.set(f, want);
      else this.last.delete(f);
    } else if (held) this.last.set(f, want);
    if (!held) return true;
    if (want === undefined) {
      // removed by another copy: the typing goes with it, as an edit of a removed element does (it stays in history)
      this.release(f);
      return true;
    }
    return false;
  }

  /** Holds a document that cannot be read now and may hold a change made here (ops/live-unread.ts), whose change
   * started from `from`: sync takes it to be `want` (the room's value it is not written), and once it can be read what
   * was changed in it since `from` goes over that, as a held file's edit does. */
  hold(f: string, from: unknown, want: unknown): void {
    if (!this.from.has(f)) this.from.set(f, structuredClone(from));
    if (isTsxPath(f) && !isTree(want)) this.last.delete(f);
    else this.last.set(f, want);
  }

  /** Lets a held file go, with the edit it held. */
  private release(f: string): void {
    this.from.delete(f);
    this.moves.delete(f);
    this.why.delete(f);
    this.last.delete(f);
  }

  /** Elements this copy added that went in under another id (ops/live-copy.ts measure): kept for each held file. */
  moved(moves: Moved[]): void {
    for (const f of this.from.keys()) {
      const mine = moves.filter((m) => m.file === f);
      if (mine.length) this.moves.set(f, [...(this.moves.get(f) ?? []), mine]);
    }
  }
}
