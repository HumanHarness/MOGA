// A live copy's change that brings bytes puts them up to the Hub first (sync.md#media), so no copy ever hears of a file
// it cannot fetch (ops/live-copy.ts flush). A file the room names already (one moved here) sends nothing up.
import { isBytes, type Change, type Files } from '../core/sync-patch.ts';
import { checkedPath } from './branch-migrate.ts';
import { inCloud } from './live-sealed.ts';
import type { MediaMover } from './live-options.ts';

/** Uploads the bytes of each file in changes that the cloud lacks, saying how far each is (progress) and each one
 * done; stops at the first that fails and answers it with its error (the change then stays changed here and goes again
 * later; a cut upload resumes at the next chunk). shadow: the project as the room has it. */
export async function uploadChanges(
  dir: string,
  changes: readonly Change[],
  shadow: Files,
  media: MediaMover,
  say: { progress: (file: string, done: number, total: number) => void; done: () => void },
): Promise<{ file: string; error: unknown } | undefined> {
  for (const c of changes) {
    if (!('value' in c) || !isBytes(c.value) || (await inCloud(shadow, c.file, c.value, media))) continue;
    try {
      await media.upload(checkedPath(dir, ...c.file.split('/')), c.file, c.value.$bytes, (done, total) => say.progress(c.file, done, total));
      say.done();
    } catch (error) {
      return { file: c.file, error };
    }
  }
}
