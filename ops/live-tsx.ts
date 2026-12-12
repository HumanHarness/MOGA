// Live sync's TSX files on this copy (docs/decisions/tsx-format.md#recommend): what a file that does not parse means to
// sync, and the canonical bytes. A composition in TSX syncs as its tree (core/tsx-tree.ts); while the file on disk does
// not parse (an agent half way through, a person typing) this copy sends nothing of it and writes nothing over it: to
// sync the file is still the tree it last had, and the room's changes meanwhile go to that tree. Once it parses again,
// what was changed in it is measured from the tree its edit started from and put on top of the tree as it is now, so
// another copy's change made meanwhile is neither undone nor written over the person's typing. Checked in
// formal/tsx/Tsx.tla (Held, Rebase) and test/tsx-sync-monkey.test.ts.
import fs from 'node:fs';
import { applyAll, diff, diffFiles, hasTsxParser, tsxReady, movedAdds, parseFile, relabel, type Change, type Files, type Moved } from '../core/sync-patch.ts';
import { isTree, isTsxPath, printTree, type TsxTree } from '../core/tsx-tree.ts';
import './tsx-parse.ts'; // reads compositions' TSX into trees here (core/sync-patch.ts parseFile)

export class TsxFiles {
  /** per file: the tree on disk as sync last had it (read, or written by sync) */
  private last = new Map<string, TsxTree>();
  /** per file that does not parse now: the tree its edit started from */
  private from = new Map<string, TsxTree>();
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

  /** The files that do not parse now, held back. */
  held(): string[] {
    return [...this.from.keys()];
  }

  /** A synced file read from disk (abs) into out, unless there is nothing of it to sync; a TSX file written another way
   * is written again in its canonical bytes. room: the room's value as this copy has it. */
  load(out: Files, f: string, abs: string, room: unknown): void {
    const text = fs.readFileSync(abs, 'utf8');
    const r = this.read(f, parseFile(f, text), text, room);
    if (r.canonical !== undefined) fs.writeFileSync(abs, r.canonical);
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
   * written another way. undefined value: nothing (a new file that never parsed). */
  read(f: string, v: unknown, text: string, room: unknown): { value: unknown; canonical?: string } {
    if (!isTsxPath(f)) return { value: v };
    if (isTree(v)) {
      const from = this.from.get(f);
      const last = this.last.get(f);
      let value: TsxTree = v;
      if (from && last) {
        // the moves made meanwhile, made in the tree the edit started from and in the file alike, so what was changed
        // in an element this copy added lands on it under its new id
        const was = { [f]: structuredClone(from) as unknown };
        const now = { [f]: structuredClone(v) as unknown };
        for (const step of this.moves.get(f) ?? []) {
          relabel(now, step, was);
          relabel(was, step);
        }
        // an element added meanwhile under an id the tree took meanwhile goes in beside it (`add`), not over it
        const files = { [f]: structuredClone(last) as unknown };
        applyAll(files, diff(f, was[f], now[f]));
        value = files[f] as TsxTree;
      }
      this.from.delete(f);
      this.moves.delete(f);
      this.last.set(f, value);
      const bytes = printTree(value);
      return { value, ...(bytes !== text ? { canonical: bytes } : {}) };
    }
    const known = this.last.get(f) ?? (isTree(room) ? room : undefined);
    if (!known) return { value: undefined };
    if (!this.from.has(f)) this.from.set(f, known);
    return { value: known };
  }

  /** Before sync writes a file: false when it is held (it does not parse); then the tree written is what sync takes the
   * file to be until it parses again, and the bytes on disk stay the person's. */
  write(f: string, want: unknown): boolean {
    if (!isTsxPath(f)) return true;
    if (isTree(want)) this.last.set(f, want);
    else this.last.delete(f);
    if (!this.from.has(f)) return true;
    if (want === undefined) {
      // removed by another copy: the typing goes with it, as an edit of a removed element does (it stays in history)
      this.from.delete(f);
      this.moves.delete(f);
      return true;
    }
    return false;
  }

  /** Elements this copy added that went in under another id (ops/live-copy.ts measure): kept for each held file. */
  moved(moves: Moved[]): void {
    for (const f of this.from.keys()) {
      const mine = moves.filter((m) => m.file === f);
      if (mine.length) this.moves.set(f, [...(this.moves.get(f) ?? []), mine]);
    }
  }
}
