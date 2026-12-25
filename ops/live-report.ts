// What a live copy says of its own changes beyond the link's state (#2051): which it has not sent yet, and which it sent
// with no answer from the room yet, so no one reads it as synced while either is true (formal/sync/Status.tla). And
// the room's refusal as a code the Studio words with a next step (core/error-code.ts), its English kept for the log.
import type { ErrorCode } from '../core/error-code.ts';
import { readOnly, same, type Bytes, type Files, type FromRoom } from '../core/sync-patch.ts';
import { COPY_BUSY } from './sync-kinds.ts';
import { hubStatus } from './hub.ts';
import { unsureOf, type Link } from './live-link.ts';
import type { SyncStatus } from './live-options.ts';

/** pending: files written here since the room last agreed with them, not sent yet (offline, waiting for the gather or
 * for media to upload, held by a running turn, or a reader's); unconfirmed: files of the change sent that the room has
 * not answered, or that was on its way when the socket dropped (its next hello's answer says whether it landed: never
 * sent again blindly, live-link.ts). A file written again since its change was sent is both. A file held for not being
 * whole is said under held instead. since: when this wait began (ms), the same until nothing waits, so who looks now and
 * then can tell one long wait from two short ones (#2856). */
export type Waiting = { pending?: string[]; unconfirmed?: string[]; since?: number };

/** What waits, from the link and the files changed here. wrote: the files a write here was seen in since they were last
 * sent (an operation said so, or their stamps moved), so a restart's measuring every file against the room's does not
 * count as a change. */
export function waiting(link: Link, dirty: ReadonlySet<string>, wrote: Seen, held: readonly string[]): Waiting {
  const unconfirmed = new Set(unconfirmedOf(link));
  const uploading = link.s === 'uploading' ? link.flight.changes.map((c) => c.file) : [];
  const pending = new Set([...dirty].filter((f) => wrote.has(f)).concat(uploading));
  for (const f of held) pending.delete(f);
  return {
    ...(pending.size ? { pending: [...pending].sort() } : {}),
    ...(unconfirmed.size ? { unconfirmed: [...unconfirmed].sort() } : {}),
  };
}

/** The files of the change sent that the room has not answered, or that was on its way when the socket dropped or the
 * room turned this copy away (the next hello's answer says whether it landed). Not a catchup's (catching, or applied
 * when turned away): the room said it applied that one; one uploading was never sent, and its files are still written
 * here (Writes). */
export function unconfirmedOf(link: Link): string[] {
  const unsure = link.s === 'catching' ? undefined : link.s === 'error' ? (link.applied ? undefined : link.unsure) : unsureOf(link);
  return unsure?.changes.map((c) => c.file) ?? [];
}

/** After a restart (or a pause) every file is changed here (dirty) until measured, since which were written is kept
 * in memory only. Of those not seen written, the ones that differ from what the room agreed (shadow) were written while
 * this copy did not look: they wait to be sent (pending); one the same is no change and is not said as one. read: the
 * files on disk, read as a send reads them (under the project's lock). unread: whether a file could not be read then
 * (live-unread.ts): it reads as the room has it, but what it holds is not known, so it waits too until it can be read
 * (then a send agrees on it if it is the same). formal/sync/Status.tla Restart. */
export function unmeasured(shadow: Files, dirty: ReadonlySet<string>, wrote: Seen, read: (files: string[]) => Files, unread: (f: string) => boolean): string[] {
  const files = [...dirty].filter((f) => !wrote.has(f));
  if (!files.length) return [];
  const local = read(files);
  return files.filter((f) => unread(f) || !same(shadow[f], local[f]));
}

/** The files a write here was seen in. */
type Seen = { has(f: string): boolean };

/** Of a copy's files changed here (its dirty set, shared with it), the ones a write was seen in since they were last
 * sent: what `waiting` says is pending. Each write is numbered, so a send clears only the writes it read: one seen
 * between reading a change (under the lock) and sending it (after it is kept and its media uploaded) is not on the
 * wire and stays pending (formal/sync/Status.tla Read, Send). */
export class Writes {
  /** each file's last write seen, by number */
  private readonly wrote = new Map<string, number>();
  private n = 0;
  private since?: number;
  private readonly dirty: Set<string>;
  constructor(dirty: Set<string>) {
    this.dirty = dirty;
  }
  /** A folder written or removed whole stands for every file known under it. */
  touchPath(rel: string, local: Iterable<string>, shadow: Files | null, carries: (file: string) => boolean) {
    const under = [...local, ...Object.keys(shadow ?? {})].filter((p) => rel === '' || p.startsWith(rel + '/'));
    this.touch([rel, ...under].filter(carries));
  }
  /** Written here: changed, and waiting to be sent. */
  touch = (files: Iterable<string>) => {
    for (const f of files) {
      this.dirty.add(f);
      this.wrote.set(f, ++this.n);
    }
  };
  /** The same as the room's again: no longer changed, nor waiting. */
  agree = (f: string) => void (this.dirty.delete(f), this.wrote.delete(f));
  /** These files are read for a change: what `sent` is given once it goes. */
  read(files: Iterable<string>): ReadonlyMap<string, number> {
    return new Map([...files].flatMap((f) => (this.wrote.has(f) ? [[f, this.wrote.get(f)!] as const] : [])));
  }
  /** Sent as they were read: waiting again only once written again (a write since the read still waits). */
  sent(read: ReadonlyMap<string, number>) {
    for (const [f, n] of read) if (this.wrote.get(f) === n) this.wrote.delete(f);
  }
  /** The files changed here not yet measured that differ from the room's (or cannot be read now) are writes (`unmeasured`). */
  measure(shadow: Files, read: (files: string[]) => Files, unread: { has(f: string): boolean }) {
    this.touch(unmeasured(shadow, this.dirty, this.wrote, read, (f) => unread.has(f)));
  }
  waiting(link: Link, held: readonly string[]): Waiting {
    const now = waiting(link, this.dirty, this.wrote, held);
    this.since = now.pending || now.unconfirmed ? (this.since ?? Date.now()) : undefined;
    return this.since === undefined ? now : { ...now, since: this.since };
  }
}

/** What moves between this device and the cloud, as a status says it: this copy's upload, other copies' (incoming), the
 * files on their way here with how far (received), the ones a lazy copy left in the cloud (away), the file whose upload
 * the Hub refused for want of space (full) and the changes waiting for the project's key (locked, live-sealed.ts). */
export function moving(
  uploading: SyncStatus['uploading'],
  incoming: NonNullable<SyncStatus['incoming']>,
  fetching: ReadonlyMap<string, Bytes>,
  received: ReadonlyMap<string, number>,
  away: ReadonlyMap<string, Bytes>,
  full: string | undefined,
  locked: ReadonlySet<string>,
): Pick<SyncStatus, 'uploading' | 'incoming' | 'fetching' | 'away' | 'full' | 'locked'> {
  return {
    ...(uploading ? { uploading } : {}),
    ...(Object.keys(incoming).length ? { incoming: { ...incoming } } : {}),
    ...(fetching.size ? { fetching: Object.fromEntries([...fetching].map(([f, b]) => [f, { done: received.get(f) ?? 0, total: b.$bytes.size }])) } : {}),
    ...(away.size ? { away: Object.fromEntries([...away].map(([f, b]) => [f, b.$bytes.size])) } : {}),
    ...(full ? { full } : {}),
    ...(locked.size ? { locked: [...locked] } : {}),
  };
}

type RoomCode = NonNullable<Extract<FromRoom, { t: 'error' }>['code']>;
/** The room's refusals a person reads, as the codes the Studio words: the project no longer this person's to open, or
 * this version of MOGA too old for its files. */
const ROOM_CODES: Partial<Record<RoomCode, ErrorCode>> = { busy: 'sync/copy_busy', access: 'sync/access_ended', upgrade: 'sync/upgrade' };
export const roomErrorCode = (m: Extract<FromRoom, { t: 'error' }>): ErrorCode | undefined =>
  m.code ? ROOM_CODES[m.code] : m.error === COPY_BUSY.error ? 'sync/copy_busy' : undefined;

/** What stops this copy syncing as a status says it: an error (the room's refusal with its code, or another's), and
 * why it only views (reading: the room said so; null while it edits). */
export function refused(error: string | undefined, code: ErrorCode | undefined, reading: { limit: number; moved?: true } | null) {
  return {
    ...(error ? { error } : {}),
    ...(error && code ? { code } : {}),
    ...(reading !== null ? { read: readOnly(reading.limit, reading.moved) } : {}),
  };
}

/** Whether an upload was refused for want of space (or by an organization that keeps nothing new until paid, where the
 * file waits the same way), as the Hub answers it (a 413 it marks full), never as
 * the words say: an offline error names its address, and a chunk too large is a 413 too. Said as the status's `full`. */
export const spaceFull = (e: unknown) =>
  hubStatus(e) === 413 && ['cloud/full', 'cloud/org_suspended', 'cloud/org_unpaid'].includes(String((e as { code?: unknown }).code));
