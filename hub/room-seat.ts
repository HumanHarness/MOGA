// Who may edit a live-synced project's room now (DP15, design/axioms.json): which device a socket is as the owner's
// plan counts it, whether it joins as a reader, when it stops or starts editing, and what a reader may say. The room
// (hub/room.ts, DP17) keeps the sockets and asks these; none of them reads or writes the project. Checked in
// formal/access (pnpm verify:access).
import type { ToRoom } from '../core/sync-patch.ts';
import { deviceRoom, pastLimit } from './plans.ts';

/** A socket as these rules see it. */
export type Seated = {
  who: { session?: string } | null;
  device: string | null;
  seat?: string | null;
  net?: string;
  fp?: string;
  joined?: number;
  read?: boolean;
};

/** The network an address is on, as a seat counts it: an IPv4 address whole, an IPv6 address's /64. */
export const netOf = (ip: string | null) => (!ip ? undefined : ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip);
/** The device a socket is as the plan counts it. */
export const seatOf = (x: { seat?: string | null; device: string | null }) => x.seat ?? x.device;

/** The seat a hello takes: the plan counts sign-ins, fingerprints and networks, not the ids copies say, so a changed
 * client saying another device's id is still a device of its own, and so is one sign-in copied to another machine; a
 * hello without a sign-in's session (the admin token) is the device it says. */
export const seatFor = (x: Seated) => (x.who?.session ? `${x.who.session}|${x.fp ?? ''}|${x.net ?? ''}` : x.device);

/** The copies a hello takes over: the same sign-in and fingerprint editing from another network (the device moved, or
 * its sign-in was copied with its fingerprint); they only view from now on, never both editing at once. */
export const takenOver = <T extends Seated>(others: T[], x: Seated): T[] =>
  x.who?.session ? others.filter((o) => !o.read && o.who?.session === x.who!.session && o.fp === x.fp && o.net !== x.net) : [];

/** Whether a copy may edit beside the others editing now (readers take no place); null limit: no limit. */
export const fits = (others: Seated[], x: Seated, limit: number | null) => deviceRoom(others.filter((o) => !o.read).map(seatOf), seatOf(x), limit);

/** The plan read again: an editor past the limit (it joined last) reads from now on, a reader the plan has room for
 * edits again; null: as it is. */
export function recheck(others: Seated[], x: Seated, limit: number | null): 'read' | 'edit' | null {
  if (!x.read) {
    const editors = [...others.filter((o) => !o.read), x].map((o) => ({ device: seatOf(o), joined: o.joined ?? 0 }));
    return pastLimit(editors, limit).has(seatOf(x)) ? 'read' : null;
  }
  return fits(others, x, limit) ? 'edit' : null;
}

/** What a reader's message becomes: its change emptied (answered, so its copy does not wait on it), an ask, a confirm
 * or a give-up refused (it runs edits on another device), take and check passed on for the room to refuse (a lease
 * needs a home that edits), presence shown as looking, hello and resync as they are, anything else dropped
 * (never stop, turn, done or progress: formal/access, Allow). */
export function forReader(m: ToRoom): ToRoom | 'refuse' | null {
  if (m.t === 'change') return Array.isArray(m.changes) ? { ...m, changes: [] } : m;
  if (m.t === 'ask' || m.t === 'confirm' || m.t === 'giveup') return 'refuse';
  // a home that only views asks for or checks a lease: the room refuses it (room-asks.ts), so its turn never waits on it
  if (m.t === 'take' || m.t === 'check') return m;
  if (m.t === 'presence')
    return Array.isArray(m.list) ? { ...m, list: m.list.map((p) => (p?.state === 'editing' ? { ...p, state: 'looking' as const } : p)) } : m;
  return m.t === 'hello' || m.t === 'resync' ? m : null;
}
