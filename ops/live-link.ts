// Live sync's link to the room, this copy's side (docs/decisions/sync.md#reconnect): one state machine, every event
// handled in every state (ops/live-copy.ts LiveSync), every move checked against LINK.
//
//   connecting{unsure?} ──state/catchup──▶ idle ──flush──▶ uploading{flight} ──uploaded──▶ sending{flight}
//        ▲                    (catching{flight?} while          │ upload failed: idle         │ its answer: idle
//        │                     a catchup's changes apply)       ▼                             │
//   offline{unsure?} ◀────────── the socket drops, from any state but error ◀─────────────────┘
//
//   error{unsure?}: the room turned this copy away (from any state but offline); rejoin (live_sync_reconnect, or the
//   backoff of live-rejoin.ts after an access refusal) says hello again: connecting{unsure?}. The change on its way
//   stays unsure through the refusal, as through a drop, so the hello's answer still says whether it landed.
//
// A change on its way when the socket drops is unsure: the room may or may not have applied it. This copy has an id for
// as long as it runs and numbers its changes; its hello says both, and the room's answer says the last number it
// applied from it (`last`), after which the room ignores every number up to the hello's. So the copy knows: applied, it
// is in what the room sent, and what changed here is measured from the room's files with it (an undo of it is a change
// here); not applied, it can never be, and what changed here is measured from the room's files alone (it is sent again
// if still on disk). A room from before (no `last`) leaves it as before: measured from the room's files alone.
import type { Refactor } from '../core/tsx-refactor.ts';
import type { Change, Lease } from '../core/sync-patch.ts';
import type { Made } from '../core/format-version.ts';
import { machine } from '../core/machine.ts';

/** What the Studio shows of the link. */
export type SyncState = 'connecting' | 'live' | 'offline' | 'error';

/** A change this copy sent, or is about to: its number and what it carries. */
/** lease: made while this copy ran a chat ask under it (live-asks.ts). */
/** made: the project it was measured from (sync.md#formats). */
export type Flight = { seq: number; changes: Change[]; refactor?: Refactor; lease?: Lease; made?: Made };
/** Where this copy's link to the room is (see the drawing at the top); a state object is replaced, never changed, so
 * work that awaited checks it is still in the state it started in. */
export type Link =
  | { s: 'connecting'; unsure?: Flight }
  | { s: 'offline'; unsure?: Flight }
  | { s: 'catching'; flight?: Flight }
  | { s: 'idle' }
  | { s: 'uploading'; flight: Flight }
  | { s: 'sending'; flight: Flight }
  | { s: 'error'; unsure?: Flight; applied?: true };
/** Where the link may go from each state: the drawing at the top as a table. */
export const LINK: Record<Link['s'], Link['s'][]> = {
  connecting: ['connecting', 'catching', 'idle', 'offline', 'error'],
  catching: ['catching', 'idle', 'offline', 'error'],
  idle: ['idle', 'uploading', 'sending', 'offline', 'error'],
  uploading: ['sending', 'idle', 'offline', 'error'],
  sending: ['idle', 'offline', 'error'],
  offline: ['offline', 'connecting'],
  error: ['error', 'connecting'],
};
/** The change of this copy's that the room has or will have, for measuring what changed here: an unsure one only once
 * the room said it applied it (catching), and one still uploading since it goes next. */
export const flightOf = (l: Link): Flight | undefined => (l.s === 'uploading' || l.s === 'sending' || l.s === 'catching' ? l.flight : undefined);

/** The change on its way when the socket drops: sent (or answered as applied by a catchup still applying), or still
 * unsure from an earlier drop. One uploading was never sent. */
export const unsureOf = (l: Link): Flight | undefined =>
  l.s === 'sending' || l.s === 'catching' ? l.flight : l.s === 'connecting' || l.s === 'offline' ? l.unsure : undefined;

/** What stays unsure when the room turns this copy away: the change on its way, or the one unsure from before. One a
 * catchup still applying said the room applied (catching) is kept for the hello all the same, but marked applied: it
 * is not said as unconfirmed (live-report.ts). */
export const refusedOf = (l: Link): Link => {
  if (l.s === 'error') return l;
  const unsure = unsureOf(l);
  return { s: 'error', ...(unsure ? { unsure } : {}), ...(unsure && l.s === 'catching' ? { applied: true as const } : {}) };
};

const machineOf = machine('live sync: the link', LINK);
/** The link's next state; a move not in LINK is a bug. */
export function move(from: Link, to: Link): Link {
  machineOf.move(from.s, to.s);
  return to;
}

/** What the Studio shows of the link. */
export const stateOf = (l: Link): SyncState => (l.s === 'idle' || l.s === 'uploading' || l.s === 'sending' ? 'live' : l.s === 'catching' ? 'connecting' : l.s);

/** What the room's whole project (state) says of the change on its way: in it (inState; the room `forgot` this copy: taken
 * as landed, never sent over later ones), still to be answered (onWay), or neither: measured again from disk (retry). */
export function fateOf(l: Link, m: { refused?: unknown; forgot?: boolean; last?: number }) {
  const flight = l.s === 'connecting' ? l.unsure : flightOf(l);
  const forgot = !!flight && !m.refused && m.forgot === true;
  const inState = forgot || (!!flight && !m.refused && typeof m.last === 'number' && m.last >= flight.seq);
  const onWay = !!flight && !inState && !m.refused && typeof m.last === 'number' && (l.s === 'sending' || l.s === 'uploading');
  return { flight, forgot, inState, onWay, retry: !inState && !onWay ? flight : undefined };
}
