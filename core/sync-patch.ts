// Live sync's changes (docs/decisions/sync.md): what a copy changed in a project's files, said per property, so two
// copies that change different properties, or different elements, never undo each other. A file is a JSON value
// (`.json`) or its text. An array whose items are all objects with their own `id` (a composition's scenes and layers)
// is addressed by id, not position: `#<id>` names the item, and its order is a change of its own. Any other array is
// one value. Pure: the room (hub/room.ts) and every copy (ops/live-sync.ts) apply the same changes the same way.

/** A step into a value: an object's key, or `#<id>` for the item with that id in an id-keyed array. */
export type Seg = string;

export type Change =
  /** Sets the value at path (an empty path is the whole file, which makes it). */
  | { file: string; path: Seg[]; value: unknown }
  /** Removes the value at path (an empty path removes the file). */
  | { file: string; path: Seg[]; del: true }
  /** Puts the items of the id-keyed array at path in this order; items not named keep their order after them. */
  | { file: string; path: Seg[]; order: string[] };

/** The project's files: each path (relative to the project) with its value. */
export type Files = Record<string, unknown>;

/** Where a change came from: the device that sent it, and the commits on it the change carries (who made each, with
 * which operation and words), so another device's history says who made it and where. */
export type Origin = {
  device: Device;
  commits: { op: string; message: string; author: { kind: 'agent' | 'person'; [k: string]: unknown } }[];
};

/** What a copy says to its room (hub/room.ts has the whole conversation). */
export type ToRoom =
  /** copy: this copy's id for as long as it runs; seq: the last number it gave a change (sync.md#reconnect) */
  | { t: 'hello'; token?: string; rev?: number; device?: Device; copy?: string; seq?: number }
  | { t: 'change'; seq: number; changes: Change[]; from?: Origin }
  | { t: 'resync' }
  | { t: 'progress'; file: string; done: number; total: number; name?: string }
  | { t: 'ask'; ask: Ask }
  | { t: 'turn'; chat: string; messages: unknown[] }
  | { t: 'done'; id: string }
  | { t: 'stop'; chat: string };
export type Device = { id: string; name: string };
/** A message sent to a chat from a copy that is not its home device (sync.md#chats): the room keeps it until the home
 * device has run it, and tells every copy it waits. input is chat_send's, without stream. */
export type Ask = { id: string; chat: string; home: Device; input: Record<string, unknown>; at: string };

/** One change a room applied, as it tells every copy; dropped: how many of the sender's changes could not apply (what
 * they changed was removed meanwhile). */
export type Applied = { t: 'applied'; rev: number; by: string; seq: number; changes: Change[]; from?: Origin; dropped?: number };
/** What a room says to a copy. last: the last number of this copy's changes the room applied (a copy that said hello
 * with its id, sync.md#reconnect). */
export type FromRoom =
  | { t: 'state'; you: string; rev: number; files: Files; last?: number }
  | { t: 'catchup'; you: string; rev: number; applied: Applied[]; last?: number }
  | Applied
  | { t: 'progress'; by: string; file: string; done: number; total: number; name?: string }
  | { t: 'ask'; ask: Ask; online: boolean }
  | { t: 'turn'; by: string; chat: string; messages: unknown[] }
  | { t: 'done'; id: string }
  | { t: 'stop'; chat: string }
  | { t: 'error'; error: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A file of bytes (a video, a picture) as the room keeps it: where its content is, never the content (sync.md#media).
 * Its chunks are the cloud save's (hub/projects.ts), so a copy fetches them from the Hub; replaced whole, never patched. */
export type Bytes = { $bytes: { size: number; sha256: string; chunks: string[] } };
export const isBytes = (v: unknown): v is Bytes =>
  isObj(v) && isObj(v.$bytes) && typeof v.$bytes.sha256 === 'string' && typeof v.$bytes.size === 'number' && Array.isArray(v.$bytes.chunks);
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

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => same(x, bb[i]));
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b as object, k) && same((a as any)[k], (b as any)[k]));
}

const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

/** What turns `a` into `b` in one file. `undefined` is a file that does not exist. */
export function diff(file: string, a: unknown, b: unknown, path: Seg[] = []): Change[] {
  if (same(a, b)) return [];
  if (b === undefined) return [{ file, path, del: true }];
  if (isObj(a) && isObj(b) && !isBytes(a) && !isBytes(b)) {
    const out: Change[] = [];
    for (const k of Object.keys(a)) if (!Object.hasOwn(b, k)) out.push({ file, path: [...path, k], del: true });
    for (const k of Object.keys(b)) out.push(...diff(file, a[k], b[k], [...path, k]));
    return out;
  }
  // an empty array beside an id-keyed one is id-keyed too: two copies adding the first item to an empty list (a new
  // scene's first layer) each add theirs, and clearing a list removes the items it had, not one added meanwhile
  if ((idArray(a) || isEmpty(a)) && (idArray(b) || isEmpty(b))) {
    const out: Change[] = [];
    const before = new Map((a as Record<string, unknown>[]).map((x) => [x.id as string, x]));
    const after = (b as Record<string, unknown>[]).map((x) => x.id as string);
    const kept = new Set(after);
    for (const id of before.keys()) if (!kept.has(id)) out.push({ file, path: [...path, `#${id}`], del: true });
    for (const x of b as Record<string, unknown>[]) {
      const id = x.id as string;
      out.push(...(before.has(id) ? diff(file, before.get(id), x, [...path, `#${id}`]) : [{ file, path: [...path, `#${id}`], value: clone(x) }]));
    }
    // where the items would be once removed and added (new ones at the end): when that is not b's order, say so
    const would = [...[...before.keys()].filter((id) => kept.has(id)), ...after.filter((id) => !before.has(id))];
    if (would.some((id, i) => id !== after[i])) out.push({ file, path, order: after });
    return out;
  }
  return [{ file, path, value: clone(b) }];
}

/** Every change from one set of files to another (only the paths named in `only`, when given). */
export function diffFiles(a: Files, b: Files, only?: Iterable<string>): Change[] {
  const paths = only ? new Set(only) : new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...paths].sort().flatMap((p) => diff(p, a[p], b[p]));
}

/** The holder of `seg` and how to read, write and remove it there; null when the holder is missing. */
function slot(holder: unknown, seg: Seg) {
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
export function apply(files: Files, c: Change): boolean {
  if (!c.path.length) {
    if ('del' in c) delete files[c.file];
    else if ('value' in c) files[c.file] = clone(c.value);
    else return false;
    return true;
  }
  let holder: unknown = files[c.file];
  if (holder === undefined) return false;
  for (const seg of c.path.slice(0, -1)) {
    const s = slot(holder, seg);
    holder = s?.get();
    if (holder === undefined || holder === null || typeof holder !== 'object') return false;
  }
  const last = c.path.at(-1)!;
  if ('order' in c) {
    const s = slot(holder, last);
    const arr = s?.get();
    if (!Array.isArray(arr)) return false;
    const rank = new Map(c.order.map((id, i) => [id, i]));
    const at = (x: unknown) => rank.get(isObj(x) ? (x.id as string) : '') ?? Infinity;
    const sorted = arr.map((x, i) => [x, i] as const).sort((p, q) => at(p[0]) - at(q[0]) || p[1] - q[1]);
    s!.set(sorted.map(([x]) => x));
    return true;
  }
  // a set of an item by id needs an array to put it in; any other holder an object
  if (last.startsWith('#') && !Array.isArray(holder)) return false;
  const s = slot(holder, last);
  if (!s) return false;
  if ('del' in c) {
    s.del();
    return true;
  }
  s.set(clone(c.value));
  return true;
}

/** Applies changes in order; answers those that applied. */
export function applyAll(files: Files, changes: Change[]): Change[] {
  return changes.filter((c) => apply(files, c));
}

/** A file's value from its bytes: JSON for `.json` (its text when it does not parse), text otherwise. */
export function parseFile(path: string, text: string): unknown {
  if (!path.endsWith('.json')) return text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** A file's bytes from its value, written as MOGA writes JSON (ops/project.ts). A `.json` file whose value is text
 * did not parse, and is written as it was. */
export function formatFile(_path: string, v: unknown): string {
  return typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n';
}
