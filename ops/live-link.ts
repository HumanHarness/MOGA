// Live sync's link to the room, this copy's side (docs/decisions/sync.md#reconnect): one state machine, every event
// handled in every state (ops/live-copy.ts LiveSync), every move checked against LINK.
//
//   connecting{unsure?} ──state/catchup──▶ idle ──flush──▶ uploading{flight} ──uploaded──▶ sending{flight}
//        ▲                    (catching{flight?} while          │ upload failed: idle         │ its answer: idle
//        │                     a catchup's changes apply)       ▼                             │
//   offline{unsure?} ◀────────── the socket drops, from any state but error ◀─────────────────┘
//
//   connecting ──the room has as many devices as its plan allows──▶ refused{unsure?} ──a while later──▶ connecting
//
// Refused is offline with a reason: what changed here stays on disk and is sent once the room takes this copy (another
// device closed the project, or the plan grew); this copy asks again every REFUSED_MS.
//
// A change on its way when the socket drops is unsure: the room may or may not have applied it. This copy has an id for
// as long as it runs and numbers its changes; its hello says both, and the room's answer says the last number it
// applied from it (`last`), after which the room ignores every number up to the hello's. So the copy knows: applied, it
// is in what the room sent, and what changed here is measured from the room's files with it (an undo of it is a change
// here); not applied, it can never be, and what changed here is measured from the room's files alone (it is sent again
// if still on disk). A room from before (no `last`) leaves it as before: measured from the room's files alone.
import type { Change } from '../core/sync-patch.ts';
import { machine } from '../core/machine.ts';

/** What the Studio shows of the link. */
export type SyncState = 'connecting' | 'live' | 'offline' | 'error';

/** A change this copy sent, or is about to: its number and what it carries. */
export type Flight = { seq: number; changes: Change[] };
/** Where this copy's link to the room is (see the drawing at the top); a state object is replaced, never changed, so
 * work that awaited checks it is still in the state it started in. */
export type Link =
  | { s: 'connecting'; unsure?: Flight }
  | { s: 'offline'; unsure?: Flight }
  | { s: 'refused'; unsure?: Flight }
  | { s: 'catching'; flight?: Flight }
  | { s: 'idle' }
  | { s: 'uploading'; flight: Flight }
  | { s: 'sending'; flight: Flight }
  | { s: 'error' };
/** Where the link may go from each state: the drawing at the top as a table. */
export const LINK: Record<Link['s'], Link['s'][]> = {
  connecting: ['connecting', 'catching', 'idle', 'offline', 'refused', 'error'],
  catching: ['catching', 'idle', 'offline', 'error'],
  idle: ['idle', 'uploading', 'sending', 'offline', 'error'],
  uploading: ['sending', 'idle', 'offline', 'error'],
  sending: ['idle', 'offline', 'error'],
  offline: ['offline', 'connecting'],
  refused: ['refused', 'connecting'],
  error: ['error', 'connecting'],
};
/** The change of this copy's that the room has or will have, for measuring what changed here: an unsure one only once
 * the room said it applied it (catching), and one still uploading since it goes next. */
export const flightOf = (l: Link): Flight | undefined => (l.s === 'uploading' || l.s === 'sending' || l.s === 'catching' ? l.flight : undefined);

/** The change on its way when the socket drops: sent (or answered as applied by a catchup still applying), or still
 * unsure from an earlier drop. One uploading was never sent. */
export const unsureOf = (l: Link): Flight | undefined =>
  l.s === 'sending' || l.s === 'catching' ? l.flight : l.s === 'connecting' || l.s === 'offline' || l.s === 'refused' ? l.unsure : undefined;

const machineOf = machine('live sync: the link', LINK);
/** The link's next state; a move not in LINK is a bug. */
export function move(from: Link, to: Link): Link {
  machineOf.move(from.s, to.s);
  return to;
}

/** What the Studio shows of the link: refused is an error with its reason (the room's words), asked again later. */
export const stateOf = (l: Link): SyncState =>
  l.s === 'idle' || l.s === 'uploading' || l.s === 'sending' ? 'live' : l.s === 'catching' ? 'connecting' : l.s === 'refused' ? 'error' : l.s;

/** How long a copy the room turned away for its device limit waits before it asks again (ms). */
export const REFUSED_MS = 60_000;
