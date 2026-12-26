// A live-synced file that is here but cannot be read right now (docs/decisions/sync.md#unreadable): another app holds it
// while it writes a new version (Windows opens files exclusively), it is not allowed, or the system is out of handles.
// It is not removed: taken for a removal, the room would remove it from every copy. What it holds is not known yet
// either, so it reads as the room has it (unchanged for now), stays changed here and is read again in a while, until
// it can be read and goes as any change. Only a file that is not there (ENOENT) or replaced by a folder is removed here.
// Nor is what the room sends written over it meanwhile (`mine`): it may hold a change made here, which goes over the room's
// once it can be read (a document held as live-tsx.ts holds one, bytes fetched as live-sealed.ts FetchStamps begins one).
// One the room removed meanwhile is removed here once it can be read, unless it changed here since (`each`).
import fs from 'node:fs';
import { logError } from '../core/log.ts';
import path from 'node:path';
import { isBytes, same, type Bytes, type Files } from '../core/sync-patch.ts';
import { renameWhenFree, tempBeside } from './write-atomic.ts';

/** Whether a read's error says the file is not there: removed here, a folder on its path, or a folder in its place (a
 * file replaced by a folder of the same name is removed, and the files in the folder are new). Any other (EBUSY,
 * EACCES, EPERM, EMFILE…) says it is there and cannot be read now. */
export const gone = (e: unknown) => {
  const { code, path: at } = (e as NodeJS.ErrnoException | undefined) ?? {};
  if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(code ?? '')) return true;
  // Windows may refuse to open a folder as a file with EPERM or EACCES rather than EISDIR
  try {
    return !!at && !!fs.statSync(at, { throwIfNoEntry: false })?.isDirectory();
  } catch {
    return false;
  }
};

export class Unread {
  /** How long until a file that could not be read is read again (and a fetch held over one is tried again). */
  static RETRY = 5_000;
  private readonly files = new Set<string>();
  /** per file that cannot be read now: the room's value when it was first found so (what its change here started from) */
  private readonly from = new Map<string, unknown>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly dirty: Set<string>;
  private readonly again: () => void;
  /** Removes a file here as the room removed it (the copy sets it). */
  remove: (f: string) => void = () => {};
  /** dirty: the copy's files changed here, which a file that cannot be read stays in; again: measures them again. */
  constructor(dirty: Set<string>, again: () => void) {
    this.dirty = dirty;
    this.again = again;
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Each file read with `read` into a new Files. One there that cannot be read now takes its value in `known` (the
   * room's as this copy has it: unchanged for now), or is left out when known is null (its value is not known: a write
   * here asks `mine` first). A file first found so with `known` keeps its value there as where its change here started.
   * One the room removed since (not in `known` now) that reads as that value, nobody here changed: it is removed here
   * too and left out (TsxFiles.write: removed by another copy, the typing goes with it), never sent back as added; one
   * that changed here since goes back as the person's. */
  each(files: Iterable<string>, known: Files | null | undefined, read: (out: Files, f: string) => void): Files {
    const out: Files = {};
    for (const f of files) {
      try {
        read(out, f);
        const was = this.from.get(f);
        this.files.delete(f);
        this.from.delete(f);
        if (was === undefined || !known || known[f] !== undefined || !(f in out) || !alike(out[f], was)) continue;
        delete out[f];
        this.remove(f);
      } catch (e) {
        if (gone(e)) {
          this.files.delete(f);
          this.from.delete(f);
          continue;
        }
        this.files.add(f);
        if (known && !this.from.has(f)) this.from.set(f, structuredClone(known[f]));
        if (known?.[f] !== undefined) out[f] = known[f];
      }
    }
    return out;
  }

  /** Whether f could not be read when last read. */
  has(f: string): boolean {
    return this.files.has(f);
  }

  /** Of these files, those that could not be read when last read against the room's values (`each` with `known`), each
   * with the value its change here started from. What they hold is not known, so they may hold a change made here: the
   * room's value is never written over them, they stay changed here and are read again in a while (`held`). A file
   * first found unreadable by a read with no `known` (writing what the room sends) was not changed here as far as this
   * copy knows (not in its changed files), so it is not among them. */
  mine(files: Iterable<string>): Map<string, unknown> {
    const out = new Map<string, unknown>();
    for (const f of files) {
      if (!this.files.has(f) || !this.from.has(f)) continue;
      out.set(f, this.from.get(f));
      this.dirty.add(f);
      this.held(f);
    }
    return out;
  }

  /** f, found unreadable, was written here since the copy looked: its change started from this value. */
  since(f: string, from: unknown): void {
    if (!this.from.has(f)) this.from.set(f, structuredClone(from));
    this.held(f);
  }

  /** Whether f could not be read when last read; then every such file is changed here again and read again in a while
   * (`again`), even if nothing touches it meanwhile (a lock let go changes no stamp) and a change heard meanwhile took
   * it for unchanged. The timer holds no process open, and `again` does nothing once its copy stopped. */
  held(f: string): boolean {
    if (!this.files.has(f)) return false;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      for (const g of this.files) this.dirty.add(g);
      this.again();
    }, Unread.RETRY);
    this.timer.unref?.();
    return true;
  }
}

/** The same value; for bytes, the same bytes whatever their chunks (sealed or plain). */
const alike = (a: unknown, b: unknown) => (isBytes(a) && isBytes(b) ? a.$bytes.size === b.$bytes.size && a.$bytes.sha256 === b.$bytes.sha256 : same(a, b));

/** Bytes fetched for a file on its way that cannot be read when they arrive (FetchStamps `unsure`, live-sealed.ts): not
 * put over it, and not fetched again either (a download deletes its finished chunks, so each try fetched the whole
 * file: a 2 GB video another app holds, 2 GB every few seconds). They are kept in the temporary file they were fetched
 * into beside the file's place (named as ops/write-atomic.ts tempBeside, so one a killed process left is swept,
 * ops/history-files.ts sweepTemps; never synced), and only putting them in place is tried again, each wait twice the
 * one before up to `CAP`, so a file that stays unreadable (not allowed) costs a look every few minutes. They go once
 * put in place, once the file is no longer on its way for them, and when the copy stops. */
export class Arrived {
  /** The longest wait between two tries. */
  static CAP = 300_000;
  private readonly kept = new Map<string, { want: Bytes; file: string; wait: number }>();

  /** Whether bytes for f as `want` are kept. */
  has(f: string, want: Bytes): boolean {
    return same(this.kept.get(f)?.want, want);
  }

  /** Fetches f's bytes into a new file beside `to` (sync.md#large) unless they are kept already: the file they are in,
   * 'here' when the file in place holds them, none when kept, null when the fetch failed (tried again soon). */
  async fetch(f: string, want: Bytes, to: string, fetch: (into: string) => Promise<'fetched' | 'here'>): Promise<string | undefined | null> {
    if (this.has(f, want)) return undefined;
    const into = tempBeside(to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    return fetch(into).then(
      (r) => (r === 'here' ? r : into),
      () => null,
    );
  }

  /** Removes a file fetched (fetch) that was neither put in place nor kept: no longer wanted, or the copy stopped. */
  release(file: string | undefined | null) {
    if (!file || file === 'here' || [...this.kept.values()].some((k) => k.file === file)) return;
    fs.rmSync(file, { force: true });
  }

  /** A scanner can briefly hold a closed download. Cleanup must never strand a fetch in the active set. */
  finish(file: string | undefined | null) {
    try {
      this.release(file);
    } catch {
      try {
        this.release(file);
      } catch (e) {
        logError('sync.release', e);
      }
    }
  }

  /** Keeps the bytes fetched into `file` for f as `want` (none: the ones kept already; 'here': the file in place held
   * them, nothing to keep); answers how long to wait before trying again. */
  keep(f: string, want: Bytes, file?: string | 'here'): number {
    const was = this.kept.get(f);
    if (was && same(was.want, want)) {
      if (file && file !== 'here' && file !== was.file) fs.rmSync(file, { force: true });
      was.wait = Math.min(was.wait * 2, Arrived.CAP);
      return was.wait;
    }
    this.drop(f);
    if (file && file !== 'here') this.kept.set(f, { want, file, wait: Unread.RETRY });
    return Unread.RETRY;
  }

  /** Puts the bytes that just arrived in `file` for f, or else the ones kept for f as `want`, at `to`, whole (a rename);
   * 'here': the file in place holds them already. False when none came and none are kept (or their file went). */
  put(f: string, want: Bytes, to: string, file?: string | 'here'): boolean {
    if (file === 'here') return true;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (file) return (renameWhenFree(file, to), true);
    const k = this.kept.get(f);
    if (!k || !same(k.want, want) || !fs.existsSync(k.file)) return false;
    renameWhenFree(k.file, to);
    this.kept.delete(f);
    return true;
  }

  /** Lets go of what is kept for f. */
  drop(f: string) {
    const k = this.kept.get(f);
    this.kept.delete(f);
    if (k) fs.rmSync(k.file, { force: true });
  }

  /** Lets go of what is kept for files no longer on their way for those bytes. */
  sweep(fetching: Map<string, Bytes>) {
    for (const [f, k] of this.kept) if (!same(fetching.get(f), k.want)) this.drop(f);
  }

  /** Lets go of everything (the copy stopped). */
  clear() {
    for (const f of this.kept.keys()) this.drop(f);
  }
}
