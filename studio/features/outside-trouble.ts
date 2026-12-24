// What the notice about files changed outside MOGA speaks of now: each file that does not parse once, until it does, and a
// lock git left behind once, until it is gone. There is one notice, so the files come first, as they have a way back, and
// the lock waits until nothing more is said of them (features/outside-notice.ts shows it).
import type { OutsideTrouble } from '../../core/history.ts';

export type Broken = OutsideTrouble['broken'][number];
export type Said = {
  /** the files that do not parse and were spoken of, or are the tab in front's to say */
  told: string[];
  /** of those, the ones the notice still speaks of */
  files: Broken[];
  /** the lock: to be said, or said and closed */
  lock: 'say' | 'closed' | null;
};
export const nothingSaid: Said = { told: [], files: [], lock: null };

/** What to speak of after hearing how things are; `front` is the file whose tab says itself why it does not compile. */
export function heard(was: Said, { broken, gitLock }: OutsideTrouble, front?: string): Said {
  const speaks = (b: Broken) => was.files.some((x) => x.file === b.file) || (!was.told.includes(b.file) && b.file !== front);
  return { told: broken.map((b) => b.file), files: broken.filter(speaks), lock: gitLock ? (was.lock ?? 'say') : null };
}
/** Which the notice shows. */
export const showing = (s: Said): 'files' | 'lock' | null => (s.files.length ? 'files' : s.lock === 'say' ? 'lock' : null);
/** The notice was closed: what it showed is not said again. */
export const closed = (s: Said): Said => (showing(s) === 'files' ? { ...s, files: [] } : { ...s, lock: s.lock && 'closed' });
/** The files that can are going back: the notice goes on about the others. */
export const goneBack = (s: Said): Said => ({ ...s, files: s.files.filter((b) => !b.back) });
