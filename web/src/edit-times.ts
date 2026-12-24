// When this tab and the other tabs changed what they have not all read yet, so that two edits of one value end as the
// newer one (#2046, docs/decisions/web.md#files; checked in formal/opfs/TabEdits.tla). A write browser storage refused
// lands long after it was made, and another tab may have changed the same value since: by the order they land, the
// older edit would win. The older one stays in the project's history, where each tab's commits are kept.
import { diff, independentCurves, parseFile, touches, type Change } from '../../core/sync-patch.ts';

/** When a file's changes were made: `at` the last of them, `parts` those whose time is their own, by place. */
export type Times = { at: number; parts?: [path: string[], at: number][] };

/** Writes closer together than this are one edit: the mirror stores each of them within about a second. */
const ONE = 1000;
type Draft = { file: string; from: string | undefined; text: string; since: number; at: number; parts: Map<string, number> };

/** The name a file is compared under: a JSON file's own, which says how its lists merge; one name for any TSX. */
export const keyOf = (file: string) => (file.endsWith('.json') ? file : 'f');
const changes = (file: string, a: string | undefined, b: string) => {
  const [x, y] = [a === undefined ? undefined : parseFile(file, a), parseFile(file, b)];
  return typeof x === 'string' || typeof y === 'string' ? [] : diff(keyOf(file), x, y);
};

const drafts = new Map<string, Draft>();
const told = new Map<string, Times>();

const fold = (d: Draft, parts: Map<string, number>) => {
  for (const c of changes(d.file, d.from, d.text)) parts.set(JSON.stringify(c.path), d.at);
};

/** This tab changed a file: its text now, and the text the tabs last agreed on. */
export function edited(abs: string, file: string, text: string, agreed: string | undefined, now = Date.now()) {
  const d = drafts.get(abs);
  if (!d) return void drafts.set(abs, { file, from: agreed, text, since: now, at: now, parts: new Map() });
  if (now - d.since >= ONE) {
    // not stored for a while: what was changed until now keeps its own time
    fold(d, d.parts);
    d.from = d.text;
    d.since = now;
  }
  d.text = text;
  d.at = now;
}
/** When this tab's changes of a file, not in storage yet, were made. */
export function mine(abs: string): Times | undefined {
  const d = drafts.get(abs);
  if (!d) return;
  if (!d.parts.size) return { at: d.at };
  const parts = new Map(d.parts);
  fold(d, parts);
  return { at: d.at, parts: [...parts].map(([p, at]) => [JSON.parse(p) as string[], at]) };
}
/** Another tab said when the changes it stored were made. */
export function heard(abs: string, times: Times) {
  told.set(abs, { ...times, at: Math.max(times.at, told.get(abs)?.at ?? 0) });
}
export const theirs = (abs: string) => told.get(abs);

/** The tabs agree on a file's text again: what this tab changed since stays its own. */
export function settled(abs: string, text: string | undefined) {
  told.delete(abs);
  if (drafts.get(abs)?.text === text || text === undefined) drafts.delete(abs);
}
/** The other tabs' changes went under this tab's: it has this text now, its own changes as old as they were. */
export function rebased(abs: string, file: string, on: string, text: string, was: Times | undefined) {
  const at = was?.at ?? Date.now();
  drafts.set(abs, { file, from: on, text, since: at, at, parts: new Map((was?.parts ?? []).map(([p, t]) => [JSON.stringify(p), t])) });
}

const covers = (a: string[], b: string[]) => a.length <= b.length && a.every((s, i) => s === b[i]);
const when = (t: Times, c: Change) => {
  const own = (t.parts ?? []).filter(([p]) => covers(p, c.path) || covers(c.path, p)).map(([, at]) => at);
  return own.length ? Math.max(...own) : t.at;
};
/** This tab's changes without those another tab changed later. Edits that merge (tags, replies, the two halves of a
 * curve) all stay. */
export function newer(own: Change[], others: Change[], times: { mine: Times; theirs: Times }): Change[] {
  return own.filter(
    (c) => 'merge' in c || 'onto' in c || others.every((o) => !touches(c, o) || independentCurves(c, o) || when(times.mine, c) >= when(times.theirs, o)),
  );
}
