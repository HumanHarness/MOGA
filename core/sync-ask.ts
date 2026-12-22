// What live sync keeps about a chat message sent to another device (docs/decisions/sync.md#chats): the ask, its lease,
// where it is in the room, and why a lease ends. Shared by the room (hub/room-asks.ts) and every copy (ops/live-asks.ts);
// core/sync-patch.ts carries them in its messages.

/** A device a copy runs on: its id, and the name people see. */
export type Device = { id: string; name: string };
/** A message sent to a chat from a copy that is not its home device (sync.md#chats): the room keeps it until the home
 * device has run it, and tells every copy it waits. input is chat_send's, without stream. */
export type Ask = { id: string; chat: string; home: Device; input: Record<string, unknown>; at: string };
// Local status only. The copies awaiting review and their markers stay on this device.
export type Fenced = { ask: string; chat: string; files: string[]; dir: string; review?: string[] };
/** An ask's lease: the room gave the home device's copy this epoch when it took the ask. */
export type Lease = { ask: string; epoch: number };
/** Where an ask is in the room: waiting for its home, taken under a lease, or unknown (a lease ended with something
 * done under it and no result: never run again unless a person confirms). */
export type AskState = 'waiting' | 'taken' | 'unknown';
/** A change the room applied under an ask's lease: its revision, and the commits it carried. */
export type Landed = { rev: number; commits?: { op: string; message: string }[] };
/** Why an ask's lease is refused or ended: gone (done or cancelled), access (its asker may not edit now), home (the
 * home copy only views), stale (another lease, or not this copy's), unknown (its outcome is unknown), cancelled (a
 * person cancelled it while it was taken). */
export type LeaseWhy = 'gone' | 'access' | 'home' | 'stale' | 'unknown' | 'cancelled';
