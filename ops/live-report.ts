// What a live copy says of its own changes beyond the link's state (#2051): which it has not sent yet, and which it sent
// with no answer from the room yet, so no one reads it as synced while either is true (formal/sync/Status.tla). And
// the room's refusal as a code the Studio words with a next step (core/error-code.ts), its English kept for the log.
import type { ErrorCode } from '../core/error-code.ts';
import { same, type Files, type FromRoom } from '../core/sync-patch.ts';
import { unsureOf, type Link } from './live-link.ts';

/** pending: files written here since the room last agreed with them, not sent yet (offline, waiting for the gather or
 * for media to upload, held by a running turn, or a reader's); unconfirmed: files of the change sent that the room has
 * not answered, or that was on its way when the socket dropped (its next hello's answer says whether it landed: never
 * sent again blindly, live-link.ts). A file written again since its change was sent is both. A file held for not being
 * whole is said under held instead. */
export type Waiting = { pending?: string[]; unconfirmed?: string[] };

/** What waits, from the link and the files changed here. wrote: the files a write here was seen in since they were last
 * sent (an operation said so, or their stamps moved), so a restart's measuring every file against the room's does not
 * count as a change. */
export function waiting(link: Link, dirty: ReadonlySet<string>, wrote: ReadonlySet<string>, held: readonly string[]): Waiting {
  const unsure = link.s === 'catching' ? undefined : unsureOf(link);
  const unconfirmed = new Set(unsure?.changes.map((c) => c.file));
  const uploading = link.s === 'uploading' ? link.flight.changes.map((c) => c.file) : [];
  const pending = new Set([...dirty].filter((f) => wrote.has(f)).concat(uploading));
  for (const f of held) pending.delete(f);
  return {
    ...(pending.size ? { pending: [...pending].sort() } : {}),
    ...(unconfirmed.size ? { unconfirmed: [...unconfirmed].sort() } : {}),
  };
}

/** After a restart (or a pause) every file is changed here (dirty) until measured, since which were written is kept
 * in memory only. Of those not seen written, the ones that differ from what the room agreed (shadow) were written while
 * this copy did not look: they wait to be sent (pending); one the same is no change and is not said as one. read: the
 * files on disk, read as a send reads them (under the project's lock). formal/sync/Status.tla Restart. */
export function unmeasured(shadow: Files, dirty: ReadonlySet<string>, wrote: ReadonlySet<string>, read: (files: string[]) => Files): string[] {
  const files = [...dirty].filter((f) => !wrote.has(f));
  if (!files.length) return [];
  const local = read(files);
  return files.filter((f) => !same(shadow[f], local[f]));
}

type RoomCode = NonNullable<Extract<FromRoom, { t: 'error' }>['code']>;
/** The room's refusals a person reads, as the codes the Studio words: the project no longer this person's to open, or
 * this version of MOGA too old for its files. */
const ROOM_CODES: Partial<Record<RoomCode, ErrorCode>> = { access: 'sync/access_ended', upgrade: 'sync/upgrade' };
export const roomErrorCode = (code: RoomCode | undefined): ErrorCode | undefined => (code ? ROOM_CODES[code] : undefined);
