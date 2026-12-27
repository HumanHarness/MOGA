// What storage still has of a path deleted and made again before the mirror ran (#3052; fs.ts wentAway).
import { staleIn } from './opfs-dir.ts';

type Tab = {
  ROOT: string;
  wentAway: Set<string>;
  /** What is at a path in memory. */
  now(abs: string): 'file' | 'folder' | null;
  settled(abs: string): void;
  failed(abs: string, err: unknown): void;
};

/** What storage still has of the paths that went since the last mirror and are there again, at or above the ones to
 * mirror: `gone`, files gone from memory; `inTheWay`, a folder where a file is now, or the other way round, to be removed
 * before anything is written there. One that cannot be read (`unread`) is kept for a later pass, and counts as its own
 * failure: what is under it is written all the same. */
export async function wentBefore(root: FileSystemDirectoryHandle, paths: string[], { ROOT, wentAway, now, settled, failed }: Tab) {
  const gone: string[] = [];
  const inTheWay = new Set<string>();
  const unread = new Set<string>();
  // one still gone is removed whole
  for (const p of [...wentAway].filter((w) => now(w) !== null && paths.some((q) => q === w || q.startsWith(w + '/')))) {
    wentAway.delete(p);
    try {
      for (const rel of await staleIn(root, p.slice(ROOT.length + 1), (rel) => now(`${ROOT}/${rel}`))) {
        const abs = `${ROOT}/${rel}`;
        if (now(abs) === null) gone.push(abs);
        else inTheWay.add(abs);
      }
      if (!inTheWay.has(p)) settled(p);
    } catch (err) {
      wentAway.add(p);
      unread.add(p);
      failed(p, err);
    }
  }
  return { gone, inTheWay, unread };
}
