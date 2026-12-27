// Two tabs of one browser on the same projects (docs/decisions/sync.md#atomic). Each tab keeps the projects in memory
// and mirrors what it writes to browser storage (OPFS, store.ts); before this, the two never heard of each other, so
// the second tab's mirror wrote its older copy of a file over the first's edit and one edit was lost for good.
//
// Now a mirror runs under a lock every tab of the origin shares (navigator.locks), so one tab's mirror of an
// operation's files lands whole before the other's starts; before it writes a file it reads what storage has, and when
// another tab wrote it since this tab last read it, the two are merged property by property (a composition in TSX
// element by element and attribute by attribute), as two copies of a live-synced project are (core/sync-patch.ts: this tab's changes since then, on top of the other's). After a mirror the
// tab says which files it wrote (BroadcastChannel), and every other tab takes them into memory, under the project's
// lock, unless it changed the file itself meanwhile (its own next mirror merges them).
import { applyAll, diff, formatFile, parseFile } from '../../core/sync-patch.ts';
import { isTsxPath } from '../../core/tsx-tree.ts';
import { keyOf, newer, settled, type Times } from './edit-times.ts';

/** Files merged by their content: JSON documents, compositions in TSX and text; any other file (media) is replaced
 * whole, the later wins. */
const MERGED = /\.(json|jsonl|md|txt|tsx)$/;
const MAX = 4 * 1024 * 1024;
export const merges = (abs: string, size: number) => MERGED.test(abs) && size <= MAX;

/** Each merged file's text as this tab last read it from browser storage or wrote it there: what the tabs agreed on. */
const base = new Map<string, string>();
const dec = new TextDecoder();
export function remember(abs: string, data: Uint8Array | null) {
  const text = data && merges(abs, data.length) ? dec.decode(data) : undefined;
  if (text !== undefined) base.set(abs, text);
  else base.delete(abs);
  settled(abs, text);
}
export const agreed = (abs: string) => base.get(abs);

/** This tab's text and another tab's, both changed from what they agreed on: this tab's changes on top of the other's.
 * A composition in TSX is merged as its tree (core/sync-patch.ts parseFile), as live sync merges it. Text that is
 * neither (or does not parse) is one value. A value both changed is the newer edit's (edit-times.ts), whichever tab
 * stores its own last; without the times, this tab's. */
export function merge(file: string, agreedText: string | undefined, mine: string, theirs: string, times?: { mine: Times; theirs: Times }): string {
  const whole = times && times.theirs.at > times.mine.at ? theirs : mine;
  // Both tabs can add independent first translations or read marks.
  if (agreedText === undefined && file !== 'library/reads.json' && !/^locales\/[^/]+\.json$/.test(file)) return whole;
  if (theirs === agreedText) return mine;
  if (mine === agreedText) return theirs;
  // a history's log of commits (ops/history.ts): each tab appended its own; both kept, the other's first
  if (file.endsWith('.jsonl')) {
    const had = new Set(theirs.split('\n'));
    const more = mine.split('\n').filter((l) => l && !had.has(l));
    return more.length ? `${theirs.replace(/\n?$/, '\n')}${more.join('\n')}\n` : theirs;
  }
  if (!file.endsWith('.json') && !isTsxPath(file)) return whole;
  const [a, m, t] = [agreedText, mine, theirs].map((s) => (s === undefined ? undefined : parseFile(file, s)));
  if ([a, m, t].some((v) => typeof v === 'string')) return whole;
  // JSON collection edits need the project path. Keep tab-local TSX id handling unchanged.
  const key = keyOf(file);
  const files: Record<string, unknown> = { [key]: t };
  const own = diff(key, a, m);
  applyAll(files, times ? newer(own, diff(key, a, t), times) : own);
  return formatFile(file, files[key]);
}

/** Runs fn alone among this origin's tabs (every mirror, every take of another tab's files); at once without locks. */
export function alone<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined;
  return locks ? (locks.request('moga-opfs', fn) as Promise<T>) : fn();
}

const ID = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Math.random());
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('moga-opfs') : null;
/** What a tab says it wrote to browser storage, or removed there, and when it had changed each file. */
export type Told = { paths: string[]; times?: Record<string, Times> };
export function tell(paths: string[], times: Record<string, Times> = {}) {
  if (paths.length) channel?.postMessage({ tab: ID, paths, times } satisfies Told & { tab: string });
}
/** Files another tab's are never taken from: a project's lock is the tab's own (taken over, it would stop this tab's
 * changes until it was broken), and so are the stamp its live sync looks for (ops/write-signal.ts) and a write the other
 * tab has not finished. Taking a file stamps the project here, as any write does, so a stamp taken would be told back, and
 * two idle tabs would answer each other's for as long as both were open (#3068, formal/opfs/TabNews.tla). */
export const ownOnly = (abs: string) => /\/history\/(lock(\/|$)|written$)|\.moga-tmp$/.test(abs);
/** Hears another tab's files. */
export function hear(f: (said: Required<Told>) => void) {
  if (channel)
    channel.onmessage = (e: MessageEvent<Told & { tab: string }>) =>
      e.data?.tab !== ID && Array.isArray(e.data?.paths) && f({ paths: e.data.paths, times: e.data.times ?? {} });
}
