// A live copy's change that brings bytes puts them up to the Hub first (sync.md#media), so no copy ever hears of a file
// it cannot fetch (ops/live-copy.ts flush). A file the room names already (one moved here) sends nothing up.
import { isBytes, type Bytes, type Change, type Files } from '../core/sync-patch.ts';
import { checkedPath } from './branch-migrate.ts';
import { hubAfter, hubStatus } from './hub.ts';
import { inCloud } from './live-sealed.ts';
import type { MediaMover } from './live-options.ts';

/** How long a copy waits after an upload failed before it asks again (the Hub's Retry-After when that is longer), and
 * how long files put up are taken as still there: within the day the space keeps their room (hub/space.ts). */
export const upload = { retryMs: 30_000, keptMs: 12 * 3600_000 };

const bytesIn = (changes: readonly Change[]) => changes.flatMap((c) => ('value' in c && isBytes(c.value) ? [{ file: c.file, bytes: c.value }] : []));
/** The chunks as they lie in the cloud: another name once the project is sealed or its key changes. */
const chunksOf = (v: Bytes) => v.$bytes.chunks.join(' ');

/** One copy's uploads. A change with several files goes whole once every one of them is up, so a try that fails keeps
 * what it put up for the next (#2739): one that began again each time would ask for the same files for ever when they
 * are more than the Hub answers in a minute. */
export class Uploads {
  /** files put up whose change is not sent yet, by their chunks, and when */
  private readonly up = new Map<string, number>();
  private failure: { until: number; busy: boolean; of: string; files: Set<string> } | undefined;

  /** Whether these changes wait for a try that failed: every one while the Hub is busy, else the same files. */
  waits(changes: readonly Change[]): boolean {
    const files = bytesIn(changes);
    if (!files.length || !this.failure || Date.now() >= this.failure.until) return false;
    return this.failure.busy || this.failure.of === this.named(files);
  }
  private named = (files: { file: string; bytes: Bytes }[]) => files.map((f) => `${f.file} ${chunksOf(f.bytes)}`).join('\n');

  /** A file was written here: one a try failed on goes at once, unless the Hub is busy. */
  wrote(rel: string) {
    if (!this.failure?.busy && this.failure?.files.has(rel)) this.failure = undefined;
  }
  /** The link is back: what failed for want of it goes at once. */
  joined() {
    if (!this.failure?.busy) this.failure = undefined;
  }
  /** The change that names the files went: one that comes back asks for its room again. */
  sent() {
    this.up.clear();
    this.failure = undefined;
  }

  /** Uploads the bytes of each file in changes that the cloud lacks, saying how far each is (progress) and each one
   * done; stops at the first that fails and answers it with its error and how long to wait (the change then stays
   * changed here and goes again later; a cut upload resumes at the next chunk). shadow: the project as the room has it. */
  async put(
    dir: string,
    changes: readonly Change[],
    shadow: Files,
    media: MediaMover,
    say: { progress: (file: string, done: number, total: number) => void; done: () => void },
  ): Promise<{ file: string; error: unknown; wait: number } | undefined> {
    for (const { file, bytes } of bytesIn(changes)) {
      const at = this.up.get(chunksOf(bytes));
      if ((at !== undefined && Date.now() - at < upload.keptMs) || (await inCloud(shadow, file, bytes, media))) continue;
      try {
        await media.upload(checkedPath(dir, ...file.split('/')), file, bytes.$bytes, (done, total) => say.progress(file, done, total));
        this.up.set(chunksOf(bytes), Date.now());
        say.done();
      } catch (error) {
        const wait = Math.max(upload.retryMs, hubAfter(error) ?? 0);
        const files = bytesIn(changes);
        this.failure = { until: Date.now() + wait, busy: hubStatus(error) === 429, of: this.named(files), files: new Set(files.map((f) => f.file)) };
        return { file, error, wait };
      }
    }
  }
}
