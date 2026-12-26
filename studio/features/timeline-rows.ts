// The timeline panel's rows (timeline-panel.tsx): the open composition's tracks, or its layers, top first, each with its
// clips on the composition's clock (timeline_rows), read with every store refresh and TSX write. `version` is the project's
// head as they were read: a trim dragged on them is written against it (held-timing.ts), so a change made meanwhile by
// an agent or another device is refused rather than written over.
import { batch, untracked } from 'nsh';
import type { RpcInput, RpcName } from '../../core/operation-rpc.ts';
import { rpc, stillInProject } from '../api';
import type { ElementParams } from '../../core/params.ts';
import type { RowClip, TimelineRow, TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { here, perScope, scoped } from '../scope';
import { keyOf } from './key-pick';
import { keyPicked } from './key-picked';
import { laneCurves } from './lane-curves';
import { latestRead } from './latest-read';

export const rows = scoped<TimelineRows | null>(null);
export const rowsOf = scoped('');
/** An element's clip on the timeline: its kind, its name and when it shows on the composition's clock. */
export const clipOf = (element: string): RowClip | undefined => {
  for (const r of rows()?.rows ?? []) for (const c of r.clips) if (pickedClip(element, r.id, c.element)) return c;
  return undefined;
};

/** How a layer is open: every value it can animate (its chevron), or those with keyframes (its keyframe chip). */
export type Opened = 'all' | 'keyed';
/** The rows open on the panel, by row id: a layer's (its element's id), or a track's, which opens its picked clip. */
export const opened = scoped<Record<string, Opened>>({});
/** The values of the open layers and picked clips, by element id, as element_params last read them (timeline-keys.tsx). */
export const keyParams = scoped<Record<string, ElementParams>>({});

/** The source a clip plays and can be slipped along, however its composition is written: a row names a JSON element by
 * its type (`video`) and a TSX one by its tag (`Video`). Null for one that plays none; a composition nested in TSX is
 * named by its own tag and has no offset to slip. */
export function clipPlays(c: RowClip): 'video' | 'audio' | 'composition' | null {
  const type = c.type.toLowerCase();
  return type === 'video' || type === 'audio' || type === 'composition' ? type : null;
}

/** What is picked, as the panel reads it for a track's picked clip (store.ts Selection). */
export type Picked = { layer?: string; layers?: string[]; picks?: { layer: string }[] } | null | undefined;

/** Whether the element picked is this clip on this row: the preview names a clip on a track by its own id (`title`, as
 * the stage draws it), the timeline by its track's path (`v4/title`). */
export const pickedClip = (picked: string | undefined, row: string, element: string) =>
  picked === element || (!!picked && !picked.includes('/') && element === `${row}/${picked}`);

/** The clip picked on a track's row (the first of the picked elements it holds), whose keyframe rows the track opens:
 * keyframes belong to the clip, not the track, which holds any element one after another (docs/decisions/timeline.md
 * §7.4). None on a layer's row. */
export function pickedOn(r: TimelineRow, s: Picked): RowClip | undefined {
  if (r.layer) return undefined;
  const ids = [s?.layer, ...(s?.layers ?? []), ...(s?.picks ?? []).map((p) => p.layer)];
  return r.clips.find((c) => ids.some((id) => pickedClip(id, r.id, c.element)));
}

/** The element a row's keyframe rows are of: a layer's own, a track's picked clip's (none when nothing on it is). */
export const keyedOf = (r: TimelineRow, s: Picked): string | undefined => (r.layer ? r.id : pickedOn(r, s)?.element);

/** The elements a row's keyframe rows are of: a layer's own; a track's picked clip and the nodes written inside it. */
export function keyedElements(r: TimelineRow, s: Picked): string[] {
  if (r.layer) return [r.id];
  const c = pickedOn(r, s);
  return c ? [c.element, ...(c.nodes ?? []).map((n) => n.id)] : [];
}

/** The elements whose values are on the panel: those the open rows show keyframe rows of, with `s` picked, and those
 * still there with a curve under the lanes, whatever is picked. */
function shownElements(s: Picked, all = rows()?.rows ?? []): string[] {
  const open = Object.keys(opened()).flatMap((id) => {
    const r = all.find((x) => x.id === id);
    return r ? keyedElements(r, s) : [];
  });
  const there = new Set(all.flatMap((r) => [r.id, ...r.clips.flatMap((c) => [c.element, ...(c.nodes ?? []).map((n) => n.id)])]));
  const curves = laneCurves().map((c) => c.element);
  return [...new Set([...open, ...curves.filter((id) => there.has(id))])];
}

// Store refreshes and in-place TSX writes can overlap. Both read the same panel and supersede its earlier requests.
/** What else changes in the batch that shows new rows, given the rows shown before them (timeline-follow.ts). */
const followers: ((before: TimelineRows | null, after: TimelineRows | null) => void)[] = [];
export const onRows = (f: (before: TimelineRows | null, after: TimelineRows | null) => void) => void followers.push(f);

/** A move on its way: `ready` once the rows shown have it (`shown`) or it is over, whichever is first. */
type Moving = { ids: readonly string[]; values: boolean; over: Promise<void>; shown: () => boolean; ready: Promise<void>; seen: () => void };
const reads = perScope(() => ({
  order: latestRead(),
  picked: null as Picked,
  moved: new Set<Moving>(),
  /** The last write of each value, by `composition/element:name`, that the next one goes after (inTurn). */
  turns: new Map<string, Promise<unknown>>(),
  /** Since when rows have waited for the values with them. */
  waiting: undefined as number | undefined,
}));
/** How long rows wait for the values with them, however many reads that takes: then they are shown without, and without
 * those the move may have changed (show). */
const VALUES_MS = 2000;

/** An edit drawn over the rows from where they had it was written: `land` stops drawing it in the same batch as the first
 * rows that have the write. Sooner the old place flashes, later it is drawn moved twice. `values`: the edit is in the
 * keyframes' values, which those rows then wait for; a moved clip's go with it (carried). */
export const landWithRows = (land: () => void, w = here(), values = true) => reads(w).order.afterWrite(land, values);

/** This window moves the clips `ids`: until what this answers is called (the move landed, or was refused), rows that have
 * one elsewhere have it moved, not trimmed (carried). `values`: the move changes other clips too, moving, trimming or
 * cutting them, which their rows do not tell apart, so rows wait for the values meanwhile. `shown`: the rows shown have
 * it, before its write may be answered; once they had it, later rows have it too. */
export function movesClips(ids: readonly string[], values: boolean, w = here(), shown = () => false): () => void {
  const { moved } = reads(w);
  let end = () => {};
  let seen = () => {};
  const over = new Promise<void>((done) => (end = done));
  const ready = new Promise<void>((done) => (seen = done));
  // once rows had it, it stays shown: rows read later that put the clip back have it too, with an edit after it
  let had = false;
  const move: Moving = { ids, values, over, shown: () => had || (had = shown()), ready, seen };
  moved.add(move);
  return () => {
    moved.delete(move);
    seen();
    end();
  };
}

/** The moves on their way that change other clips and that the rows shown do not have yet: their values may be one of
 * those clips' from before it (#2434). Rows that have it waited for the values (landWithRows), so those shown are as it
 * left them. */
const unshown = (w: ReturnType<typeof here>) => [...reads(w).moved].filter((m) => m.values && !w.run(() => untracked(m.shown)));
/** Whether values shown now may be from before a move that changes other clips (unshown). */
export const valuesMoving = (w = here()) => unshown(w).length > 0;

/** A write of the value `key` (`composition/element:name`): what it is worked out from (`wait`), then `send`, which
 * sends it at once. It is sent after the last one of that value here was: one that waited for a move never goes after one
 * set since, which would leave the older value in the file (#2434). With none waiting and nothing to wait for, it is sent
 * in the same turn as it is set. */
export function inTurn<V, T>(key: string, wait: () => V | Promise<V>, send: (v: V) => Promise<T>, w = here()): Promise<T> {
  const { turns } = reads(w);
  let sent = () => {};
  const out = new Promise<void>((done) => (sent = done));
  const go = (v: V) => {
    const answer = send(v);
    sent();
    return answer;
  };
  const run = () => {
    const v = wait();
    return v instanceof Promise ? v.then(go) : go(v);
  };
  const last = turns.get(key);
  const next = last ? last.then(run) : run();
  // sent, or given up before it was
  const tail = Promise.race([
    out,
    next.then(
      () => {},
      () => {},
    ),
  ]);
  turns.set(key, tail);
  void tail.then(() => turns.get(key) === tail && turns.delete(key));
  return next;
}

/** An element's values as they are now, for a write at a time worked out from them: those shown, else read once no move
 * that changes other clips is on its way, which could still change them. None once the window left the project: another's
 * element may have the same name. */
export async function valuesNow(composition: string, element: string, w = here()): Promise<ElementParams | undefined> {
  const inProject = stillInProject(w);
  // a move let go meanwhile may change it again: waited for too
  for (let on = unshown(w); on.length; on = unshown(w)) await Promise.all(on.map((m) => m.ready));
  if (!inProject()) return undefined;
  const p = w.run(() => untracked(keyParams))[element] ?? ((await rpc('element_params', { composition, element }, w)) as ElementParams);
  return inProject() ? p : undefined;
}

/** The keyframes of the clips that `next` has moved from where the rows shown have them, moved as far until their values
 * are read: times are from the clip's start. By how far, not to where: a group with no time of its own starts at 0, its
 * row where its first child does. A clip moved here (`ids`), and what it holds, is known to be moved: with no duration
 * written its end stays at the film's. Another's is taken as moved when its end went as far, else as trimmed, which
 * leaves the keyframes where they are on the clock. `own`: the elements known to have only moved. */
function carried(next: TimelineRows | null, ids: ReadonlySet<string>) {
  const now = rows();
  const out: Record<string, ElementParams> = {};
  const own = new Set<string>();
  if (!now || !next) return { out, own };
  const clips = (all: TimelineRows) => all.rows.flatMap((r) => r.clips);
  const was = new Map(clips(now).map((c) => [c.element, c]));
  const has = new Set(clips(next).map((c) => c.element));
  const holder = new Map(next.rows.map((r) => [r.id, r.layer?.group]));
  const mine = (id: string | undefined): boolean => !!id && (ids.has(id) || mine(holder.get(id)));
  const leaf = (id: string) => id.slice(id.lastIndexOf('/') + 1);
  // on another track a clip is named by that track (`v1/card`, then `v2/card`)
  const before = (id: string) => (was.has(id) ? id : [...ids].find((x) => x.includes('/') && !has.has(x) && leaf(x) === leaf(id)));
  const frames = (t: number) => Math.round(t * next.fps);
  const read = keyParams();
  for (const c of clips(next)) {
    const from = before(c.element);
    const old = from === undefined ? undefined : was.get(from);
    if (from === undefined || !old) continue;
    const by = c.start - old.start;
    const renamed = from !== c.element;
    const held = [c.element, ...(c.nodes ?? []).map((n) => n.id)];
    if (renamed || mine(c.element)) for (const id of held) own.add(id);
    if (!renamed && (!frames(by) || (!mine(c.element) && frames(c.end - old.end) !== frames(by)))) continue;
    for (const id of held) {
      const p = read[from + id.slice(c.element.length)];
      // values read ahead of these rows have the move already
      if (p && (renamed || frames(p.start) !== frames(c.start))) out[id] = { ...p, element: id, start: p.start + by };
    }
  }
  return { out, own };
}

/** A pick just made (feedback.ts): a clip picked on a track open on the panel shows its own keyframe rows there, so its
 * values are read if they are not yet. */
export function loadPicked(s: Picked, w = here()) {
  reads(w).picked = s;
  const name = w.run(() => untracked(rowsOf));
  const missing = w.run(() => untracked(() => shownElements(s).filter((e) => !keyParams()[e])));
  if (name && missing.length) void loadKeys(name, missing, w);
}

/** Reads composition `name`'s rows (none: no rows), and the values of its open layers and picked clips (`picked`) with
 * them; `current` says whether the read is still the window's latest. */
export function loadRows(name: string, current: () => boolean, w = here(), picked: Picked = reads(w).picked): Promise<void> {
  const own = reads(w);
  own.picked = picked;
  return own.order.read((newest) => readRows(name, current, newest, w));
}

async function readRows(name: string, current: () => boolean, newest: () => boolean, w: ReturnType<typeof here>) {
  const own = reads(w);
  const inProject = stillInProject(w);
  // A tab switch must not pair the new composition with the previous one's layers or snap points.
  if (w.run(() => untracked(rowsOf)) !== name) {
    own.waiting = undefined;
    w.run(() =>
      batch(() => {
        rowsOf.set('');
        rows.set(null);
        keyParams.set({});
      }),
    );
  }
  const r = name ? await rpc('timeline_rows', { composition: name }, w).catch(() => null) : null;
  if (!inProject() || !newest()) return;
  const show = (read: Record<string, ElementParams>) =>
    w.run(() => {
      if (!current()) return false;
      batch(() => {
        const moved = [...own.moved];
        const by = untracked(() => carried(r, new Set(moved.flatMap((m) => m.ids))));
        const all = { ...untracked(keyParams), ...by.out, ...read };
        // Other clips' keyframes may be at other times now: those not read go until they are, their picks with them, so
        // nothing is written at a time worked out from where they were.
        const gone = moved.some((m) => m.values) ? Object.keys(all).filter((id) => !by.own.has(id) && !Object.hasOwn(read, id)) : [];
        for (const id of gone) delete all[id];
        const before = untracked(rows);
        rowsOf.set(name);
        rows.set(r);
        for (const f of followers) f(before, r);
        if (gone.length || Object.keys(by.out).length || Object.keys(read).length) keyParams.set(all);
        const picked = untracked(keyPicked);
        const kept = [...picked].filter((id) => !gone.includes(keyOf(id).element));
        if (kept.length < picked.size) keyPicked.set(new Set(kept));
        own.order.land();
        own.waiting = undefined;
        // what waited for a move these rows have goes on, before anything set after them (unshown)
        for (const m of moved) if (m.values && untracked(m.shown)) m.seen();
      });
      return true;
    });
  // an edit written in the keyframes' values lands on them too, so they are read before the rows are shown
  if (own.order.landing() || [...own.moved].some((m) => m.values)) {
    const picked = own.picked;
    const values = readKeys(
      name,
      w.run(() => untracked(() => shownElements(picked, r?.rows))),
      w,
    );
    own.waiting ??= Date.now();
    const read = await within(values, own.waiting + VALUES_MS - Date.now());
    if (!inProject() || !newest() || !show(read ?? {})) return;
    // picked or opened meanwhile, or not read
    if (read || own.picked !== picked) loadPicked(own.picked, w);
    if (!read)
      void values.then((late) => {
        if (!inProject() || !newest()) return;
        takeKeys(name, late, w);
        loadPicked(own.picked, w);
      });
    return;
  }
  if (!show({})) return;
  // A clip may have been picked while the rows were in flight.
  const ids = w.run(() => untracked(() => shownElements(own.picked)));
  if (ids.length) await loadKeys(name, ids, w);
}

/** What `p` gives, or nothing once `ms` have gone by. */
function within<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((done) => {
    const timer = setTimeout(done, Math.max(0, ms), undefined);
    void p.then((v) => {
      clearTimeout(timer);
      done(v);
    });
  });
}

const takeKeys = (name: string, read: Record<string, ElementParams>, w: ReturnType<typeof here>) =>
  w.run(() => {
    if (untracked(rowsOf) === name) keyParams.set({ ...untracked(keyParams), ...read });
  });

async function readKeys(name: string, ids: readonly string[], w: ReturnType<typeof here>): Promise<Record<string, ElementParams>> {
  const read = await Promise.all(
    ids.map((element) =>
      rpc('element_params', { composition: name, element }, w).then(
        (p) => [element, p as ElementParams] as const,
        () => null,
      ),
    ),
  );
  return Object.fromEntries(read.filter((x) => x !== null));
}

/** Reads the values of elements `ids` of composition `name` (after the rows are read, and when one is opened). */
export async function loadKeys(name: string, ids: readonly string[], w = here()) {
  const newest = reads(w).order.current();
  const inProject = stillInProject(w);
  const read = await readKeys(name, ids, w);
  if (!inProject() || !newest()) return;
  takeKeys(name, read, w);
}

export function cameraCuts() {
  const data = rows();
  if (!data) return [];
  return [...new Set(data.rows.flatMap((r) => r.tsx?.filming?.flat() ?? []).filter((f) => f < Math.round(data.duration * data.fps)))]
    .sort((a, b) => a - b)
    .map((f) => f / data.fps);
}

/** A menu supplies the operation and its own arguments. The row adds the composition and its current version. */
export type RowEdit<N extends RpcName> = { [K in N]: [op: K, input: Omit<RpcInput<K>, 'composition' | 'base'>, window?: ReturnType<typeof here>] }[N];
