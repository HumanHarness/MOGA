// A live-synced file that is here but cannot be read right now (docs/decisions/sync.md#unreadable): another app holds it
// while it writes a new version (Windows opens files exclusively), it is not allowed, or the system is out of handles.
// It is not removed: taken for a removal, the room would remove it from every copy. What it holds is not known yet
// either, so it reads as the room has it (unchanged for now), stays changed here and is read again in a while, until
// it can be read and goes as any change. Only a file that is not there (ENOENT) is removed here.
import type { Files } from '../core/sync-patch.ts';

/** Whether a read's error says the file is not there: removed here, or a folder of its path. Any other (EBUSY, EACCES,
 * EPERM, EISDIR, EMFILE…) says it is there and cannot be read now. */
export const gone = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException | undefined)?.code ?? '');

export class Unread {
  /** How long until a file that could not be read is read again (and a fetch held over one is tried again). */
  static RETRY = 5_000;
  private readonly files = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly dirty: Set<string>;
  private readonly again: () => void;
  /** dirty: the copy's files changed here, which a file that cannot be read stays in; again: measures them again. */
  constructor(dirty: Set<string>, again: () => void) {
    this.dirty = dirty;
    this.again = again;
  }

  /** Each file read with `read` into a new Files. One there that cannot be read now takes its value in `known` (the
   * room's as this copy has it: unchanged for now), or is left out when known is null (its value is not known: a write
   * here puts the room's over it as before). */
  each(files: Iterable<string>, known: Files | null | undefined, read: (out: Files, f: string) => void): Files {
    const out: Files = {};
    for (const f of files) {
      try {
        read(out, f);
        this.files.delete(f);
      } catch (e) {
        if (gone(e)) {
          this.files.delete(f);
          continue;
        }
        this.files.add(f);
        if (known?.[f] !== undefined) out[f] = known[f];
      }
    }
    return out;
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
