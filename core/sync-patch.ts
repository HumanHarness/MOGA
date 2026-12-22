// Live sync's changes (docs/decisions/sync.md): what a copy changed in a project's files, said per property, so two
// copies that change different properties, or different elements, never undo each other. A file is a JSON value
// (`.json`) or its text. An array whose items are all objects with their own `id` (a composition's scenes and layers)
// is addressed by id, not position: `#<id>` names the item, and its order is a change of its own. An array whose items
// are all objects with a `prop` and no `id` (an element's keyframes, `anim`: segments) is addressed per prop: `@<prop>`
// names that prop's items, in their order, so two copies keying different values of one element keep both
// (sync.md#keyframes). Any other array is one value. Pure: the room (hub/room.ts) and every copy (ops/live-sync.ts)
// apply the same changes the same way.

import { curveSpan, mergeCurve, separate } from './keyframe-merge.ts';
import { inPackage } from './source-package-file.ts';
import { jsonText } from './json-tables.ts';
import { branchHash } from './branch-file.ts';
import { freeId, isTree, isTsxPath, printTree, type TsxTree } from './tsx-tree.ts';
import type { Ask, AskState, Device, Landed, Lease, LeaseWhy } from './sync-ask.ts';
export type { Ask, AskState, Device, Landed, Lease, LeaseWhy } from './sync-ask.ts';

/** A step into a value: an object's key, `#<id>` for the item with that id in an id-keyed array, or `@<prop>` for the
 * items with that prop in a prop-keyed one. */
export type Seg = string;

/** born (on a change inside an item of an id-keyed array, or removing one): the revision that item was made at, as the
 * change's copy had it. An item removed and made again under its id since is another item: the change, made to the
 * one before, is dropped instead of reaching the new one (formal/tsx/Tsx.tla, Born). */
export type Change =
  /** Sets the value at path (an empty path is the whole file, which makes it). add: the item is new to an id-keyed
   * array of a TSX tree; when another item already has its id (another copy added one meanwhile), it goes in beside it
   * under a free id (`<id>-2`…) instead of over it (docs/decisions/tsx-format.md#recommend). */
  | { file: string; path: Seg[]; value: unknown; add?: true; born?: number; merge?: Merge; curve?: unknown }
  /** Removes the value at path (an empty path removes the file); empty: only when it is an array with nothing left in
   * it (a prop-keyed array whose last prop's items this change removed, and no other copy added any meanwhile). */
  | { file: string; path: Seg[]; del: true; empty?: true; born?: number; merge?: Merge }
  /** Puts the items of the id-keyed array at path in this order (`@<prop>` names a prop-keyed array's items of that
   * prop); items not named keep their order after them. */
  | { file: string; path: Seg[]; order: string[] };

/** The project's files: each path (relative to the project) with its value. */
export type Files = Record<string, unknown>;

/** Where a change came from: the device that sent it, and the commits on it the change carries (who made each, with
 * which operation and words), so another device's history says who made it and where. */
export type Origin = {
  device: Device;
  commits: { op: string; message: string; author: { kind: 'agent' | 'person'; [k: string]: unknown } }[];
};

/** Capabilities are repeated on writes and resync so an old socket cannot drop a file it never read.
 * Copies that understand the first 1.0 project files still predate standalone fonts and style sources. */
export type ProjectSupport = { projectFiles?: boolean; projectSources?: boolean };

/** What a copy says to its room (hub/room.ts has the whole conversation). */
export type ToRoom =
  /** copy: this copy's id for as long as it runs; seq: the last number it gave a change (sync.md#reconnect); keys: it
   * reads changes to a prop-keyed array (`@<prop>`, sync.md#keyframes) */
  | (ProjectSupport & {
      t: 'hello';
      keepUncertain?: true; // Keeps an uncertain first upload before accepting a snapshot.
      token?: string;
      /** a public link's token (hub/shares.ts): follow the project read-only, as anyone holding the link may */
      share?: string;
      rev?: number;
      device?: Device;
      /** this device's fingerprint (ops/device.ts): with the sign-in and the address, how the room counts devices */
      fp?: string;
      copy?: string;
      seq?: number;
      keys?: boolean;
      /** it reads items' birth stamps (BORN) and keeps them in its own changes */
      born?: boolean;
      /** A new process id ends the previous process's lease (sync.md#chats). */
      proc?: string;
    })
  /** over: values this change sets over newer ones another copy set while this one was away (sync.md#offline); seed:
   * this copy's first upload into a room it found empty, taken only while the room still is (sync.md#layers) */
  | (ProjectSupport & {
      t: 'change';
      recover?: string[];
      seq: number;
      changes: Change[];
      /** Fields a reversal can restore only while untouched since this room revision. */
      undo?: { rev: number; indexes: number[] };
      /** The base of TSX edits. A verified rename or move names the destination parent by its birth stamp. */
      tsx?: { rev: number; into?: number };
      from?: Origin;
      over?: Over[];
      /** kept versions (Kept ids) this change puts back: the room lets them go (sync.md#offline) */
      settle?: string[];
      seed?: true;
      /** made while this copy ran an ask under this lease: the room applies it only while the lease is current, else
       * answers `fenced` (sync.md#chats) */
      lease?: Lease;
    })
  | (ProjectSupport & { t: 'resync' })
  | { t: 'progress'; file: string; done: number; total: number; name?: string }
  | { t: 'ask'; ask: Ask }
  | { t: 'turn'; chat: string; messages: unknown[] }
  /** epoch: the home ran it under that lease; none: the asker takes it back (untaken) or cancels it */
  | { t: 'done'; id: string; epoch?: number }
  | { t: 'stop'; chat: string }
  /** the home device takes an ask before it runs it: answered `taken` (its lease) or `lease` (refused) */
  | { t: 'take'; id: string }
  /** the home asks, before a tool runs, that its lease holds and the asker may still edit: `checked` or `lease` */
  | { t: 'check'; id: string; epoch: number }
  /** a person looked at an ask whose outcome is unknown and asks for it to run again */
  | { t: 'confirm'; id: string }
  /** a person gives up waiting on a silent home that took an ask: its outcome is unknown (or waiting again, nothing
   * having happened under it) */
  | { t: 'giveup'; id: string }
  /** who is on the project on this device now (presence, studio.md#presence): passed on, never kept; device: its name;
   * fresh: this copy just joined, so the others tell theirs back */
  | { t: 'presence'; list: RoomPresence[]; device?: string; fresh?: true };
/** One participant as a device tells the others (ops/presence.ts Participant, without its clocks). */
export type RoomPresence = {
  id: string;
  kind: 'person' | 'agent';
  name: string;
  client?: string;
  chat?: string;
  state: 'here' | 'looking' | 'editing' | 'away';
  where?: { composition?: string; elements?: string[]; t?: number };
};
/** How many participants one device tells of, at most. */
const PRESENCE_MAX = 50;
const str = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;
/** A presence list as a device sent it, checked and cut to what a room passes on; null when it is not one. */
export function presenceList(v: unknown): RoomPresence[] | null {
  if (!Array.isArray(v) || v.length > PRESENCE_MAX) return null;
  const out: RoomPresence[] = [];
  for (const x of v as Record<string, unknown>[]) {
    if (!x || !str(x.id, 120) || !str(x.name, 80) || (x.kind !== 'person' && x.kind !== 'agent')) return null;
    if (!['here', 'looking', 'editing', 'away'].includes(x.state as string)) return null;
    const w = (x.where ?? {}) as Record<string, unknown>;
    const elements = Array.isArray(w.elements) ? w.elements.filter((e) => str(e, 200)).slice(0, 200) : undefined;
    const where = {
      ...(str(w.composition, 200) ? { composition: w.composition as string } : {}),
      ...(elements?.length ? { elements: elements as string[] } : {}),
      ...(typeof w.t === 'number' && Number.isFinite(w.t) && w.t >= 0 ? { t: w.t } : {}),
    };
    out.push({
      id: x.id as string,
      kind: x.kind,
      name: x.name as string,
      ...(str(x.client, 80) ? { client: x.client as string } : {}),
      ...(str(x.chat, 120) ? { chat: x.chat as string } : {}),
      state: x.state as RoomPresence['state'],
      ...(Object.keys(where).length ? { where } : {}),
    });
  }
  return out;
}
/** A value a change set over a newer one another copy set while it was away; device: whose value it was; base: for a
 * curve, the one both sides edited (kept by the room with the replaced value; never passed on). */
export type Over = { file: string; path: Seg[]; device?: Device; base?: unknown };
/** A value the room replaced whole with a change made without it (sync.md#offline), kept so it can be put back from any
 * device. value: what was there (absent: nothing); base: for a curve, the one the replacing change was made on (putting
 * it back brings only the stretches that clash); by: whose value it was; replacedBy: whose change replaced it; at: ms. */
export type Kept = { id: string; file: string; path: Seg[]; value?: unknown; base?: unknown; rev: number; at: number; by?: Device; replacedBy?: Device };

/** One change a room applied, as it tells every copy; dropped: how many of the sender's changes could not apply (removed
 * meanwhile, or a reversal another copy wrote over since); skipped: those reversals' indexes in it (an old room: none) */
export type Applied = {
  t: 'applied';
  moved?: true;
  rev: number;
  by: string;
  seq: number;
  changes: Change[];
  from?: Origin;
  dropped?: number;
  skipped?: number[];
  over?: Over[];
  /** the values this change replaced, now kept by the room; settled: kept versions it put back, let go */
  kept?: Kept[];
  settled?: string[];
};
/** What a room says to a copy. last: the last number of this copy's changes the room applied (a copy that said hello
 * with its id, sync.md#reconnect); fence: the highest it ignores, when past the copy's own (numbered after it); keys: the
 * room takes changes to a prop-keyed array (`@<prop>`, sync.md#keyframes). ignored: change `seq` was not applied. */
export type FromRoom =
  | {
      t: 'state';
      /** The room has carried project dependencies, including files subsequently deleted. */
      dependencies?: true;
      /** Source folders already carried by the room, even if every file has since been deleted. */
      sources?: string[];
      you: string;
      rev: number;
      files: Files;
      last?: number;
      /** Reversal fields skipped in last, by their indexes in that send, when its answer is no longer in the log. */
      skipped?: number[];
      keys?: true;
      /** the copy's first upload refused: the room had a project by then, and this is it */
      refused?: true;
      /** the room let go of this copy's id (unheard of for 30 days) and its log no longer says whether its last change landed */
      forgot?: true;
      /** every value the room keeps to put back (sync.md#offline): a room from before says none */
      kept?: Kept[];
      fence?: number;
    }
  | {
      t: 'catchup';
      you: string;
      rev: number;
      applied: Applied[];
      last?: number;
      fence?: number;
      keys?: true;
      kept?: Kept[];
    }
  | Applied
  | { t: 'progress'; by: string; file: string; done: number; total: number; name?: string }
  /** state: where the ask is (a room from before says none: it has no leases); taken: the copy holding its lease;
   * acted: something was done under a lease (a change landed, a tool was checked); commits: the changes that landed */
  | {
      t: 'ask';
      ask: Ask;
      online: boolean;
      state?: AskState;
      taken?: { copy: string; epoch: number };
      acted?: true;
      commits?: Landed[];
      confirmed?: number;
    }
  | { t: 'turn'; by: string; chat: string; messages: unknown[] }
  /** why: it was cancelled (access ended, or a person cancelled it while it was taken) */
  | { t: 'done'; id: string; why?: LeaseWhy }
  | { t: 'stop'; chat: string }
  | { t: 'taken'; id: string; epoch: number; by: string }
  | { t: 'checked'; id: string; epoch: number }
  /** a take or check refused, or a lease this copy held ended */
  | { t: 'lease'; id: string; why: LeaseWhy }
  /** this copy's change (seq) carried a lease that is not current: the room applied none of it */
  | { t: 'fenced'; seq: number; id: string; why: LeaseWhy }
  | { t: 'ignored'; seq: number; fence: number }
  /** who is on the project on another copy's device (an empty list: that copy left) */
  | { t: 'presence'; by: string; device?: string; list: RoomPresence[]; fresh?: true }
  // deleted: the room's cloud project was deleted (hub/project-life.ts); the copy keeps its folder as a project of its own.
  // retry: the room failed while applying this copy's change and applied none of it; the copy says hello again (its
  // answer says so) and sends what is still changed here. access, upgrade: ops/sync-kinds.ts ACCESS_ENDED, UPGRADE
  | { t: 'error'; error: string; code?: 'devices' | 'read' | 'deleted' | 'retry' | 'access' | 'upgrade' | 'busy' }
  /** this copy only views now (limit: the plan's devices, all editing; moved: the same sign-in took it over from
   * another network, hub/room-seat.ts takenOver), or edits again (null) */
  | { t: 'read'; limit: number | null; moved?: true };

/** What a room says to a device one past its plan's limit (hub/room.ts), and how a copy knows it was that (ops/live-sync.ts
 * keeps the project read-only then, and asks again). */
export const devicesFull = (limit: number) =>
  `this project is open on ${limit} device${limit === 1 ? '' : 's'} at once, as many as its plan allows: close it on one (this one joins again by itself), or upgrade (Plus edits on 3)`;
export const isDevicesFull = (error: string | undefined) => !!error && /^this project is open on \d+ devices? at once/.test(error);
/** What a device past its plan's limit may still do (hub/room.ts lets it join as a reader): view the project as it
 * changes, and write nothing to it, notes included. */
export const readOnly = (limit: number, moved?: boolean) =>
  moved
    ? READ_ONLY_MOVED
    : limit === 0
      ? READ_ONLY_ORG
      : `this project is open on ${limit} device${limit === 1 ? '' : 's'} at once, as many as its plan allows, so this one only views it and changes nothing, notes included: it edits by itself once another device closes the project, or upgrade (Plus edits on 3)`;
/** What a copy hears when the same sign-in, on the same machine, joined from another network (the device moved off
 * its Wi-Fi, or a VPN turned on: hub/room-seat.ts takenOver): the newest edits, this one only views, whatever the plan. */
export const READ_ONLY_MOVED =
  'this project is being edited from another network signed in as you (this device changed networks, or its sign-in is open elsewhere), so this one only views it and changes nothing, notes included: it edits by itself once that one closes the project';
/** What every device of an organization that may not be written to (unpaid or suspended: hub/org-life.ts, its devices
 * limit 0) hears: it only views the project until the plan is paid again. */
export const READ_ONLY_ORG =
  "this project's organization may not edit now (its plan is unpaid or suspended), so this device only views it and changes nothing, notes included: it edits by itself once the plan is paid again";

/** What a room says when its cloud project was deleted (hub/project-life.ts), with code 'deleted', and how a copy knows
 * it was that (ops/live-sync.ts keeps the folder as a project of this computer alone). */
export const PROJECT_DELETED = 'this cloud project was deleted';
export const isProjectDeleted = (error: string | undefined) => error === PROJECT_DELETED;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A file of bytes (a video, a picture) as the room keeps it: where its content is, never the content (sync.md#media).
 * Its chunks are the cloud save's (hub/projects.ts), so a copy fetches them from the Hub; replaced whole, never patched. */
export type Bytes = { $bytes: { size: number; sha256: string; chunks: string[] } };
export const isBytes = (v: unknown): v is Bytes =>
  isObj(v) && isObj(v.$bytes) && typeof v.$bytes.sha256 === 'string' && typeof v.$bytes.size === 'number' && Array.isArray(v.$bytes.chunks);
/** Whether a file's replaced values are kept and put back (sync.md#offline): JSON and TSX trees only. A file read as
 * bytes (media) or as text keeps the media path's own rules (sync.md#media), and JSON written back over it breaks it. */
export const keepable = (file: unknown) => !!file && typeof file === 'object' && !isBytes(file);
/** Every chunk the files' bytes point at. */
export function chunksOf(files: Files): Set<string> {
  const out = new Set<string>();
  for (const v of Object.values(files)) if (isBytes(v)) for (const c of v.$bytes.chunks) out.add(c);
  return out;
}

const isEmpty = (v: unknown): v is unknown[] => Array.isArray(v) && !v.length;

/** Whether every item is an object with an `id` of its own (none twice): then it is addressed by id. */
function idArray(v: unknown): v is Record<string, unknown>[] {
  if (!Array.isArray(v) || !v.length) return false;
  const seen = new Set<string>();
  for (const x of v) {
    if (!isObj(x) || typeof x.id !== 'string' || seen.has(x.id)) return false;
    seen.add(x.id);
  }
  return true;
}

/** Whether every item is an object with a `prop` of its own and no `id` (an element's keyframe segments): then each
 * prop's items are addressed together, `@<prop>`. */
function propArray(v: unknown): v is Record<string, unknown>[] {
  return Array.isArray(v) && !!v.length && v.every((x) => isObj(x) && typeof x.prop === 'string' && !('id' in x));
}
/** A prop-keyed array's props, in the order each first comes. */
const propsOf = (v: Record<string, unknown>[]) => [...new Set(v.map((x) => x.prop as string))];
const itemsOf = (v: Record<string, unknown>[], prop: string) => v.filter((x) => x.prop === prop);
/** Whether a change names a prop-keyed array's items (`@<prop>`, or `empty`), which a copy from before cannot apply. */
export const byProp = (c: Change) =>
  c.path.some((s) => s.startsWith('@')) || ('del' in c && !!c.empty) || ('order' in c && c.order.some((s) => s.startsWith('@')));

/** The key under which the room keeps, in each item of an id-keyed array, the revision it was made at (stamp). It is
 * sync's own: never written to a file on disk (formatFile), never a change (diff), never a difference (same). */
export const BORN = '$born';

/** Changes as the room keeps them at revision rev: every item of an id-keyed array they make (or bring whole, with the
 * value they are in) stamped with when it was born, where it has no stamp yet. */
export function stamp(changes: Change[], rev: number): Change[] {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const items = v.map(walk);
      return idArray(items) ? items.map((x) => (typeof x[BORN] === 'number' ? x : { ...x, [BORN]: rev })) : items;
    }
    if (!isObj(v) || isBytes(v)) return v;
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return changes.map((c) => {
    if (!('value' in c)) return c;
    const value = walk(c.value);
    // an item made by id (its path ends at it): stamped itself
    return { ...c, value: c.path.at(-1)?.startsWith('#') && isObj(value) && typeof value[BORN] !== 'number' ? { ...value, [BORN]: rev } : value };
  });
}

/** A message as a copy reads it: with birth stamps when its hello said it reads them (BORN), else without. */
export const unbornFor = <T>(v: T, born: boolean | undefined): T => (born ? v : unborn(v));

/** A value without the room's birth stamps (for a copy from before, which would write them to its files). */
export function unborn<T>(v: T): T {
  if (Array.isArray(v)) return v.map(unborn) as T;
  if (!isObj(v) || isBytes(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([k]) => k !== BORN)
      .map(([k, x]) => [k, unborn(x)]),
  ) as T;
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]));
  }
  const ka = Object.keys(a as object).filter((k) => k !== BORN);
  const kb = Object.keys(b as object).filter((k) => k !== BORN);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b as object, k) && same((a as any)[k], (b as any)[k]));
}

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

const localeFile = /^locales\/[^/]+\.json$/;
const noteFile = /^library\/examples\/[^/]+\.json$/;
const stringMap = (v: unknown): v is Record<string, string> => isObj(v) && Object.values(v).every((x) => typeof x === 'string');
const readsFile = 'library/reads.json';
const readMarks = (v: unknown): v is Record<string, Record<string, string>> => isObj(v) && Object.values(v).every(stringMap);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Keep ordinary value/delete patches on the wire. The additional intent is used only while applying the edit to a
 * possibly newer base. The room records and publishes the resolved value, which older readers can apply too. */
type Merge = 'translations' | 'reads' | { replies: number } | { tags: string[] };

function collectionEdit(file: string, path: Seg[], a: unknown, b: unknown): Change | undefined {
  if (!path.length && a === undefined && localeFile.test(file) && stringMap(b)) return { file, path, value: clone(b), merge: 'translations' };
  if (file === readsFile && a === undefined && (path.length === 0 ? readMarks(b) : path.length === 1 && stringMap(b)))
    return { file, path, value: clone(b), merge: 'reads' };
  if (path.length !== 1 || !noteFile.test(file)) return;
  if (path[0] === 'tags' && (a === undefined || strings(a)) && (b === undefined || strings(b))) {
    const merge = { tags: a?.slice() ?? [] };
    return b === undefined ? { file, path, del: true, merge } : { file, path, value: b.slice(), merge };
  }
  // Existing id-keyed threads (including []) already diff by id. withIds upgrades earlier entries on first reply.
  if (path[0] === 'thread' && idArray(b) && (a === undefined || (Array.isArray(a) && a.length && !idArray(a) && a.length < b.length)))
    return { file, path, value: clone(b), merge: { replies: a?.length ?? 0 } };
}

// A room predating time ranges ignores this hint and applies the same complete value.
// Do not overload merge: earlier rooms reject unrecognised collection edits.
function setValue(file: string, path: Seg[], a: unknown, b: unknown): Change {
  const value = clone(b);
  return curveSpan(file, path, a, b) ? { file, path, value, curve: clone(a) } : { file, path, value };
}

/** One path holds the other (or they are the same value): a change to either changes what the other said. */
const within = (a: Seg[], b: Seg[]) => a.length <= b.length && a.every((s, i) => s === b[i]);
export const touches = (a: Change, b: Change) => a.file === b.file && (within(a.path, b.path) || within(b.path, a.path));

export function mergedCurve(c: Change, current: unknown) {
  if ('curve' in c && 'value' in c) return mergeCurve(c.file, c.path, c.curve, c.value, current);
}

export function independentCurves(a: Change, b: Change) {
  return 'curve' in a && 'curve' in b && a.file === b.file && same(a.path, b.path) && separate(a.file, a.path, a.curve, a.value, b.curve, b.value);
}

/** Resolve one collection edit to one replayable patch. Accept merge hints only for their own paths and shapes. */
function resolveCollection(files: Files, c: Change): Change | undefined {
  if ('curve' in c) {
    if (!('value' in c) || 'del' in c || 'order' in c || 'merge' in c || c.add) return;
    const { curve, ...plain } = c;
    if (!curveSpan(c.file, c.path, curve, c.value)) return;
    const current = valueAt(files[c.file], c.path);
    if (same(current, curve)) return plain;
    return { ...plain, value: mergedCurve(c, current) ?? plain.value };
  }
  if (!('merge' in c)) return c;
  if ('order' in c || 'value' in c === 'del' in c) return;
  const { file, path, merge } = c;
  const value = 'value' in c ? c.value : undefined;
  const current = files[file];
  if (merge === 'reads') {
    if (file !== readsFile || (current !== undefined && !readMarks(current))) return;
    if (path.length === 1 && stringMap(value) && current) return { file, path, value: { ...current[path[0]], ...value } };
    if (path.length || !readMarks(value)) return;
    const readers = Object.entries(value).map(([key, marks]) => [key, { ...current?.[key], ...marks }]);
    return { file, path, value: { ...current, ...Object.fromEntries(readers) } };
  }
  if (merge === 'translations') {
    if (path.length || !localeFile.test(file) || !stringMap(value) || (current !== undefined && !stringMap(current))) return;
    return { file, path, value: { ...current, ...value } };
  }
  if (!isObj(merge) || path.length !== 1 || !noteFile.test(file) || !isObj(current)) return;
  if (path[0] === 'thread' && 'replies' in merge && idArray(value)) {
    const skip = merge.replies;
    if (!Number.isSafeInteger(skip) || skip < 0 || skip >= value.length) return;
    const prior = current.thread;
    if (!idArray(prior)) {
      if (prior === undefined || isEmpty(prior)) return skip === 0 ? { file, path, value } : undefined;
      // When old replies acquire ids, require the same prefix so no unrelated edits get replaced.
      if (
        !Array.isArray(prior) ||
        prior.length !== skip ||
        !prior.every((entry, i) => isObj(entry) && same({ ...entry, id: entry.id ?? value[i]!.id }, value[i]))
      )
        return;
      return { file, path, value };
    }
    const ids = new Set(prior.map((x) => x.id));
    return { file, path, value: [...prior, ...value.slice(skip).filter((x) => !ids.has(x.id))] };
  }
  if (
    path[0] !== 'tags' ||
    !('tags' in merge) ||
    !strings(merge.tags) ||
    (current.tags !== undefined && !strings(current.tags)) ||
    ('value' in c && !strings(value))
  )
    return;
  // Add only new tags and remove only those the sender removed. Keeping a tag locally cannot reinstate one
  // another person removed, and dropping the last local tag cannot clear a concurrent addition.
  const after = new Set(strings(value) ? value : []);
  if ('value' in c && same(current.tags ?? [], merge.tags)) return { file, path, value: [...after] };
  const before = new Set(merge.tags);
  const tags = new Set(current.tags ?? []);
  for (const tag of before) if (!after.has(tag)) tags.delete(tag);
  for (const tag of after) if (!before.has(tag)) tags.add(tag);
  return tags.size ? { file, path, value: [...tags] } : { file, path, del: true };
}

/** How changes are said: keys false says a prop-keyed array as one value, as before (to a room from before, which
 * cannot apply `@<prop>`). */
export type DiffOptions = { keys?: boolean };

/** What turns `a` into `b` in one file. `undefined` is a file that does not exist. */
export function diff(file: string, a: unknown, b: unknown, path: Seg[] = [], o: DiffOptions = {}): Change[] {
  if (same(a, b)) return [];
  const edit = collectionEdit(file, path, a, b);
  if (edit) return [edit];
  if (b === undefined) return [{ file, path, del: true }];
  if (isObj(a) && isObj(b) && !isBytes(a) && !isBytes(b)) {
    const out: Change[] = [];
    for (const k of Object.keys(a))
      if (k !== BORN && !Object.hasOwn(b, k))
        // a prop-keyed array removed (an element's last keyframe taken away): its props' items, then the array only if
        // nothing is left in it, so another copy's keyframes added meanwhile stay
        out.push(...(o.keys !== false && propArray(a[k]) ? byProps(file, a[k], [], [...path, k], true) : diff(file, a[k], undefined, [...path, k], o)));
    for (const k of Object.keys(b)) if (k !== BORN) out.push(...diff(file, a[k], b[k], [...path, k], o));
    return out;
  }
  // a prop-keyed array (an element's keyframes), or one made or emptied (an element's first keyframe, or its last
  // taken away): each prop's items set or removed, and their order when it changed. Said so only when that gives
  // exactly b (each prop's items together); else as one value
  if (o.keys !== false && path.length && (propArray(b) || (isEmpty(b) && propArray(a))) && (propArray(a) || a === undefined || isEmpty(a))) {
    const out = byProps(file, (a ?? []) as Record<string, unknown>[], b as Record<string, unknown>[], path, false);
    const files: Files = { [file]: {} };
    let holder = files[file] as Record<string, unknown>;
    for (const seg of path.slice(0, -1)) holder = holder[seg] = {};
    if (a !== undefined) holder[path.at(-1)!] = clone(a);
    const got = () => path.reduce<unknown>((v, s) => (v as Record<string, unknown>)?.[s], files[file]);
    if (applyAll(files, out).length === out.length && same(got(), b)) return out;
  }
  // an empty array beside an id-keyed one is id-keyed too: two copies adding the first item to an empty list (a new
  // scene's first layer) each add theirs, and clearing a list removes the items it had, not one added meanwhile
  if ((idArray(a) || isEmpty(a)) && (idArray(b) || isEmpty(b))) {
    const out: Change[] = [];
    const before = new Map((a as Record<string, unknown>[]).map((x) => [x.id as string, x]));
    const after = (b as Record<string, unknown>[]).map((x) => x.id as string);
    const kept = new Set(after);
    // each change to an item (or removing it) says when that item was born, as this side had it
    const born = (id: string) => {
      const n = before.get(id)?.[BORN];
      return typeof n === 'number' ? { born: n } : {};
    };
    for (const id of before.keys()) if (!kept.has(id)) out.push({ file, path: [...path, `#${id}`], del: true, ...born(id) });
    for (const x of b as Record<string, unknown>[]) {
      const id = x.id as string;
      out.push(
        ...(before.has(id)
          ? diff(file, before.get(id), x, [...path, `#${id}`], o).map((c) =>
              // said of the item a change is innermost in (apply checks that one)
              'order' in c || c.path.findLastIndex((seg) => seg.startsWith('#')) !== path.length ? c : { ...c, ...born(id) },
            )
          : [{ file, path: [...path, `#${id}`], value: unborn(clone(x)), ...(isTsxPath(file) ? { add: true as const } : {}) }]),
      );
    }
    // where the items would be once removed and added (new ones at the end): when that is not b's order, say so
    const would = [...[...before.keys()].filter((id) => kept.has(id)), ...after.filter((id) => !before.has(id))];
    if (would.some((id, i) => id !== after[i])) out.push({ file, path, order: after });
    return out;
  }
  return [o.keys === false ? { file, path, value: clone(b) } : setValue(file, path, a, b)];
}

/** A prop-keyed array's changes from a to b: each prop's items removed or set, then the props' order when it is not
 * where they would be (kept ones as they were, new ones at the end); gone: the array goes too when nothing is left. */
function byProps(file: string, a: Record<string, unknown>[], b: Record<string, unknown>[], path: Seg[], gone: boolean): Change[] {
  const out: Change[] = [];
  const before = propsOf(a);
  const after = propsOf(b);
  const kept = new Set(after);
  for (const p of before) if (!kept.has(p)) out.push({ file, path: [...path, `@${p}`], del: true });
  for (const p of after) {
    const items = itemsOf(b, p);
    const prior = itemsOf(a, p);
    if (!same(prior, items)) out.push(setValue(file, [...path, `@${p}`], prior, items));
  }
  if (gone) out.push({ file, path, del: true, empty: true });
  else {
    const would = [...before.filter((p) => kept.has(p)), ...after.filter((p) => !before.includes(p))];
    if (would.some((p, i) => p !== after[i])) out.push({ file, path, order: after.map((p) => `@${p}`) });
  }
  return out;
}

/** Every change from one set of files to another (only the paths named in `only`, when given). */
export function diffFiles(a: Files, b: Files, only?: Iterable<string>, o: DiffOptions = {}): Change[] {
  const paths = only ? new Set(only) : new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...paths].sort().flatMap((p) => diff(p, a[p], b[p], [], o));
}

/** The holder of `seg` and how to read, write and remove it there; null when the holder is missing. */
function slot(holder: unknown, seg: Seg) {
  if (seg.startsWith('@') && Array.isArray(holder)) {
    // a prop's items: set in place of the first it had (at the end when it had none), removed all
    const prop = seg.slice(1);
    const has = (x: unknown) => isObj(x) && x.prop === prop && !('id' in x);
    return {
      get: () => (holder.some(has) ? holder.filter(has) : undefined),
      set: (v: unknown) => {
        const at = holder.findIndex(has);
        const rest = holder.filter((x) => !has(x));
        const items = Array.isArray(v) ? v : [v];
        const i = at < 0 ? rest.length : holder.slice(0, at).filter((x) => !has(x)).length;
        holder.splice(0, holder.length, ...rest.slice(0, i), ...items, ...rest.slice(i));
      },
      del: () => holder.splice(0, holder.length, ...holder.filter((x) => !has(x))),
    };
  }
  if (seg.startsWith('#') && Array.isArray(holder)) {
    const id = seg.slice(1);
    const i = holder.findIndex((x) => isObj(x) && x.id === id);
    return {
      get: () => (i < 0 ? undefined : holder[i]),
      set: (v: unknown) => (i < 0 ? holder.push(v) : (holder[i] = v)),
      del: () => i >= 0 && holder.splice(i, 1),
    };
  }
  if (!isObj(holder)) return null;
  return {
    get: () => holder[seg],
    set: (v: unknown) => (holder[seg] = v),
    del: () => delete holder[seg],
  };
}

/** Applies one change to the files, in place. False when it could not apply: what it changes inside was removed (an
 * element another copy deleted), so it is dropped. Never makes a missing holder: a property set on a deleted element
 * must not bring back a piece of it. */
/** The value at a change's path in a file (undefined when it is not there). */
export function valueAt(file: unknown, path: Seg[]): unknown {
  let x = file;
  for (const seg of path) {
    const s = slot(x, seg);
    if (!s) return undefined;
    x = s.get();
  }
  return x;
}

export function apply(files: Files, c: Change): boolean {
  const resolved = resolveCollection(files, c);
  return !!resolved && applyOne(files, resolved);
}

function applyOne(files: Files, c: Change): boolean {
  // made to an item removed and made again under its id since: not to the one there now
  if ('born' in c && c.born !== undefined) {
    const k = c.path.findLastIndex((seg) => seg.startsWith('#'));
    const item = k < 0 ? undefined : valueAt(files[c.file], c.path.slice(0, k + 1));
    if (isObj(item) && typeof item[BORN] === 'number' && item[BORN] !== c.born) return false;
  }
  if (!c.path.length) {
    if ('del' in c) delete files[c.file];
    else if ('value' in c) files[c.file] = clone(c.value);
    else return false;
    return true;
  }
  let holder: unknown = files[c.file];
  if (holder === undefined) return false;
  const last = c.path.at(-1)!;
  for (const [i, seg] of c.path.slice(0, -1).entries()) {
    const s = slot(holder, seg);
    let next = s?.get();
    // a prop's items set in a prop-keyed array not there yet (an element's first keyframe): the array is made, in an
    // element that is there
    if (next === undefined && s && isObj(holder) && i === c.path.length - 2 && last.startsWith('@') && 'value' in c && propArray(c.value)) s.set((next = []));
    holder = next;
    if (holder === undefined || holder === null || typeof holder !== 'object') return false;
  }
  if ('del' in c && c.empty) {
    // removes the array only when nothing is left in it
    const s = slot(holder, last);
    const v = s?.get();
    if (Array.isArray(v) && !v.length) s!.del();
    return true;
  }
  if ('order' in c) {
    const s = slot(holder, last);
    const arr = s?.get();
    if (!Array.isArray(arr)) return false;
    const rank = new Map(c.order.map((id, i) => [id, i]));
    const key = (x: Record<string, unknown>) => (typeof x.id === 'string' ? x.id : typeof x.prop === 'string' ? `@${x.prop}` : '');
    const at = (x: unknown) => rank.get(isObj(x) ? key(x) : '') ?? Infinity;
    const sorted = arr.map((x, i) => [x, i] as const).sort((p, q) => at(p[0]) - at(q[0]) || p[1] - q[1]);
    s!.set(sorted.map(([x]) => x));
    return true;
  }
  // a set of an item by id needs an array to put it in; any other holder an object
  if (last.startsWith('#') && !Array.isArray(holder)) return false;
  // an item new on its copy whose id another item has here: beside it, under a free id
  if ('value' in c && c.add && isObj(c.value) && Array.isArray(holder)) {
    const there = slot(holder, last)?.get();
    if (there !== undefined && !same(there, c.value)) {
      // already beside it (the same change applied twice): nothing more
      const id = (c.value as Record<string, unknown>).id;
      if (holder.some((x) => isObj(x) && same({ ...x, id }, c.value))) return true;
      const taken = new Set(holder.map((x) => (isObj(x) && typeof x.id === 'string' ? x.id : '')));
      holder.push({ ...clone(c.value), id: freeId(last.slice(1), taken) });
      return true;
    }
  }
  const s = slot(holder, last);
  if (!s) return false;
  if ('del' in c) {
    s.del();
    return true;
  }
  const was = s.get();
  // an item set whole by id keeps when it was born, unless the change says
  const v = clone(c.value);
  if (last.startsWith('#') && isObj(was) && typeof was[BORN] === 'number' && isObj(v) && !(BORN in v)) v[BORN] = was[BORN];
  s.set(v);
  return true;
}

/** Apply changes in order, returning the patches to replay. A published value is authoritative even when
 * an older room echoed an unrecognized merge hint without acting on it. */
export function applyAll(files: Files, changes: Change[], options?: { published?: boolean }): Change[] {
  const applied: Change[] = [];
  for (const c of changes) {
    const resolved = options?.published ? c : resolveCollection(files, c);
    if (resolved && applyOne(files, resolved)) applied.push(resolved);
  }
  return applied;
}

/** An item this copy added that is under another id now than where it was: in the files this copy measures its own
 * changes from and in those with the room's changes (core/sync-patch.ts `add` put it beside another, or no longer
 * needs to). value: the item as added, by which it is known (its id aside). */
export type Moved = { file: string; path: Seg[]; from: string; to: string; value: Record<string, unknown> };

/** The id the item an add put in has in these files, known by its content (its own id first); undefined if not there. */
function addedAt(files: Files, c: Change): string | undefined {
  if (!('value' in c) || !c.add || !isObj(c.value)) return undefined;
  const holder = valueAt(files[c.file], c.path.slice(0, -1));
  if (!Array.isArray(holder)) return undefined;
  const value = c.value;
  if (holder.some((x) => same(x, value))) return String(value.id);
  const x = holder.find((y) => isObj(y) && same({ ...y, id: value.id }, value)) as Record<string, unknown> | undefined;
  return typeof x?.id === 'string' ? x.id : undefined;
}

/** The items these added (sent) that are under one id in `from` and another in `to` (formal/tsx/Tsx.tla, Hear). */
export function movedAdds(from: Files, to: Files, sent: Change[]): Moved[] {
  const out: Moved[] = [];
  for (const c of sent) {
    if (!('value' in c) || !c.add || !isObj(c.value)) continue;
    const a = addedAt(from, c);
    const b = addedAt(to, c);
    if (a && b && a !== b) out.push({ file: c.file, path: c.path.slice(0, -1), from: a, to: b, value: c.value });
  }
  return out;
}

/** Gives each moved item its new id, all at once, where `ref` (these files, unless given) still has it under the old
 * one; an item under an id one moves to goes (the room removed it, or it is another of these). Done alike to the
 * trees this copy measures its own changes between, so a change it made to an item after adding it goes to that item,
 * not to the other (formal/tsx/Tsx.tla, RelabelBy). */
export function relabel(files: Files, moves: Moved[], ref: Files = files): void {
  const byHolder = new Map<unknown[], { from: Set<string>; to: Set<string>; pairs: [Record<string, unknown>, string][] }>();
  for (const m of moves) {
    const r = valueAt(ref[m.file], m.path);
    if (!Array.isArray(r)) continue;
    const was = r.find((y) => isObj(y) && y.id === m.from);
    if (!isObj(was) || !same({ ...was, id: m.value.id }, m.value)) continue;
    const holder = valueAt(files[m.file], m.path);
    if (!Array.isArray(holder)) continue;
    const x = holder.find((y) => isObj(y) && y.id === m.from) as Record<string, unknown> | undefined;
    const h = byHolder.get(holder) ?? { from: new Set(), to: new Set(), pairs: [] };
    byHolder.set(holder, h);
    h.from.add(m.from);
    h.to.add(m.to);
    if (x) h.pairs.push([x, m.to]);
  }
  for (const [holder, h] of byHolder) {
    for (let i = holder.length - 1; i >= 0; i--) {
      const y = holder[i];
      if (isObj(y) && h.to.has(String(y.id)) && !h.from.has(String(y.id))) holder.splice(i, 1);
    }
    for (const [x, t] of h.pairs) x.id = t;
  }
}

/** Reads a TSX file into its tree (core/tsx-tree.ts); throws when it is not the format. Set where a parser is (Node:
 * ops/tsx-parse.ts); where none is (the room, the Hub's Worker), a TSX file is read as its text. */
let tsxParser: ((text: string) => TsxTree) | null = null;
let tsxLoad: (() => Promise<void>) | undefined;
export function useTsxParser(p: ((text: string) => TsxTree) | null, load?: () => Promise<void>) {
  tsxParser = p;
  tsxLoad = load;
}
/** Resolves once TSX files can be read as trees here (a copy's sync starts after it, ops/live-copy.ts start). */
export const tsxReady = async (): Promise<void> => tsxLoad?.();
/** Whether TSX files are read as trees here (live sync carries them only then). */
export const hasTsxParser = () => tsxParser !== null;

/** A file's value from its bytes: JSON for `.json` (its text when it does not parse); a composition's TSX as its tree
 * (its text when it does not parse, which live sync holds back: ops/live-tsx.ts); text otherwise. */
/** Whether sync reads a file as JSON (parseFile): a `.json` file, not a package's or a branch's (text if it does not parse). */
export function jsonDocument(path: string): boolean {
  return path.endsWith('.json') && !inPackage(path) && !branchHash(path.slice(path.lastIndexOf('/.branches/') + 1));
}

/** A tree as sync compares and sends it: what the file says, without what the reader works out from it (`TsxTop.shared`,
 * a shared value's place and canonical text). A copy that does not work it out (an older MOGA) would drop it on every
 * edit and another add it back, and editing a const would send its place and value besides its text. */
function synced(tree: TsxTree): TsxTree {
  if (!tree.tops.some((t) => t.shared)) return tree;
  return {
    ...tree,
    tops: tree.tops.map((t) => {
      const { shared, ...rest } = t;
      return shared ? rest : t;
    }),
  };
}

export function parseFile(path: string, text: string): unknown {
  if (isTsxPath(path) && tsxParser) {
    try {
      return synced(tsxParser(text));
    } catch {
      return text;
    }
  }
  if (!jsonDocument(path)) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A file's bytes from its value: JSON as MOGA writes it, id-keyed tables in key order (core/json-tables.ts), a tree
 * printed canonically. A file whose value is text did not parse, and is written as it was. */
export function formatFile(path: string, v: unknown): string {
  if (isTree(v)) return printTree(v);
  return typeof v === 'string' ? v : jsonText(path, v, (k, x: unknown) => (k === BORN ? undefined : x));
}
